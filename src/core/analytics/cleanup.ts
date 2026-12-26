/**
 * Deleting stored data, other users' stale rows or one user's, and refreshing
 * the statistics after a sync.
 */
import {readSyncMeta, lastUsedAt} from '../sync-meta';
import {perfLogger} from '../perf-logger';
import {createLogger} from '../logger';
import {deleteUserData} from '../quota-manager';
import {withSyncLock} from '../sync-lock';
import {CONFIG} from '../../config';
import {syncState} from './sync-state';
import {pruneImplicationCache} from '../top-level-tags';
import type {TargetUser, SyncMetaRecord} from '../../types';
import {backfillRuns} from './backfill';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/**
 * Whether the stale-data cleanup may delete another user's rows: nothing
 * of theirs was of use within `threshold` ({@link lastUsedAt}). A sync's
 * start counts (T-404: a first sync that failed leaves no completion
 * stamp, and the next cleanup deleted what it had committed), and so do a
 * change catch-up and a visit: an account opened every day needs no sync
 * for weeks, and its rows went with the next sync of another user.
 */
export function isStaleUser(
  lastSyncAt: number | null,
  meta: SyncMetaRecord | undefined,
  now: number,
  threshold: number,
): boolean {
  return now - lastUsedAt(lastSyncAt, meta) > threshold;
}

/**
 * Cleans up data for other users if they haven't been synced in 14 days.
 * Run by the app after a sync, once its dashboard is painted (T-503):
 * inside the sync it held the dashboard back while it deleted.
 * @param {number|string} currentUserId - The ID of the currently active user (to skip).
 */
export async function cleanupStaleData(
  manager: AnalyticsDataManager,
  currentUserId: number | string,
): Promise<void> {
  const currentId =
    typeof currentUserId === 'number' ? currentUserId : parseInt(currentUserId);
  const THRESHOLD = CONFIG.ANALYTICS_CLEANUP_THRESHOLD_MS;
  const now = new Date().getTime();

  try {
    // 1. Get all unique uploader_ids from DB
    // Dexie doesn't have a direct 'distinct' query efficiently without keys.
    // But we can iterate unique keys if indexed? 'uploader_id' is indexed.
    const allIds = await manager.db.posts.orderBy('uploader_id').uniqueKeys();

    for (const uid of allIds) {
      if (uid === currentId) continue; // Skip current user

      const syncKey = `danbooru_grass_last_sync_${uid}`;
      const lastSyncStr = localStorage.getItem(syncKey);
      const meta = await readSyncMeta(manager.db, uid as number);

      const shouldDelete = isStaleUser(
        lastSyncStr ? new Date(lastSyncStr).getTime() : null,
        meta,
        now,
        THRESHOLD,
      );

      if (shouldDelete) {
        await deleteUserData(manager.db, uid as number);
      }
    }
  } catch (e: unknown) {
    log.warn('Stale data cleanup failed', {error: e});
  }
  // The user dashboard writes implication rows too; without this they were
  // only pruned by a tag page's daily sweep (T-505, from T-309).
  await pruneImplicationCache(manager.db, now);
}

/**
 * Refreshes the *critical* cached statistics for the user — the ones the
 * dashboard must show fresh on the very first paint after a sync:
 * status/rating counts, milestones, level history, and top/recent popular
 * posts. Cheap set (~18 API calls, ~2-3s) so it stays on the blocking sync
 * path.
 *
 * The heavy tag-distribution + tag-cloud fetchers (character/copyright/
 * fav-copyright/breasts/hair×2 + 4 tag clouds, ~130-260 calls) are
 * DELIBERATELY NOT refreshed here. Adding a handful of posts barely moves a
 * top-10 distribution, so those render from the previous sync's piestats
 * cache and freshen in the background via the dashboard's SWR
 * revalidate (post-paint) — see [user-analytics-data.ts]. This is what took
 * the post-sync dashboard open from ~30s down to ~3-6s (audit H-2 / R2).
 *
 * `getRandomPosts` was also dropped: the dashboard fetches its own random
 * pick fresh on every open, so warming it here was pure waste (audit L-1).
 *
 * @param {Object} userInfo The user's info object.
 * @return {Promise<void>}
 */
export async function refreshCriticalStats(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  isFullSync: boolean,
): Promise<void> {
  perfLogger.start('dbi:db:refresh:total');
  try {
    await Promise.all([
      perfLogger.wrap('dbi:db:refresh:status', () =>
        manager.getStatusDistribution(userInfo, null, true),
      ),
      perfLogger.wrap('dbi:db:refresh:rating', () =>
        manager.getRatingDistribution(userInfo, null, true),
      ),
      // Warm the level-change-history cache on every sync — the dashboard
      // always reads it, and the API is cheap (no per-user search
      // combinatorics).
      perfLogger.wrap('dbi:db:refresh:levelChanges', () =>
        manager.getLevelChangeHistory(userInfo, true),
      ),
      // Warm the milestones cache for the step=1000 view that renderDashboard
      // always requests. Both NSFW values so toggling is a cache hit too —
      // NSFW first: its thumbnail lookup covers every milestone row, so the
      // SFW pass finds them filled instead of asking for the same posts
      // (T-506).
      (async () => {
        await perfLogger.wrap('dbi:db:refresh:milestonesNsfw', () =>
          manager.getMilestones(userInfo, true, 1000, true),
        );
        await perfLogger.wrap('dbi:db:refresh:milestonesSfw', () =>
          manager.getMilestones(userInfo, false, 1000, true),
        );
      })(),
      // Popular posts are API-driven (order:score, age:<1w) and cached in
      // piestats. Refresh on EVERY sync — a partial (incremental) sync must
      // freshen them too, otherwise the post-sync dashboard render serves
      // the pre-sync cache. (Previously gated to full sync only, which left
      // large users' Recent/Most Popular stale after every re-sync.)
      perfLogger.wrap('dbi:db:refresh:topPostsByType', () =>
        manager.getTopPostsByType(userInfo, true),
      ),
      perfLogger.wrap('dbi:db:refresh:recentPopular', () =>
        manager.getRecentPopularPosts(userInfo, true),
      ),
    ]);
  } catch (e: unknown) {
    log.warn('Failed to refresh critical stats', {error: e});
  } finally {
    perfLogger.end('dbi:db:refresh:total', {isFullSync});
  }
}

/**
 * Clears all analytics data for the specified user from local DB. An
 * update of the stored rows under way is ended first; it would write its
 * page and its records back (another tab's finds its plan gone and
 * ends). False, with nothing deleted, while a sync of the user runs in
 * some tab.
 * @param {Object} userInfo The user's info object.
 */
export async function clearUserData(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<boolean> {
  if (!userInfo.id) return false;
  if (syncState.running) return false;
  const uploaderId = parseInt(userInfo.id);
  const cleared = await withSyncLock('sync', uploaderId, async () => {
    const running = backfillRuns.get(uploaderId);
    if (running?.run) running.run.over = true;
    await deleteUserData(manager.db, uploaderId);
    manager.forgetLocalRows(uploaderId);
  });
  if (!cleared.held) return false;

  // The old backfill-complete flag (no longer read since T-403, which
  // keys the backfill on sync_meta.fieldsVersion) is dropped with the rows.
  localStorage.removeItem(`di_post_metadata_v2_${uploaderId}`);
  return true;
}
