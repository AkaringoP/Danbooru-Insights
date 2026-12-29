/**
 * Quota monitoring + QuotaExceededError recovery layer.
 *
 * It does the following:
 *   - `checkQuota()` reads `navigator.storage.estimate()` defensively
 *   - `bulkPutSafe()` wraps a Dexie `bulkPut` so QuotaExceededError is
 *     caught, an evictor runs, and the call is retried once
 *   - `requestPersistence()` asks the browser for persistent storage
 *   - `evictOldestNonCurrentUser()` is the default LRU evictor — it
 *     deletes the non-current user with the oldest sync timestamp,
 *     and *never* touches the current user
 *   - `unwrapAbortError()` / `classifyWriteError()` read the shapes a
 *     quota failure takes once Dexie has wrapped it (`.inner` of an
 *     AbortError, or a BulkError's `failures`)
 *
 * Constraint: `bulkPutSafe` opens its own retry path and therefore MUST
 * NOT be invoked inside an active `db.transaction(...)` callback —
 * the retry would race the outer transaction and trigger
 * `PrematureCommitError`. In-transaction call sites must keep the raw
 * `bulkPut` and rely on transactional atomicity instead.
 */
import type {Table} from 'dexie';
import type {Database} from './database';
import {lastUsedAt, readSyncMeta} from './sync-meta';
import {createLogger} from './logger';

const log = createLogger('Quota');

/** localStorage key that records "we already asked the browser to persist". */
const PERSIST_FLAG = 'di.persist.requested';

/** localStorage key prefix used by analytics sync to record per-user
 *  sync timestamps. Mirrors `cleanupStaleData` in
 *  analytics-data-manager.ts so eviction can rank users by recency. */
const SYNC_KEY_PREFIX = 'danbooru_grass_last_sync_';

/** Pre-emptive eviction trigger: usage/quota above this fires evictor
 *  before the bulkPut, sampled per call to keep cost low. */
const QUOTA_PRESSURE_THRESHOLD = 0.8;

/** Probability of running a quota pre-check on a `bulkPutSafe` call.
 *  Keeps amortized cost ≈ 1 estimate() per ~4 bulk writes; the actual
 *  estimate() call is cheap (single-digit ms) but does involve IPC. */
const SAMPLING_RATE = 0.25;

/** How long the pre-emptive eviction rests after one. The browser's figure
 *  for the storage used follows a delete late, or stays above the threshold
 *  for another site's reasons: evicting at every sampled write took one
 *  user's data after another until none was left. */
const PREEMPTIVE_REST_MS = 10 * 60 * 1000;

/** When this page last evicted pre-emptively. */
let lastPreemptiveAt = Number.NEGATIVE_INFINITY;

/** A user whose sync started within this is not evicted: another tab may be
 *  filling their rows, which have no completion stamp yet. */
const RECENT_SYNC_MS = 24 * 60 * 60 * 1000;

/** For tests: forget the last pre-emptive eviction. */
export function resetPreemptiveEviction(): void {
  lastPreemptiveAt = Number.NEGATIVE_INFINITY;
}

export interface QuotaSnapshot {
  /** Bytes currently used by this origin (IndexedDB + caches + ...). */
  usage: number;
  /** Soft cap the browser will enforce (origin allowance). */
  quota: number;
  /** usage / quota in [0, 1]. 0 if quota is 0 or unavailable. */
  ratio: number;
  /** False if the browser does not expose `navigator.storage.estimate`. */
  available: boolean;
}

/** Read current storage usage. Always resolves; never throws. */
export async function checkQuota(): Promise<QuotaSnapshot> {
  if (
    typeof navigator === 'undefined' ||
    !('storage' in navigator) ||
    typeof navigator.storage.estimate !== 'function'
  ) {
    return {usage: 0, quota: 0, ratio: 0, available: false};
  }
  try {
    const est = await navigator.storage.estimate();
    const usage = est.usage ?? 0;
    const quota = est.quota ?? 0;
    const ratio = quota > 0 ? usage / quota : 0;
    return {usage, quota, ratio, available: true};
  } catch {
    return {usage: 0, quota: 0, ratio: 0, available: false};
  }
}

/** Surface the names in a Dexie/IndexedDB exception for logs and for
 *  {@link classifyWriteError}: the outer name, the cause Dexie wraps in
 *  `.inner` (an aborted transaction's error), and for a `BulkError` the
 *  distinct names of its per-request `failures`. */
