/**
 * The Quick Sync, for a user with few posts: one page after another.
 */
import {SYNC_POST_FIELDS, toPostRecord} from '../post-record';
import {patchSyncMeta, responseServerTime} from '../sync-meta';
import {perfLogger} from '../perf-logger';
import {createLogger} from '../logger';
import {
  bulkPutSafe,
  evictOldestNonCurrentUser,
  requestPersistence,
} from '../quota-manager';
import {withSyncLock} from '../sync-lock';
import {syncState} from './sync-state';
import type {TargetUser, DanbooruPost} from '../../types';
import {syncedSince} from './sync-repair';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/**
 * Quickly syncs all posts for small users (total ≤ 1200) using sequential
 * cursor-based pagination. Simpler and faster than the full worker-pool approach.
 * @param {TargetUser} userInfo The user's info object.
 * @param {Function=} onProgress Optional progress callback (current, total, message).
 * @return {Promise<void>}
 */
export async function quickSyncAllPosts(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  onProgress?: (current: number, total: number, msg?: string) => void,
): Promise<void> {
  if (!userInfo.id || !userInfo.name) return;

  if (syncState.running) {
    log.warn('Sync already in progress');
    return;
  }
  syncState.running = true;
  syncState.progress = {current: 0, total: 0, message: ''};
  syncState.onProgress = onProgress || null;
  const uploaderId = parseInt(userInfo.id);
  const askedAt = Date.now();
  try {
    // Another tab's sync of this user is waited for (seconds: these are
    // small accounts) and stands for this one: clearing the rows it is
    // writing left both short.
    await withSyncLock(
      'sync',
      uploaderId,
      async () => {
        if (syncedSince(uploaderId, askedAt)) {
          manager.forgetLocalRows(uploaderId);
          return;
        }
        await runQuickSync(manager, userInfo, uploaderId, onProgress);
      },
      {wait: true},
    );
  } finally {
    syncState.running = false;
    syncState.onProgress = null;
  }
}

/** {@link quickSyncAllPosts} once it holds the user's lock. */
async function runQuickSync(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  uploaderId: number,
  onProgress?: (current: number, total: number, msg?: string) => void,
): Promise<void> {
  const reportProgress = (c: number, t: number, msg: string = '') => {
    syncState.progress = {current: c, total: t, message: msg};
    if (syncState.onProgress) {
      syncState.onProgress(c, t, msg);
    }
    if (onProgress) onProgress(c, t, msg);
  };

  const perfStats = {totalPosts: 0, pages: 0, writtenPosts: 0};
  perfLogger.start('dbi:db:sync:quick:total');

  try {
    const normalizedName = userInfo.name.replace(/ /g, '_');

    // 1. Get total count
    const total = await perfLogger.wrap('dbi:db:sync:quick:countQuery', () =>
      manager.getTotalPostCount(userInfo),
    );
    perfStats.totalPosts = total;
    reportProgress(0, total, 'Fetching posts...');

    // Mid-sync until it completes (T-404): a failed run's rows survive
    // the stale-data cleanup. Cleared by recordFullSyncMeta.
    await patchSyncMeta(manager.db, uploaderId, {syncStartedAt: Date.now()});

    // From the user's first post rather than id 0 (T-508).
    const anchor = await manager.findFirstPostAnchor(userInfo);

    // 2. Clear existing posts for a clean re-fetch
    await manager.db.posts.where('uploader_id').equals(uploaderId).delete();
    manager.forgetLocalRows(uploaderId);

    // 3. Sequential cursor-based fetch (ascending by ID, 200 per batch)
    const limit = 200;
    let page = `a${anchor}`;
    let hasMore = true;
    let no = 0;
    let firstResponseAt: number | null = null;

    while (hasMore) {
      perfLogger.start('dbi:db:sync:quick:page');
      const pageIndex = perfStats.pages;

      const params = new URLSearchParams({
        tags: `user:${normalizedName}`,
        limit: String(limit),
        page,
        only: SYNC_POST_FIELDS,
      });
      const url = `/posts.json?${params.toString()}`;

      reportProgress(no, total, `Fetching posts (${no}/${total})...`);

      const resp = await manager.rateLimiter.fetch(url);
      // The rows were cleared above: an error answer (a 500's JSON body
      // parses fine) must fail the run, not read as the last page and
      // leave a cut-off set stamped as complete.
      if (!resp.ok) throw new Error(`Quick sync page: HTTP ${resp.status}`);
      firstResponseAt ??= responseServerTime(resp, Date.now());
      const batch: DanbooruPost[] = await resp.json();
      if (!Array.isArray(batch)) {
        throw new Error('Quick sync page is not a list');
      }

      if (batch.length === 0) {
        perfLogger.end('dbi:db:sync:quick:page', {
          page: pageIndex,
          cursor: page,
          fetched: 0,
          empty: true,
        });
        hasMore = false;
        break;
      }

      // Ensure ascending order (oldest first)
      if (batch.length > 1 && batch[0].id > batch[batch.length - 1].id) {
        batch.reverse();
      }

      // Store batch with sequential no values
      const bulkData = batch.map((p: DanbooruPost) => toPostRecord(p, ++no));

      perfLogger.start('dbi:db:sync:quick:bulkPut');
      await bulkPutSafe(manager.db.posts, bulkData, () =>
        evictOldestNonCurrentUser(manager.db, uploaderId),
      );
      perfLogger.end('dbi:db:sync:quick:bulkPut', {count: bulkData.length});

      reportProgress(no, total);

      perfStats.pages++;
      perfStats.writtenPosts += bulkData.length;
      perfLogger.end('dbi:db:sync:quick:page', {
        page: pageIndex,
        cursor: page,
        fetched: batch.length,
      });

      if (batch.length < limit) {
        hasMore = false;
      } else {
        page = `a${batch[batch.length - 1].id}`;
      }
    }

    // 4. Save last sync timestamp
    const lastSyncKey = `danbooru_grass_last_sync_${userInfo.id}`;
    localStorage.setItem(lastSyncKey, new Date().toISOString());

    // 4b. Every row was rewritten from the first post on, with the current
    // fields version (`POST_FIELDS_VERSION`, T-402): no backfill needed.
    await manager.recordFullSyncMeta(uploaderId, firstResponseAt ?? Date.now());
    await manager.noteProfileCount(userInfo, uploaderId);

    // 5. Other users' stale data: the app cleans it after the dashboard
    // is painted (T-503).

    // 6. Signal UI: Processing Stats
    reportProgress(no, no, 'PREPARING');

    // 7. Refresh critical stats (full sync). Heavy tag distributions
    // freshen post-paint via the dashboard's SWR revalidate.
    manager.forgetLocalRows(uploaderId);
    await manager.refreshCriticalStats(userInfo, true);

    // Engagement signal — see syncAllPosts for rationale.
    void requestPersistence();
  } finally {
    perfLogger.end('dbi:db:sync:quick:total', perfStats);
  }
}
