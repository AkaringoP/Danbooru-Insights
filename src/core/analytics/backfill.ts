/**
 * The fields backfill (T-403): rewrites a user's rows with the fields a newer
 * version of the script stores.
 */
import {
  POST_FIELDS_VERSION,
  SYNC_POST_FIELDS,
  toPostRecord,
} from '../post-record';
import {
  patchSyncMeta,
  readSyncMeta,
  responseServerTime,
  viewerTimeZone,
} from '../sync-meta';
import {createLogger} from '../logger';
import {evictOldestNonCurrentUser, writeSafe} from '../quota-manager';
import {withSyncLock} from '../sync-lock';
import type {TargetUser, PostRecord, DanbooruPost} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

// ============================================================
// Backfill failure tracking (Task 4 — backfill error recovery)
// ============================================================

/**
 * Persisted failure state for `backfillPostMetadata`. Stored in localStorage
 * under {@link backfillFailureStorageKey} so the cooldown survives page
 * reloads — without persistence, every dashboard open would retry a
 * persistently-failing backfill, hammering the API in an infinite loop.
 */
export interface BackfillFailureState {
  /** Unix ms of the most recent failed attempt. */
  lastAttemptAt: number;
  /** Number of consecutive failures since the last success. */
  failureCount: number;
}

/** After this many consecutive failures, the user enters cooldown. */
export const BACKFILL_FAILURE_THRESHOLD = 3;

/** Cooldown duration. After this, one retry is allowed. */
export const BACKFILL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** localStorage key for a user's persisted failure state. */
export function backfillFailureStorageKey(uploaderId: number): string {
  return `di_backfill_failure_${uploaderId}`;
}

/**
 * Pure cooldown decision. Returns true if the user has hit the failure
 * threshold AND the last attempt is still within the cooldown window.
 *
 * Exported as a standalone function (not a class method) so unit tests can
 * exercise the threshold/cooldown logic without instantiating the full
 * AnalyticsDataManager (Dexie + RateLimiter).
 */
export function isBackfillInCooldown(
  state: BackfillFailureState | null,
  now: number = Date.now(),
): boolean {
  if (!state) return false;
  return (
    state.failureCount >= BACKFILL_FAILURE_THRESHOLD &&
    now - state.lastAttemptAt < BACKFILL_COOLDOWN_MS
  );
}

/**
 * Pure increment. Returns the next failure state after recording one more
 * failure. Does not touch localStorage.
 */
export function recordFailure(
  prev: BackfillFailureState | null,
  now: number = Date.now(),
): BackfillFailureState {
  return {
    lastAttemptAt: now,
    failureCount: (prev?.failureCount ?? 0) + 1,
  };
}

/**
 * Whether an HTTP status code should count as a hard failure for cooldown
 * purposes. 429 is excluded because the rate-limiter already triggers a
 * global backoff for it — counting 429 as a failure would double-penalize
 * the user (rate-limiter cooldown + our cooldown), and the rate-limiter
 * cooldown is the right place to handle it.
 */
export function shouldCountHttpAsFailure(status: number): boolean {
  return status !== 429;
}

/** Id ranges a fields backfill walks in parallel (T-403). */
const BACKFILL_RANGES = 3;

/**
 * Splits sorted ids into up to `parts` contiguous ranges of about the same
 * number of ids, as `{after, to}`: a range holds the ids in (after, to].
 * The first starts just below the smallest id.
 */
export function splitIdRanges(
  sortedIds: number[],
  parts: number,
): Array<{after: number; to: number}> {
  const n = sortedIds.length;
  if (n === 0) return [];
  const k = Math.max(1, Math.min(parts, n));
  const ranges: Array<{after: number; to: number}> = [];
  let after = sortedIds[0] - 1;
  for (let i = 1; i <= k; i++) {
    const to = sortedIds[Math.ceil((n * i) / k) - 1];
    if (to > after) {
      ranges.push({after, to});
      after = to;
    }
  }
  return ranges;
}

/** A backfill under way in this tab, and who hears its progress. */
interface BackfillRunEntry {
  promise: Promise<void>;
  run?: BackfillRun;
  listeners: Set<(current: number, total: number) => void>;
  /** The latest progress report, for a caller that joins later. */
  last?: [current: number, total: number];
}

/** One run of the fields backfill, shared by its parallel ranges. */
interface BackfillRun {
  /** Server time of the first response (the watermark), once known. */
  from: number | undefined;
  /** The viewer's time zone at the start: the zone of what it writes. */
  zone: string | undefined;
  /** The plan, with each range's progress; saved after every page. */
  ranges: Array<{after: number; to: number}>;
  failed: boolean;
  /** The run has counted toward the cooldown (once per run, see below). */
  failureRecorded: boolean;
  done: number;
  total: number;
  /** The plan is in `sync_meta`; from then on it must be there. */
  planned: boolean;
  /**
   * Nothing left to do for this run: the user was reset, or a sync from
   * the start wrote every row at this version, and the plan went with it.
   */
  over: boolean;
}