export function unwrapAbortError(e: unknown): {
  name: string;
  innerName?: string;
  failureNames?: string[];
} {
  if (typeof e !== 'object' || e === null) {
    return {name: 'Unknown'};
  }
  const err = e as {
    name?: unknown;
    inner?: {name?: unknown};
    failures?: unknown;
  };
  const name = typeof err.name === 'string' ? err.name : 'Unknown';
  const out: {name: string; innerName?: string; failureNames?: string[]} = {
    name,
  };
  if (err.inner && typeof err.inner.name === 'string') {
    out.innerName = err.inner.name;
  }
  if (Array.isArray(err.failures) && err.failures.length > 0) {
    const names = new Set<string>();
    for (const f of err.failures as Array<{name?: unknown} | null>) {
      names.add(f && typeof f.name === 'string' ? f.name : 'Unknown');
    }
    out.failureNames = [...names];
  }
  return out;
}

const QUOTA = 'QuotaExceededError';

/**
 * What a failed `bulkPut` says about the storage quota (T-809). Dexie 3 and
 * 4 reject a write over the quota in one of three shapes, by when the
 * browser reports it:
 *   - at the commit, once every request succeeded: `AbortError` with the
 *     transaction's QuotaExceededError in `.inner` → `'quota'`;
 *   - on the requests themselves: a `BulkError` whose `failures` hold
 *     QuotaExceededErrors → `'quota'`;
 *   - by aborting the transaction while requests are pending: a
 *     `BulkError` whose `failures` are all `AbortError`, the quota error
 *     only on the transaction, which Dexie does not pass on →
 *     `'aborted'`. A transaction aborts for other reasons too (a closing
 *     connection), so this alone does not prove a full disk.
 * Through v9.12 only the first shape (and a bare QuotaExceededError) was
 * recognised: in the others the write failed with no eviction.
 */
export function classifyWriteError(e: unknown): 'quota' | 'aborted' | 'other' {
  const {name, innerName, failureNames} = unwrapAbortError(e);
  if (name === QUOTA || innerName === QUOTA) return 'quota';
  if (name === 'BulkError' && failureNames) {
    if (failureNames.includes(QUOTA)) return 'quota';
    if (failureNames.every(n => n === 'AbortError')) return 'aborted';
  }
  return 'other';
}

/** Whether a failed write is a quota error. An aborted bulk write counts
 *  only while storage is near full (`QUOTA_PRESSURE_THRESHOLD`), so an
 *  abort for another reason never evicts another user's data. */
async function isQuotaExceeded(e: unknown): Promise<boolean> {
  const kind = classifyWriteError(e);
  if (kind !== 'aborted') return kind === 'quota';
  const snapshot = await checkQuota();
  const pressed =
    snapshot.available && snapshot.ratio > QUOTA_PRESSURE_THRESHOLD;
  log.warn('bulkPut aborted', {
    readAsQuota: pressed,
    ratio: snapshot.available ? Number(snapshot.ratio.toFixed(3)) : null,
  });
  return pressed;
}

/**
 * Wrap a `Table.bulkPut(records)` call with quota-aware retry
 * ({@link writeSafe}).
 */
export async function bulkPutSafe<T, TKey>(
  table: Table<T, TKey>,
  records: readonly T[],
  evictor: (() => Promise<unknown>) | null,
): Promise<void> {
  return writeSafe(
    () => table.bulkPut(records as T[]),
    evictor,
    records.length,
  );
}

/**
 * Runs a bulk write (or a transaction of its own that makes one) with
 * quota-aware retry.
 *
 * Behavior:
 *   1. With probability `SAMPLING_RATE`, run `checkQuota()`. If usage
 *      ratio is above `QUOTA_PRESSURE_THRESHOLD`, run `evictor()` once
 *      pre-emptively, at most every `PREEMPTIVE_REST_MS` (failures here
 *      are logged and ignored).
 *   2. Attempt the write.
 *   3. On a non-quota error, log the unwrapped cause and rethrow.
 *   4. On a quota error, run `evictor()` and retry the write once.
 *   5. If the retry also fails, propagate the original error class.
 *
 * Without an evictor (a cache not worth anyone's rows) a failed write only
 * fails.
 *
 * NOT safe inside `db.transaction(...)` callbacks — see module docstring.
 */
export async function writeSafe(
  write: () => PromiseLike<unknown>,
  evictor: (() => Promise<unknown>) | null,
  records: number,
): Promise<void> {
  if (
    evictor &&
    Date.now() - lastPreemptiveAt >= PREEMPTIVE_REST_MS &&
    Math.random() < SAMPLING_RATE
  ) {
    const snapshot = await checkQuota();
    if (snapshot.available && snapshot.ratio > QUOTA_PRESSURE_THRESHOLD) {
      lastPreemptiveAt = Date.now();
      log.warn('Storage quota high — pre-emptive eviction', {
        ratio: Number(snapshot.ratio.toFixed(3)),
        usageMB: Math.round(snapshot.usage / 1024 / 1024),
        quotaMB: Math.round(snapshot.quota / 1024 / 1024),
      });
      try {
        await evictor();
      } catch (e) {
        log.warn('Pre-emptive eviction failed', {error: unwrapAbortError(e)});
      }
    }
  }

  try {
    await write();
    return;
  } catch (e) {
    if (!evictor || !(await isQuotaExceeded(e))) {
      log.error('bulkPut failed', {error: unwrapAbortError(e), records});
      throw e;
    }
    log.warn('QuotaExceededError on bulkPut — evicting and retrying', {
      records,
    });
    await evictor();
  }

  // Single retry. Another QuotaExceededError here means eviction did
  // not free enough — surface the failure rather than loop.
  await write();
}

