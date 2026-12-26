/**
 * The change catch-up (T-407): rewrites the rows of posts changed since the
 * last look.
 */
import {
  afterCatchUpPage,
  startCatchUp,
  type CatchUpCursor,
  type CatchUpStep,
} from '../change-catch-up';
import {LOCAL_PIES_FIELDS_VERSION, SYNC_POST_FIELDS} from '../post-record';
import {
  patchSyncMeta,
  readSyncMeta,
  viewerTimeZone,
  type SyncMetaPatch,
} from '../sync-meta';
import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {syncState} from './sync-state';
import type {TargetUser, SyncMetaRecord, DanbooruPost} from '../../types';
import {SYNC_SEGMENT_PAGES} from './sync-full';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/** Posts per `order:change` page of the change catch-up (T-407). */
const CATCH_UP_PAGE_LIMIT = 200;

/**
 * The watermark a change catch-up starts from, or null when it should not
 * run now (T-407): rows below fields version 2 or without a watermark, a
 * sync under way or failed, a walk already past the page limit, or one
 * completed within `ttlMs`.
 */
export function catchUpWatermark(
  meta: SyncMetaRecord | undefined,
  now: number,
  ttlMs: number,
): number | null {
  if (!meta || meta.changeWatermark === undefined) return null;
  if ((meta.fieldsVersion ?? 0) < LOCAL_PIES_FIELDS_VERSION) return null;
  if (meta.syncStartedAt !== undefined || meta.needsFullSync) return null;
  // A time ahead of the clock (it was set back since) does not hold it.
  if (
    meta.caughtUpAt !== undefined &&
    meta.caughtUpAt <= now &&
    now - meta.caughtUpAt < ttlMs
  ) {
    return null;
  }
  return meta.changeWatermark;
}

/** A patch for a row that must still be there: a reset meanwhile keeps it
 *  gone. */
function onRecord(
  patch: SyncMetaPatch,
): (current: SyncMetaRecord | undefined) => SyncMetaPatch | null {
  return current => (current ? patch : null);
}

/**
 * Brings the user's rows up to date with the posts changed on Danbooru
 * since the last sync or catch-up (T-407, decision G-2): reads
 * `user:X order:change` (2 search terms), 200 at a time with the sync's
 * fields, and overwrites the rows it has, each under its own `no`. Posts
 * the rows lack are left to the sync. The walk's decisions — where to
 * stop, how to resume — are in `core/change-catch-up.ts`; progress is
 * saved in `sync_meta.catchUp` after every tail page.
 *
 * Runs only for rows of fields version 2 with a watermark, outside a
 * sync, and once per count TTL (`caughtUpAt`). Usually one request. A
 * walk past the page limit marks `needsFullSync`: the pies count remotely
 * and the next sync starts over.
 *
 * @return How many rows were overwritten (0 when it did not run).
 */
export async function catchUpChanges(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<{changed: number}> {
  const uploaderId = parseInt(userInfo.id || '0');
  if (!uploaderId || !userInfo.name) return {changed: 0};
  if (syncState.running) return {changed: 0};

  const meta = await readSyncMeta(manager.db, uploaderId);
  const watermark = catchUpWatermark(meta, Date.now(), getCountCacheTtlMs());
  if (watermark === null) return {changed: 0};

  const name = userInfo.name.replace(/ /g, '_');
  let cursor: CatchUpCursor | null = startCatchUp(watermark, meta?.catchUp);
  let changed = 0;
  while (cursor) {
    const batch = await fetchChangePage(manager, name, cursor.page);
    if (!batch) break; // Saved progress stays: the next open resumes.
    changed += await applyChangedPosts(manager, uploaderId, batch);
    const step = afterCatchUpPage(
      cursor,
      watermark,
      batch.map(p => Date.parse(p.updated_at ?? '')).filter(t => !isNaN(t)),
      CATCH_UP_PAGE_LIMIT,
      SYNC_SEGMENT_PAGES,
    );
    cursor = await recordCatchUpStep(manager, uploaderId, step, watermark);
  }
  if (changed > 0) {
    manager.forgetLocalRows(uploaderId);
    await manager.dropTimeZoneIfMixed(uploaderId);
  }
  return {changed};
}

/**
 * After rows were written without rewriting them all (a catch-up, a
 * resume sync): `created_at` carries the viewer's time zone, so when that
 * is not the zone on record the rows now mix two and the record goes.
 * Grass then stops reading its days from them (`syncedPostsUsable`) until
 * a sync or a backfill rewrites every row.
 */
export async function dropTimeZoneIfMixed(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<void> {
  const meta = await readSyncMeta(manager.db, uploaderId);
  if (meta?.timeZone === undefined) return;
  if (meta.timeZone === viewerTimeZone()) return;
  await patchSyncMeta(manager.db, uploaderId, {timeZone: undefined});
}

/**
 * Saves what a catch-up step means in `sync_meta` and gives the next
 * cursor, or null when the walk is over: done (new watermark, the time
 * of completion), past the page limit (`needsFullSync`), or a tail page
 * read (progress saved; the head phase saves nothing).
 */
async function recordCatchUpStep(
  manager: AnalyticsDataManager,
  uploaderId: number,
  step: CatchUpStep,
  watermark: number,
): Promise<CatchUpCursor | null> {
  if (step.kind === 'overflow') {
    log.warn('Change catch-up past the page limit, full sync needed', {
      uploaderId,
    });
    await patchSyncMeta(
      manager.db,
      uploaderId,
      onRecord({
        needsFullSync: true,
        catchUp: undefined,
      }),
    );
    return null;
  }
  if (step.kind === 'done') {
    await patchSyncMeta(
      manager.db,
      uploaderId,
      onRecord({
        changeWatermark: step.watermark,
        catchUp: undefined,
        caughtUpAt: Date.now(),
      }),
    );
    return null;
  }
  const cursor = step.cursor;
  if (cursor.phase === 'tail') {
    await patchSyncMeta(
      manager.db,
      uploaderId,
      onRecord({
        catchUp: {page: cursor.page, headAt: cursor.headAt ?? watermark},
      }),
    );
  }
  return cursor;
}

/** One `order:change` page of the user's posts, or null on a failure. */
async function fetchChangePage(
  manager: AnalyticsDataManager,
  name: string,
  page: number,
): Promise<DanbooruPost[] | null> {
  const params = new URLSearchParams({
    tags: `user:${name} order:change`,
    limit: String(CATCH_UP_PAGE_LIMIT),
    page: String(page),
    only: SYNC_POST_FIELDS,
  });
  try {
    const resp = await manager.rateLimiter.fetch(
      `/posts.json?${params.toString()}`,
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const batch: unknown = await resp.json();
    if (!Array.isArray(batch)) throw new Error('Change page is not a list');
    return batch as DanbooruPost[];
  } catch (e: unknown) {
    log.warn('Change catch-up page failed', {page, error: e});
    return null;
  }
}

/**
 * Overwrites the rows of this page's posts that changed (a different
 * `updated_at`), each under its own `no`; returns how many. A post the
 * rows lack is the sync's to add.
 */
async function applyChangedPosts(
  manager: AnalyticsDataManager,
  uploaderId: number,
  batch: DanbooruPost[],
): Promise<number> {
  // The first page is read on every run, changed or not: a row already
  // as new as its post is left alone (and keeps what the milestone lookup
  // stored on it).
  return manager.rewriteRows(uploaderId, batch, (p, row) => {
    const updatedAt = Date.parse(p.updated_at ?? '');
    return isNaN(updatedAt) || row.upd !== updatedAt;
  });
}
