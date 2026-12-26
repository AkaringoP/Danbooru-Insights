import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {
  applyGeneralTagCloudFilter,
  getGlobalTopGeneralTags,
  getGlobalTotalPosts,
  LIFT_THRESHOLD,
  USER_COUNT_FLOOR,
  type TagCloudFilterEntry,
} from '../global-tag-stats';
import type {TargetUser, TagCloudItem, DanbooruRelatedTag} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The tag cloud's words.
 */

const log = createLogger('Analytics');

/**
 * Fetches tag cloud data for a user from the related tags API.
 * Selects top 30 tags by cosine similarity (relevance to the user),
 * then sorts by frequency for font size mapping.
 * Results are cached in the piestats table with a `tag_cloud_` prefix.
 *
 * Cache is TTL-gated by `getCountCacheTtlMs()` (default 10 min, same
 * knob as count distributions). No longer force-refreshed on the blocking
 * sync path (removed from `refreshCriticalStats`); the General tab warms
 * via the dashboard's SWR revalidate post-paint, and the widget's
 * per-category tab switch re-fetches with `forceRefresh=true`. This keeps
 * the General tab's Lift filter (v9.6.0) current without blocking the open.
 *
 * @param userInfo The target user.
 * @param categoryId Danbooru tag category (0=General, 1=Artist, 3=Copyright, 4=Character).
 * @param forceRefresh Bypass cache and re-fetch.
 * @return Tag cloud items sorted by frequency descending.
 */
export async function getTagCloudData(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  categoryId: number,
  forceRefresh: boolean,
): Promise<TagCloudItem[]> {
  if (!userInfo.name) return [];

  const categoryNames: Record<number, string> = {
    0: 'general',
    1: 'artist',
    3: 'copyright',
    4: 'character',
  };
  const catName = categoryNames[categoryId] || `cat${categoryId}`;
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = `tag_cloud_${catName}`;

  const cached = await manager.tryGetCachedStats<TagCloudItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  // General: select by Cosine similarity (user-characteristic tags)
  // Others: select by Frequency (most common tags)
  const order = categoryId === 0 ? 'Cosine' : 'Frequency';
  // General fetches a wider window (50) because the Lift filter below
  // drops globally-common tags — top 30 by Cosine alone would otherwise
  // leave the cloud sparse after filtering.
  const limit = categoryId === 0 ? 50 : 30;
  const url = `/related_tag.json?commit=Search&search[category]=${categoryId}&search[order]=${order}&search[query]=user:${encodeURIComponent(normalizedName)}&limit=${limit}`;

  try {
    const resp = await manager.rateLimiter.fetch(url).then(r => r.json());
    if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
      return manager.failedLoad(cacheKey);

    const queryPostCount: number = resp.post_count || 0;
    let entries: TagCloudFilterEntry[] = (
      resp.related_tags as DanbooruRelatedTag[]
    ).map(item => ({
      tagName: item.tag.name,
      frequency: item.frequency,
      userCount: Math.round(item.frequency * queryPostCount),
    }));

    if (categoryId === 0) {
      const [globalTotal, topGlobalTags] = await Promise.all([
        getGlobalTotalPosts(manager.rateLimiter),
        getGlobalTopGeneralTags(manager.rateLimiter),
      ]);
      entries = applyGeneralTagCloudFilter(
        entries,
        topGlobalTags,
        globalTotal,
        LIFT_THRESHOLD,
        USER_COUNT_FLOOR,
      );
    }

    // Select top 30 (preserves Cosine/Frequency order from Danbooru),
    // then sort by frequency for font-size mapping in the cloud.
    const items: TagCloudItem[] = entries
      .slice(0, 30)
      .map(entry => ({
        name: entry.tagName.replace(/_/g, ' '),
        tagName: entry.tagName,
        frequency: entry.frequency,
        count: entry.userCount,
      }))
      .sort((a: TagCloudItem, b: TagCloudItem) => b.frequency - a.frequency);

    if (uploaderId) await manager.saveStats(cacheKey, uploaderId, items);
    return items;
  } catch (e: unknown) {
    log.debug('Failed to fetch tag cloud data', {error: e});
    return manager.failedLoad(cacheKey);
  }
}