/** Ask the browser for persistent storage. Idempotent across calls
 *  (localStorage flag) so it is safe to call after every sync. Returns
 *  `true` if persistence is granted (or already was), `false` otherwise. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (localStorage.getItem(PERSIST_FLAG) === '1') return true;
  } catch {
    // Storage unavailable: it is not known whether we asked, so ask.
  }
  if (
    typeof navigator === 'undefined' ||
    !('storage' in navigator) ||
    typeof navigator.storage.persist !== 'function'
  ) {
    return false;
  }
  try {
    const granted = await navigator.storage.persist();
    if (granted) {
      log.info('Persistent storage granted');
      try {
        localStorage.setItem(PERSIST_FLAG, '1');
      } catch {
        // Storage unavailable: the next sync asks again, and gets a yes.
      }
    }
    return granted;
  } catch (e) {
    log.warn('navigator.storage.persist threw', {
      error: unwrapAbortError(e),
    });
    return false;
  }
}

/** Rows deleted per transaction by {@link deleteUserData}. */
const DELETE_CHUNK = 2000;

/**
 * Deletes everything the user dashboard keeps of a user: their rows, cached
 * pies, sync state (keyed by the number, like the rows) and counters (keyed
 * by the string id), with their last-sync stamp.
 *
 * What vouches for the rows goes first, so a deletion cut off halfway (a
 * closed tab) leaves rows nothing trusts, not a "synced" account with
 * holes. The rows go by their keys, a chunk a transaction: one delete over a
 * large account held the table for seconds, and every read behind it.
 */
export async function deleteUserData(
  db: Database,
  uploaderId: number,
): Promise<void> {
  try {
    localStorage.removeItem(`${SYNC_KEY_PREFIX}${uploaderId}`);
  } catch {
    // Storage unavailable: there is no stamp to remove.
  }
  await db.sync_meta?.delete(uploaderId);
  await db.user_stats?.delete(String(uploaderId));
  await db.piestats.where('userId').equals(uploaderId).delete();
  const keys = await db.posts
    .where('uploader_id')
    .equals(uploaderId)
    .primaryKeys();
  for (let i = 0; i < keys.length; i += DELETE_CHUNK) {
    await db.posts.bulkDelete(keys.slice(i, i + DELETE_CHUNK));
  }
}

/**
 * Evict posts + piestats for the non-current user whose data was used
 * longest ago (`lastUsedAt`: their last sync, catch-up or visit), leaving
 * out one whose sync started within a day. Returns the evicted uid, or
 * `null` if no eligible user was found.
 *
 * Hard guarantee: never deletes data for `currentUserId` — the active
 * profile's analytics correctness must not be sacrificed for the sake
 * of a write.
 */
export async function evictOldestNonCurrentUser(
  db: Database,
  currentUserId: number | string,
): Promise<number | null> {
  const currentId =
    typeof currentUserId === 'number'
      ? currentUserId
      : Number.parseInt(currentUserId, 10);

  let oldestUid: number | null = null;
  let oldestTime = Number.POSITIVE_INFINITY;

  try {
    const allIds = await db.posts.orderBy('uploader_id').uniqueKeys();
    for (const uidRaw of allIds) {
      const uid = Number(uidRaw);
      if (!Number.isFinite(uid) || uid === currentId) continue;

      let syncStr: string | null = null;
      try {
        syncStr = localStorage.getItem(`${SYNC_KEY_PREFIX}${uid}`);
      } catch {
        // Storage unavailable: no stamp, so the user counts as the oldest.
      }
      const meta = await readSyncMeta(db, uid);
      if (Date.now() - (meta?.syncStartedAt ?? 0) < RECENT_SYNC_MS) continue;
      const t = lastUsedAt(syncStr ? new Date(syncStr).getTime() : null, meta);
      if (t < oldestTime) {
        oldestTime = t;
        oldestUid = uid;
      }
    }

    if (oldestUid === null) {
      log.info('No non-current user available for eviction');
      return null;
    }

    await deleteUserData(db, oldestUid);

    log.info('Evicted oldest non-current user', {
      uid: oldestUid,
      lastUsedMs: Number.isFinite(oldestTime) ? oldestTime : null,
    });
    return oldestUid;
  } catch (e) {
    log.warn('Eviction failed', {error: unwrapAbortError(e)});
    return null;
  }
}
