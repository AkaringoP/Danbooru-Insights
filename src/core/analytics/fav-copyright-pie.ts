import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {copyPoolSize} from '../related-tag-rerank';
import {
  buildFavCopyItems,
  favCopyPoolIncomplete,
  type FavCopyPool,
} from '../fav-copyright';
import type {
  TargetUser,
  DistributionItem,
  DanbooruRelatedTag,
} from '../../types';
import {type CountProgress, countTicker} from './stats-cache';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The Fav_Copy pie: the copyrights of a user's favourites.
 */

const log = createLogger('Analytics');

/** piestats keys of the Fav_Copy pie and the pool it was built from. */
export const FAV_COPY_KEY = 'fav_copyright_dist';

const FAV_COPY_POOL_KEY = 'fav_copyright_pool';

/**
 * The Fav_Copy pie: the copyrights of the user's favourites (v10 rework).
 *
 * One `/related_tag.json` (`ordfav:X`, category 3) proposes the
 * candidates, the top-level check keeps the series, and one `fav:X <tag>`
 * count per candidate plus one `fav:X` total rank them
 * ({@link buildFavCopyItems}). No sub-series breakdown: its one count per
 * sub-series the favourites hold took minutes at the counts lane's 1 req/s.
 *
 * What the run learnt is kept beside the pie (`fav_copyright_pool`). A
 * count Danbooru did not return leaves its slice estimated from the
 * sample, and the pie is cached all the same; an open within the count
 * TTL then counts only the missing ones ({@link countFavCopyPool}) instead
 * of the whole pool. Only a run that got neither the total nor any count
 * is not cached (the previous pie is shown). `onCountProgress` hears the
 * counts sent so far and how many there are, for the tab's wait.
 */
export async function getFavCopyrightDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
  onCountProgress?: CountProgress,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  const uploaderId = parseInt(userInfo.id || '0');
  const normalizedName = userInfo.name.replace(/ /g, '_');

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    FAV_COPY_KEY,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) {
    const pool = await manager.tryGetCachedStats<FavCopyPool>(
      FAV_COPY_POOL_KEY,
      uploaderId,
      false,
      getCountCacheTtlMs(),
    );
    if (!pool || !favCopyPoolIncomplete(pool)) return cached;
    return finishFavCopy(
      manager,
      pool,
      userInfo,
      reportSubStatus,
      onCountProgress,
    );
  }

  // limit=1000: see comment in getCharacterDistribution.
  const url = `/related_tag.json?commit=Search&search[category]=3&search[order]=Frequency&search[query]=ordfav:${encodeURIComponent(normalizedName)}&limit=1000`;

  try {
    const resp = await manager.rateLimiter.fetch(url).then(r => r.json());
    if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
      return manager.failedLoad(FAV_COPY_KEY);

    const tags: DanbooruRelatedTag[] = resp.related_tags;

    // Dynamic candidate pool — same shape as getCopyrightDistribution.
    // N is the fav-owner's *upload* count; the fav-count itself isn't
    // strictly the right scale, but it's the only one we already have
    // cached and it's monotone-correlated with fav breadth in practice.
    const N = await manager.getTotalPostCount(userInfo);
    const {filtered: filteredCap, raw: rawCap} = copyPoolSize(N);

    // Implication data is a property of the tag name alone, so the fav tab
    // shares the same cached lookup as the user-scoped tabs.
    const filteredCandidates = (
      await manager.filterTopLevelCandidates(tags.slice(0, rawCap))
    ).slice(0, filteredCap);

    const pool: FavCopyPool = {
      total: null,
      candidates: filteredCandidates.map(item => ({
        tagName: item.tag.name,
        frequency: item.frequency,
        count: null,
      })),
    };
    return await finishFavCopy(
      manager,
      pool,
      userInfo,
      reportSubStatus,
      onCountProgress,
    );
  } catch (e: unknown) {
    log.warn('Failed to fetch fav copyright distribution', {error: e});
    return manager.failedLoad(FAV_COPY_KEY);
  }
}

/**
 * Counts what `pool` still lacks, builds the pie, caches pie and pool
 * (unless nothing at all came back) and adds the thumbnails.
 */
async function finishFavCopy(
  manager: AnalyticsDataManager,
  pool: FavCopyPool,
  userInfo: TargetUser,
  reportSubStatus: ((msg: string) => void) | null,
  onCountProgress?: CountProgress,
): Promise<DistributionItem[]> {
  const uploaderId = parseInt(userInfo.id || '0');
  await countFavCopyPool(
    manager,
    pool,
    userInfo,
    reportSubStatus,
    onCountProgress,
  );
  const items = buildFavCopyItems(pool);
  const learntNothing =
    pool.total === null && pool.candidates.every(c => c.count === null);

  // Reuse unchanged thumbs before this write replaces the cache (L-2).
  await manager.carryOverThumbs(FAV_COPY_KEY, uploaderId, items);
  if (uploaderId && !learntNothing) {
    await manager.saveStats(FAV_COPY_POOL_KEY, uploaderId, pool);
  }
  const shown = await manager.cacheUnlessPartial(
    FAV_COPY_KEY,
    uploaderId,
    items,
    learntNothing,
  );
  await manager.enrichThumbnails(
    FAV_COPY_KEY,
    uploaderId,
    shown,
    userInfo,
    reportSubStatus,
    !learntNothing,
  );
  return shown;
}

/**
 * One `fav:X <tag>` count per candidate whose count is missing, and the
 * `fav:X` total when it is; a count that does not come back (after the
 * count batch's one retry) stays `null`.
 */
async function countFavCopyPool(
  manager: AnalyticsDataManager,
  pool: FavCopyPool,
  userInfo: TargetUser,
  reportSubStatus: ((msg: string) => void) | null,
  onCountProgress?: CountProgress,
): Promise<void> {
  const prefix = `fav:${(userInfo.name ?? '').replace(/ /g, '_')}`;
  const counts = manager.countBatch();
  const missing = pool.candidates.filter(c => c.count === null);
  const progress = countTicker(
    missing.length + (pool.total === null ? 1 : 0),
    onCountProgress,
  );
  await manager.mapConcurrent(missing, 6, async c => {
    if (reportSubStatus) {
      reportSubStatus(`Fetching Count: ${c.tagName.replace(/_/g, ' ')}`);
    }
    try {
      c.count = await counts.lookup(`${prefix} ${c.tagName}`);
    } catch (e: unknown) {
      log.warn('Count fetch failed for fav copyright tag', {
        tagName: c.tagName,
        error: e,
      });
    }
    progress();
  });
  if (pool.total !== null) return;
  try {
    pool.total = await counts.lookup(prefix);
  } catch (e: unknown) {
    log.debug('Failed to fetch total fav count', {error: e});
  }
  progress();
}
