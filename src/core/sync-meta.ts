/**
 * Per-user sync state in `sync_meta` (schema v13, `SyncMetaRecord`) and the
 * small readings that go into it.
 */
import {createLogger} from './logger';
import type {Database} from './database';
import type {SyncMetaRecord} from '../types';

const log = createLogger('SyncMeta');

/** The user's row, or undefined (also when it cannot be read). */
export async function readSyncMeta(
  db: Database,
  userId: number,
): Promise<SyncMetaRecord | undefined> {
  if (!db.sync_meta) return undefined;
  try {
    return await db.sync_meta.get(userId);
  } catch (e) {
    log.warn('Failed to read sync_meta', {userId, error: e});
    return undefined;
  }
}

/** The fields of a user's row that a patch may set. */
export type SyncMetaPatch = Partial<Omit<SyncMetaRecord, 'userId'>>;

/**
 * Merges `patch` into the user's row (created if missing), read and written
 * in one transaction so two tabs cannot drop each other's fields. A patch
 * given as a function is made from the row as it stands in the transaction;
 * null leaves it alone. False when nothing was written: a null patch, or a
 * failure, which is logged (sync state must not fail a sync).
 */
export async function patchSyncMeta(
  db: Database,
  userId: number,
  patch:
    | SyncMetaPatch
    | ((current: SyncMetaRecord | undefined) => SyncMetaPatch | null),
): Promise<boolean> {
  if (!db.sync_meta) return false;
  try {
    let written = false;
    await db.transaction('rw', db.sync_meta, async () => {
      const current = await db.sync_meta.get(userId);
      const next = typeof patch === 'function' ? patch(current) : patch;
      if (!next) return;
      await db.sync_meta.put({...current, ...next, userId});
      written = true;
    });
    return written;
  } catch (e) {
    log.warn('Failed to write sync_meta', {userId, error: e});
    return false;
  }
}

/**
 * When the user's stored data was last of use (ms), 0 when never: the
 * newest of their last complete sync, a sync's start, a change catch-up and
 * a visit to their profile. An account opened every day is kept current by
 * the catch-up alone and may not be synced for weeks, so the sync's date
 * by itself does not say that the data is stale.
 */
export function lastUsedAt(
  lastSyncAt: number | null,
  meta: SyncMetaRecord | undefined,
): number {
  const times = [
    lastSyncAt,
    meta?.syncStartedAt,
    meta?.caughtUpAt,
    meta?.lastVisitedAt,
  ].filter((t): t is number => typeof t === 'number' && !Number.isNaN(t));
  return Math.max(0, ...times);
}

/**
 * The server's clock at a response, from its `Date` header (ms since
 * epoch; one-second precision), or `fallback` when there is none. Change
 * watermarks are compared with the server's `updated_at`, so the client's
 * clock, which may be off, is only a last resort.
 */
export function responseServerTime(resp: Response, fallback: number): number {
  const header = resp.headers?.get?.('date');
  const t = header ? Date.parse(header) : NaN;
  return Number.isNaN(t) ? fallback : t;
}

/**
 * The viewer's Danbooru time zone (`<body data-current-user-time-zone>`),
 * which decides the dates in `created_at` strings; undefined off a
 * Danbooru page.
 */
export function viewerTimeZone(): string | undefined {
  if (typeof document === 'undefined' || !document.body) return undefined;
  return document.body.dataset.currentUserTimeZone || undefined;
}
