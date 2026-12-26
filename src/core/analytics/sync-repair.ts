import {POST_FIELDS_VERSION} from '../post-record';
import {
  patchSyncMeta,
  readSyncMeta,
  viewerTimeZone,
  type SyncMetaPatch,
} from '../sync-meta';
import {createLogger} from '../logger';
import {syncLockHeld} from '../sync-lock';
import {syncState} from './sync-state';
import type {TargetUser, SyncMetaRecord} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * What a sync leaves behind and how a later one repairs it: the marks of an
 * unfinished sync, a gap in the numbering, rows of posts that are gone.
 */

const log = createLogger('Analytics');

/** The date of the user's last complete sync on this browser, or null. */
function lastSyncStamp(uploaderId: number): string | null {
  return localStorage.getItem(`danbooru_grass_last_sync_${uploaderId}`);
}

/** Whether a sync of the user completed after `at` (ms). */
export function syncedSince(uploaderId: number, at: number): boolean {
  const stamp = lastSyncStamp(uploaderId);
  return stamp !== null && Date.parse(stamp) > at;
}

/**
 * What a resume that completed an interrupted first sync puts on record:
 * the fields version, watermark and zone that sync noted when it began
 * (`pendingSync`), as long as this run writes the same version in the same
 * zone. Nothing when there was no such sync.
 */
export function finishedSyncPatch(
  current: SyncMetaRecord | undefined,
): SyncMetaPatch {
  const pending = current?.pendingSync;
  if (!pending) return {};
  if (
    pending.fieldsVersion !== POST_FIELDS_VERSION ||
    pending.timeZone !== viewerTimeZone() ||
    (current.fieldsVersion ?? 0) >= POST_FIELDS_VERSION
  ) {
    return {pendingSync: undefined};
  }
  return {...pending, pendingSync: undefined, backfill: undefined};
}

/**
 * Notes what a first sync writes (`sync_meta.pendingSync`) from its first
 * page on: a resume that completes it can then put it on record.
 */
export function notePendingSync(
  manager: AnalyticsDataManager,
  uploaderId: number,
  firstResponseAt: number,
): void {
  void patchSyncMeta(manager.db, uploaderId, {
    pendingSync: {
      fieldsVersion: POST_FIELDS_VERSION,
      changeWatermark: firstResponseAt,
      timeZone: viewerTimeZone(),
    },
  });
}

/**
 * Whether the user's rows, though there may be enough of them, need a
 * sync: one that never completed (its mark is still set or no completion
 * is on record, and no tab is running it), a gap in their numbering, or
 * changes past the catch-up's reach. Nothing else repairs those, and
 * meanwhile the pies count remotely and the change catch-up is off.
 *
 * A sync cut off between its last page and its records (a closed tab)
 * left every row in: when the count is exactly Danbooru's, the records
 * are written here instead and nothing needs a sync.
 */
export async function needsRepairSync(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  total: number | null,
): Promise<boolean> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId || syncState.running) return false;
  try {
    const reasons = await repairReasons(manager, uploaderId);
    if (reasons.length === 0) return false;
    if (await syncLockHeld(uploaderId)) return false;
    const rows = await manager.rowCount(uploaderId);
    if (reasons.some(r => r !== 'unfinished') || rows !== total) {
      log.info('Rows need a sync', {uploaderId, reasons});
      return true;
    }
    await finishCutOffSync(manager, uploaderId);
    return false;
  } catch (e: unknown) {
    log.debug('Could not check the rows for a repair', {error: e});
    return false;
  }
}