/**
 * Reads the persisted backfill failure state for a user. Returns null if
 * absent or unparseable. Localized I/O wrapper around the storage key
 * defined in {@link backfillFailureStorageKey}.
 */
function getBackfillFailureState(
  uploaderId: number,
): BackfillFailureState | null {
  const raw = localStorage.getItem(backfillFailureStorageKey(uploaderId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as BackfillFailureState;
  } catch {
    return null;
  }
}

/** Persists the backfill failure state for a user. */
function setBackfillFailureState(
  uploaderId: number,
  state: BackfillFailureState,
): void {
  localStorage.setItem(
    backfillFailureStorageKey(uploaderId),
    JSON.stringify(state),
  );
}

/**
 * A fields backfill that stopped before its end (an HTTP error, a 429, a
 * network failure): its progress is saved and a later run goes on from it.
 */
export class BackfillStoppedError extends Error {
  constructor() {
    super('The update of the stored posts stopped before its end');
    this.name = 'BackfillStoppedError';
  }
}

/** Removes any persisted backfill failure state for a user. */
function clearBackfillFailureState(uploaderId: number): void {
  localStorage.removeItem(backfillFailureStorageKey(uploaderId));
}

/**
 * Records one more backfill failure and emits a console warning so devs
 * can spot infinite-retry loops in dev tools.
 */
function recordBackfillFailure(uploaderId: number): void {
  const next = recordFailure(getBackfillFailureState(uploaderId));
  setBackfillFailureState(uploaderId, next);
  log.warn('Backfill failure recorded', {
    uploaderId,
    failureCount: next.failureCount,
    threshold: BACKFILL_FAILURE_THRESHOLD,
  });
}

/**
 * Whether to run {@link backfillPostMetadata} now: the user has rows but
 * `sync_meta` does not say they hold the current fields version
 * (`POST_FIELDS_VERSION`: 2 from T-403, 3 from T-703, 4 from the v10
 * sources), and the backfill is not in failure cooldown.
 *
 * Version 2 includes the v9.x metadata (down_score / is_deleted /
 * is_banned) this backfill was first written for, so the old
 * `di_post_metadata_v2_*` flag and its row scan are no longer read.
 *
 * The cooldown gate lives here (rather than inside `backfillPostMetadata`)
 * so that the scatter widget never sees `needsBackfill: true` during
 * cooldown — avoids the brief 'updating…' label flicker that would
 * otherwise appear if the backfill function returned immediately.
 */
export async function needsPostMetadataBackfill(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<boolean> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return false;

  const meta = await readSyncMeta(manager.db, uploaderId);
  if ((meta?.fieldsVersion ?? 0) >= POST_FIELDS_VERSION) return false;

  if (isBackfillInCooldown(getBackfillFailureState(uploaderId))) {
    return false;
  }

  return (await manager.rowCount(uploaderId)) > 0;
}

/**
 * Brings a user's rows to the current fields version (T-403; the tag
 * flags of version 3, T-703). Every row the user
 * had when the backfill started is fetched again — the tag fields and
 * the metadata alike, with the sync's `only=` — and rebuilt by
 * `toPostRecord` under its own `no`, so the numbering stays.
 *
 * Not only the rows that lack the fields: the change watermark recorded
 * at the end is the server time of the backfill's first response, so
 * every row must have been fetched after it (a row a resume sync wrote
 * earlier would otherwise miss the changes in between).
 *
 * The rows' id span is cut into {@link BACKFILL_RANGES} ranges walked in
 * parallel, each in id order (`id:a..b order:id`, 2 search terms: fine
 * for a logged-out viewer). The plan and each range's progress are kept
 * in `sync_meta.backfill`, so an interrupted run resumes where it stopped
 * with the same watermark. Rows a sync adds meanwhile fall outside the
 * ranges and need nothing: the sync wrote them with the current version,
 * after it.
 *
 * Failures: an HTTP error (except 429) or a network error counts toward
 * the cooldown; a 429 only stops this run (the rate limiter is already
 * pausing). A run stopped by either rejects with
 * {@link BackfillStoppedError}, its progress saved. Meanwhile the dashboard counts what the rows cannot give yet:
 * every pie below version 2, the secondary pies below 3 (T-406, T-703);
 * below 4 the Source pie waits and the Artist pie is counted remotely.
 *
 * @param userInfo Target user
 * @param onProgress Optional progress callback (current, total)
 */
export async function backfillPostMetadata(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  onProgress?: (current: number, total: number) => void,
): Promise<void> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return;

  // One run per user in this tab: a dashboard closed and opened again
  // during a long backfill joins the run under way instead of starting a
  // second one over the same ranges (twice the requests, and two runs
  // saving their progress over each other).
  const running = backfillRuns.get(uploaderId);
  if (running) {
    // The run's later progress, and where it stands now.
    if (onProgress) {
      running.listeners.add(onProgress);
      if (running.last) onProgress(...running.last);
    }
    // A run another open's manager started rewrites the rows this one
    // has read too.
    return running.promise.then(() => manager.forgetLocalRows(uploaderId));
  }
  const entry: BackfillRunEntry = {
    promise: Promise.resolve(),
    listeners: new Set(onProgress ? [onProgress] : []),
  };
  // One run across the tabs too: a second one waits, then finds the rows
  // at the current version and sends nothing.
  entry.promise = withSyncLock(
    'backfill',
    uploaderId,
    () =>
      runPostMetadataBackfill(
        manager,
        userInfo,
        uploaderId,
        entry,
        (current, total) => {
          entry.last = [current, total];
          for (const fn of entry.listeners) fn(current, total);
        },
      ),
    {wait: true},
  )
    .then(() => manager.forgetLocalRows(uploaderId))
    .finally(() => backfillRuns.delete(uploaderId));
  backfillRuns.set(uploaderId, entry);
  return entry.promise;
}

/** The backfills under way in this tab, by user; a reset ends the user's. */
export const backfillRuns = new Map<number, BackfillRunEntry>();

async function runPostMetadataBackfill(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  uploaderId: number,
  entry: BackfillRunEntry,
  onProgress?: (current: number, total: number) => void,
): Promise<void> {
  const meta = await readSyncMeta(manager.db, uploaderId);
  if ((meta?.fieldsVersion ?? 0) >= POST_FIELDS_VERSION) return;

  // Ids only: the rows themselves are read page by page as they are
  // rewritten, so a sync meanwhile keeps the numbers it gave them.
  const ids = (await manager.db.posts
    .where('uploader_id')
    .equals(uploaderId)
    .primaryKeys()) as number[];
  if (ids.length === 0) return;
  ids.sort((a, b) => a - b);
  // A saved plan is resumed only when it was for this fields version and
  // made in this time zone: the pages it has done wrote those fields, and
  // `created_at` in that zone. Any other plan starts over.
  const zone = viewerTimeZone();
  const plan =
    meta?.backfill?.version === POST_FIELDS_VERSION &&
    meta.backfill.timeZone === zone
      ? meta.backfill
      : undefined;
  const run: BackfillRun = {
    from: plan?.from,
    zone,
    ranges: (plan?.ranges ?? splitIdRanges(ids, BACKFILL_RANGES)).map(r => ({
      ...r,
    })),
    failed: false,
    failureRecorded: false,
    done: 0,
    total: 0,
    planned: plan !== undefined,
    over: false,
  };
  entry.run = run;
  run.total = ids.filter(id =>
    run.ranges.some(r => id > r.after && id <= r.to),
  ).length;
  if (onProgress) onProgress(0, run.total);

  await Promise.all(
    run.ranges.map(range =>
      backfillRange(manager, userInfo, uploaderId, range, run, onProgress),
    ),
  );
  // Stopped short: the plan is kept and a later open goes on from it.
  // The caller hears it as a failure, so that it does not report an
  // update that ended well.
  if (run.failed) throw new BackfillStoppedError();

  if (!run.over) {
    await patchSyncMeta(manager.db, uploaderId, current =>
      run.planned && !current?.backfill
        ? null
        : {
            fieldsVersion: POST_FIELDS_VERSION,
            changeWatermark: run.from ?? Date.now(),
            timeZone: run.zone,
            backfill: undefined,
            catchUp: undefined,
            needsFullSync: undefined,
          },
    );
  }
  // Full success: any earlier failure history is stale.
  clearBackfillFailureState(uploaderId);
  manager.forgetLocalRows(uploaderId);
}

/**
 * Walks one id range of a {@link backfillPostMetadata} run to its end,
 * saving the run's progress after every page. Stops when the run has
 * failed elsewhere.
 */