/** Why {@link needsRepairSync} would sync the rows; none when they are fine. */
async function repairReasons(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<Array<'unfinished' | 'gap' | 'overflow'>> {
  if ((await manager.rowCount(uploaderId)) === 0) return [];
  const meta = await readSyncMeta(manager.db, uploaderId);
  const reasons: Array<'unfinished' | 'gap' | 'overflow'> = [];
  if (meta?.syncStartedAt !== undefined || !lastSyncStamp(uploaderId)) {
    reasons.push('unfinished');
  }
  if (meta?.renumbering || !(await manager.rowNumberingIntact(uploaderId))) {
    reasons.push('gap');
  }
  if (meta?.needsFullSync) reasons.push('overflow');
  return reasons;
}

/** Writes the records of a sync whose rows are all in ({@link needsRepairSync}). */
async function finishCutOffSync(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<void> {
  const meta = await readSyncMeta(manager.db, uploaderId);
  const at = meta?.syncStartedAt ?? Date.now();
  localStorage.setItem(
    `danbooru_grass_last_sync_${uploaderId}`,
    new Date(at).toISOString(),
  );
  await patchSyncMeta(manager.db, uploaderId, current => ({
    syncStartedAt: undefined,
    ...finishedSyncPatch(current),
  }));
  await manager.dropTimeZoneIfMixed(uploaderId);
  manager.forgetLocalRows(uploaderId);
  log.info('Finished the records of a sync that was cut off', {uploaderId});
}

/**
 * Drop this user's rows above `startId` that the just-completed sync did
 * not return — posts that vanished from Danbooru's search since the last
 * run: expunged (permanently destroyed), or no longer credited to this
 * uploader.
 *
 * Plain *deleted* posts are not ghosts: Danbooru's default search includes
 * them (no `status:` metatag needed — verified 2026-10-29 against this
 * sync's own query), so the re-fetch overwrites their row with
 * `is_deleted: true`. Only a post the search no longer returns at all
 * leaves a ghost. Without this pass the old row survives
 * while the posts that outlived it are renumbered, so its stale `no`
 * collides with a live post's: `[uploader_id+no]` milestone lookups pick
 * whichever row Dexie hands back first, local counts drift above the
 * remote count (making the needsSync check too lenient), and the scatter
 * plots a post that no longer exists. Only the >1200-post worker path is
 * affected — quickSync clears the user first, so it never accumulates ghosts.
 *
 * Ordering matters: this runs only after a clean run (`markFailed` never
 * fired) and only when at least one page committed. A partial run has not
 * seen every page, so a post missing from `seenIds` may simply be one we
 * never asked for — pruning on that evidence would delete live data. This
 * is also why the reconcile happens *after* the fetch rather than as a
 * delete-then-refetch before it: nothing is removed until the replacement
 * data is already committed, so an interrupted sync can never leave a hole.
 *
 * @param {number} uploaderId The user whose rows to reconcile.
 * @param {number} startId Rows at or below this id were outside the
 *   re-fetched window and are left alone.
 * @param {Set<number>} seenIds Post ids the remote returned this run.
 * @return {Promise<number>} How many ghost rows were deleted.
 */
export async function pruneGhostPosts(
  manager: AnalyticsDataManager,
  uploaderId: number,
  startId: number,
  seenIds: Set<number>,
): Promise<number> {
  // Keys-only index scan: `id` IS the posts table's primary key, so the
  // range/seen filtering can happen on the returned numbers. A
  // filter().primaryKeys() combination would instantiate every row of what
  // can be a 100k-row table just to read its id back out.
  const allIds = (await manager.db.posts
    .where('uploader_id')
    .equals(uploaderId)
    .primaryKeys()) as number[];
  const ghostIds = allIds.filter(id => id > startId && !seenIds.has(id));

  if (ghostIds.length === 0) return 0;

  await manager.db.posts.bulkDelete(ghostIds);
  log.debug('Pruned remotely-deleted posts', {
    uploaderId,
    startId,
    pruned: ghostIds.length,
  });
  return ghostIds.length;
}

/**
 * After a sync that wrote every one of the user's rows from the first
 * post on (T-402): the rows hold the current fields version
 * (`POST_FIELDS_VERSION`), reflect Danbooru as of the run's first response,
 * and carry `created_at` strings in the viewer's current time zone. A resume
 * sync, which re-fetches only the last month, changes none of the three. The
 * sync is over: its in-progress mark goes (T-404).
 */
export async function recordFullSyncMeta(
  manager: AnalyticsDataManager,
  uploaderId: number,
  firstResponseAt: number,
): Promise<void> {
  await patchSyncMeta(manager.db, uploaderId, {
    fieldsVersion: POST_FIELDS_VERSION,
    changeWatermark: firstResponseAt,
    timeZone: viewerTimeZone(),
    syncStartedAt: undefined,
    // A new watermark: catch-up progress against the old one is void,
    // and so is a backfill's plan (every row is at this version now).
    catchUp: undefined,
    backfill: undefined,
    needsFullSync: undefined,
    pendingSync: undefined,
    renumbering: undefined,
  });
}