async function backfillRange(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  uploaderId: number,
  range: {after: number; to: number},
  run: BackfillRun,
  onProgress?: (current: number, total: number) => void,
): Promise<void> {
  const name = userInfo.name.replace(/ /g, '_');
  const limit = 200;
  while (!run.failed && !run.over && range.after < range.to) {
    const params = new URLSearchParams({
      tags: `user:${name} status:any id:${range.after + 1}..${range.to} order:id`,
      limit: String(limit),
      only: SYNC_POST_FIELDS,
    });
    const batch = await fetchBackfillPage(
      manager,
      `/posts.json?${params.toString()}`,
      uploaderId,
      run,
    );
    if (!batch) {
      run.failed = true;
      return;
    }

    if (run.over) return;
    const written = await manager.rewriteRows(uploaderId, batch, () => true);
    if (written > 0) {
      run.done += written;
      if (onProgress) onProgress(run.done, run.total);
    }

    range.after = batch.length < limit ? range.to : batch[batch.length - 1].id;
    await saveBackfillPlan(manager, uploaderId, run);
  }
}

/**
 * Saves a backfill's progress. A plan saved before and gone since means
 * the rows are no longer this run's to update (a reset, or a sync from
 * the start that finished meanwhile): the run ends there, and writing the
 * plan back would vouch for rows it did not write.
 */
async function saveBackfillPlan(
  manager: AnalyticsDataManager,
  uploaderId: number,
  run: BackfillRun,
): Promise<void> {
  const saved = await patchSyncMeta(manager.db, uploaderId, current => {
    if (run.over || (run.planned && !current?.backfill)) {
      run.over = true;
      return null;
    }
    return {
      backfill: {
        from: run.from ?? Date.now(),
        ranges: run.ranges,
        version: POST_FIELDS_VERSION,
        timeZone: run.zone,
      },
    };
  });
  if (saved) run.planned = true;
}

/**
 * Rebuilds the user's stored rows from fetched posts, each under the `no`
 * it has at the moment of writing: rows read and written in one
 * transaction, so that a sync finishing in between is not given back the
 * numbers from before it, and rows a reset deleted stay deleted. A post
 * the rows lack is the sync's to add. Returns how many were written.
 */
export async function rewriteRows(
  manager: AnalyticsDataManager,
  uploaderId: number,
  posts: DanbooruPost[],
  changed: (post: DanbooruPost, row: PostRecord) => boolean,
): Promise<number> {
  if (posts.length === 0) return 0;
  const table = manager.db.posts;
  let written = 0;
  await writeSafe(
    () =>
      manager.db.transaction('rw', table, async () => {
        const stored = await table.bulkGet(posts.map(p => p.id));
        const rows: PostRecord[] = [];
        posts.forEach((p, i) => {
          const row = stored[i];
          if (!row || row.uploader_id !== uploaderId) return;
          if (changed(p, row)) rows.push(toPostRecord(p, row.no));
        });
        if (rows.length > 0) await table.bulkPut(rows);
        written = rows.length;
      }),
    () => evictOldestNonCurrentUser(manager.db, uploaderId),
    posts.length,
  );
  return written;
}

/**
 * One backfill page, or null when the run must stop (the failure is
 * recorded for the cooldown, except a 429). The first response fixes
 * the run's watermark (`run.from`) if a resumed plan has none.
 */
async function fetchBackfillPage(
  manager: AnalyticsDataManager,
  url: string,
  uploaderId: number,
  run: BackfillRun,
): Promise<DanbooruPost[] | null> {
  try {
    const resp = await manager.rateLimiter.fetch(url);
    if (!resp.ok) {
      if (shouldCountHttpAsFailure(resp.status)) {
        log.warn('Backfill HTTP error — pausing backfill', {
          status: resp.status,
          url,
        });
        recordBackfillRunFailure(run, uploaderId);
      } else {
        // 429: the rate limiter is already pausing; not our failure.
        log.warn('Backfill HTTP 429 — stopping this run');
      }
      return null;
    }
    run.from ??= responseServerTime(resp, Date.now());
    const batch: unknown = await resp.json();
    if (!Array.isArray(batch)) throw new Error('Backfill page is not a list');
    return batch as DanbooruPost[];
  } catch (e) {
    // Network or parse failure: rarely transient at page-load scale, and
    // the cooldown gives 24 h before the next try.
    log.warn('Backfill fetch failed', {error: e, url});
    recordBackfillRunFailure(run, uploaderId);
    return null;
  }
}

/**
 * Counts a failed run toward the cooldown once, however many of its
 * parallel ranges fail. The cooldown means three failed runs; the
 * ranges' requests are in flight together and tend to fail together,
 * so counting each one could put a single bad moment straight into 24 h
 * of cooldown (a browser check on 2026-11-15 found an account already in
 * cooldown on the build's first day).
 */
function recordBackfillRunFailure(run: BackfillRun, uploaderId: number): void {
  if (run.failureRecorded) return;
  run.failureRecorded = true;
  recordBackfillFailure(uploaderId);
}
