import {zonedDateString} from '../account-time-zone';
import {perfLogger} from '../perf-logger';
import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {
  applySubTagBreakdown,
  fetchSubTagsForParents,
} from '../sub-tag-resolver';
import {
  charPoolSize,
  copyPoolSize,
  selectTopKByCount,
} from '../related-tag-rerank';
import {getTopLevelFlags} from '../top-level-tags';
import type {
  TargetUser,
  DistributionItem,
  DanbooruRelatedTag,
} from '../../types';
import type {CountBatch} from './stats-cache';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The first pies: status, rating, character and copyright.
 */

const log = createLogger('Analytics');

/**
 * Fetches post counts for each status (active, deleted, etc.).
 * @param {!Object} userInfo The user's information object.
 * @param {?string|Date} startDate Optional start date to optimize query range.
 * @return {Promise<!Array<{name: string, count: number, label: string}>>} Status distribution.
 */
export async function getStatusDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  startDate: string | Date | null,
  forceRefresh: boolean,
): Promise<{name: string; count: number; label: string}[]> {
  if (!userInfo.name) return [];

  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'status_dist';

  const cached = await manager.tryGetCachedStats<
    {name: string; count: number; label: string}[]
  >(cacheKey, uploaderId, forceRefresh, getCountCacheTtlMs());
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const statuses = [
    'active',
    'appealed',
    'banned',
    'deleted',
    'flagged',
    'pending',
  ];

  // Local rows (T-406): every status but appealed — an appeal pending on
  // a deleted post is not a post field, so it stays one count (N-07).
  const local = await manager.getLocalDistributions(uploaderId);
  if (local) {
    const counts = manager.countBatch();
    let appealed = 0;
    try {
      appealed = await counts.lookup(`user:${normalizedName} status:appealed`);
    } catch (e: unknown) {
      log.warn('Failed to fetch count for status', {
        status: 'appealed',
        error: e,
      });
    }
    const result = statuses.map(status => ({
      name: status,
      count:
        status === 'appealed'
          ? appealed
          : local.status[status as keyof typeof local.status],
      label: status.charAt(0).toUpperCase() + status.slice(1),
    }));
    return manager.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      result,
      counts.failed,
    );
  }

  const counts = manager.countBatch();
  const tasks = statuses.map(async status => {
    try {
      let tagQuery = `user:${normalizedName} status:${status}`;
      if (startDate) {
        // A bare date is a day of the viewer's account zone: the UTC day
        // can be a later one and leave the first uploads out.
        const dateStr =
          startDate instanceof Date ? zonedDateString(startDate) : startDate;
        tagQuery += ` date:>=${dateStr}`;
      }

      const count = await counts.lookup(tagQuery);
      return {
        name: status,
        count,
        label: status.charAt(0).toUpperCase() + status.slice(1),
      };
    } catch (e: unknown) {
      log.warn('Failed to fetch count for status', {status, error: e});
      return {
        name: status,
        count: 0,
        label: status.charAt(0).toUpperCase() + status.slice(1),
      };
    }
  });

  const result = await Promise.all(tasks);
  return manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    result,
    counts.failed,
  );
}

/**
 * Fetches rating distribution report from Danbooru's /counts/posts.json endpoint.
 * Uses parallel requests for each rating to ensure accuracy (including 'general').
 * @param {!Object} userInfo The user's information object.
 * @param {?string|Date} startDate Optional start date to optimize query range.
 * @return {Promise<!Array<{rating: string, count: number, label: string}>>} Rating distribution array.
 */
export async function getRatingDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  startDate: string | Date | null,
  forceRefresh: boolean,
): Promise<{rating: string; count: number; label: string}[]> {
  if (!userInfo.name) return [];

  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'rating_dist';

  const cached = await manager.tryGetCachedStats<
    {rating: string; count: number; label: string}[]
  >(cacheKey, uploaderId, forceRefresh, getCountCacheTtlMs());
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const ratings = ['g', 's', 'q', 'e'];
  const labelMap: Record<string, string> = {
    g: 'General',
    s: 'Sensitive',
    q: 'Questionable',
    e: 'Explicit',
  };

  // Local rows (T-406): no count at all.
  const local = await manager.getLocalDistributions(uploaderId);
  if (local) {
    const result = ratings.map(rating => ({
      rating,
      count: local.rating[rating] ?? 0,
      label: labelMap[rating],
    }));
    return manager.cacheUnlessPartial(cacheKey, uploaderId, result, false);
  }

  const counts = manager.countBatch();
  const tasks = ratings.map(async rating => {
    try {
      let tagQuery = `user:${normalizedName} rating:${rating}`;
      if (startDate) {
        // A bare date is a day of the viewer's account zone: the UTC day
        // can be a later one and leave the first uploads out.
        const dateStr =
          startDate instanceof Date ? zonedDateString(startDate) : startDate;
        tagQuery += ` date:>=${dateStr}`;
      }

      const count = await counts.lookup(tagQuery);
      return {rating, count, label: labelMap[rating]};
    } catch (e: unknown) {
      log.warn('Failed to fetch count for rating', {rating, error: e});
      return {rating, count: 0, label: labelMap[rating]};
    }
  });

  try {
    const results = await Promise.all(tasks);
    return manager.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      results,
      counts.failed,
    );
  } catch (e: unknown) {
    log.error('Failed to fetch rating distribution', {error: e});
    return manager.failedLoad(cacheKey);
  }
}

/**
 * Fetches character distribution using Danbooru's related tags API.
 * Processes top 10 characters and fetches their specific uploader counts concurrently.
 * @param {!Object} userInfo The user's information object.
 * @param {boolean=} forceRefresh Whether to skip cache and force a new fetch.
 * @param {?function(string)=} reportSubStatus Optional callback for progress updates.
 * @return {Promise<!Array<{name: string, count: number, frequency: number, isOther: boolean}>>} Character distribution.
 */
export async function getCharacterDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
  withThumbs: boolean,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Character Distribution...');
  const uploaderId = parseInt(userInfo.id || '0'); // Need ID for cache key
  const cacheKey = 'character_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const local = await manager.getLocalDistributions(uploaderId);
  if (local) {
    return manager.localTagDistribution(
      'character',
      userInfo,
      local,
      reportSubStatus,
      withThumbs,
    );
  }

  const normalizedName = userInfo.name.replace(/ /g, '_');
  // limit=1000 (server caps at 500): the sub-tag breakdown wires
  // user-having from this response, so the default 100-row cutoff was
  // dropping subs the user actually has but use less often than the
  // top-100 cutoff (e.g. fate/apocrypha at frequency 0.001). 500 rows
  // covers the long tail without measurable cost (~50 KB response).
  const url = `/related_tag.json?commit=Search&search[category]=4&search[order]=Frequency&search[query]=user:${encodeURIComponent(normalizedName)}&limit=1000`;

  try {
    const resp = await manager.rateLimiter.fetch(url).then(r => r.json());

    if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
      return manager.failedLoad(cacheKey);

    const tags: DanbooruRelatedTag[] = resp.related_tags;

    // Dynamic candidate pool by total post count. Large dispersed users
    // (Fate/Hololive-class) need a wider net than the legacy fixed 10
    // because `/related_tag.json` frequency is estimated from at most
    // 5,000 md5-ordered posts — true top-10 character tags can land
    // outside the 11+ window. See [related-tag-rerank.ts].
    const N = await manager.getTotalPostCount(userInfo);
    const {filtered: filteredCap, raw: rawCap} = charPoolSize(N);

    // Frequency-ordered raw candidates (pre-filter), 1.5× margin so
    // variant-heavy fandoms still yield `filteredCap` survivors.
    const rawCandidates: DanbooruRelatedTag[] = tags.slice(0, rawCap);

    // Top-level filter (filterTopLevelCandidates), shared with copy/fav.
    // Variants like `abigail_williams_(first_ascension)_(fate)`
    // collapse into the base tag's sub-tag breakdown instead of
    // competing for a top-10 slot.
    const filteredCandidates = (
      await manager.filterTopLevelCandidates(rawCandidates)
    ).slice(0, filteredCap);

    // Pre-rerank candidate items. `_item` carries the source row so
    // count-fetch can fall back to its global post_count; stripped
    // before the array escapes.
    const preItems: Array<
      DistributionItem & {_item?: DanbooruRelatedTag; tagName: string}
    > = filteredCandidates.map(item => ({
      name: item.tag.name.replace(/_/g, ' '),
      tagName: item.tag.name,
      count: 0,
      frequency: item.frequency,
      thumb: null,
      isOther: false,
      _item: item,
    }));

    // Accurate per-tag count fetch. Counts feed `selectTopKByCount`
    // below — accurate ranks beat the frequency estimate. Concurrency
    // 6 sits under the rate limiter's 8-slot ceiling and absorbs the
    // wider candidate pool.
    await perfLogger.wrap(
      'dbi:db:refresh:mapConcurrent',
      () =>
        manager.mapConcurrent(preItems, 6, async obj => {
          if (reportSubStatus) reportSubStatus(`Fetching Count: ${obj.name}`);
          try {
            const c = await counts.lookup(
              `user:${normalizedName} ${obj.tagName}`,
            );
            obj.count = c || obj._item?.tag.post_count || 0;
          } catch (_e: unknown) {
            log.debug('Failed to fetch user tag count', {error: _e});
          }
        }),
      {distribution: 'character', n: preItems.length, concurrency: 6},
    );

    // Rerank by count desc → frequency desc → tagName asc, then
    // truncate. Sub-tag breakdown runs after this so we only spend
    // /counts/posts.json calls on tags that survive the cut.
    const top10 = selectTopKByCount(preItems, 10);
    for (const obj of top10) delete obj._item;

    await manager.attachSubTagBreakdowns(
      top10,
      tags,
      `user:${normalizedName}`,
      counts,
    );

    // Others = total user uploads − Σ top10.count. Clamped at 0 because
    // a single post can carry multiple characters, so Σtop10.count can
    // exceed N for variant-heavy uploaders (then Others is meaningless
    // and we omit the slice).
    const sumCount = top10.reduce(
      (acc: number, curr: {count: number}) => acc + curr.count,
      0,
    );
    const othersCount = Math.max(0, N - sumCount);

    if (othersCount > 0) {
      top10.push({
        name: 'Others',
        tagName: '',
        count: othersCount,
        frequency: 0,
        thumb: '',
        isOther: true,
      });
    }

    // Reuse unchanged thumbs before this write replaces the cache (L-2).
    await manager.carryOverThumbs(cacheKey, uploaderId, top10);
    const shown = await manager.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      top10,
      counts.failed,
    );

    // Lazy Load Thumbnails
    await manager.attachThumbs(
      cacheKey,
      uploaderId,
      shown,
      userInfo,
      reportSubStatus,
      !counts.failed,
      withThumbs,
    );

    return shown;
  } catch (e: unknown) {
    log.warn('Failed to fetch character distribution', {error: e});
    return manager.failedLoad(cacheKey);
  }
}

/**
 * Fetches Copyright distribution from related_tag.json.
 * Filters out sub-copyrights by checking tag_implications.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array<{name: string, count: number, frequency: number, isOther: boolean}>>}
 */
export async function getCopyrightDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
  withThumbs: boolean,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Copyright Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'copyright_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const local = await manager.getLocalDistributions(uploaderId);
  if (local) {
    return manager.localTagDistribution(
      'copyright',
      userInfo,
      local,
      reportSubStatus,
      withThumbs,
    );
  }

  const normalizedName = userInfo.name.replace(/ /g, '_');
  // limit=1000: see comment in getCharacterDistribution — needed so the
  // sub-tag breakdown's user-having signal isn't truncated at row 100.
  const url = `/related_tag.json?commit=Search&search[category]=3&search[order]=Frequency&search[query]=user:${encodeURIComponent(normalizedName)}&limit=1000`;

  try {
    const resp = await manager.rateLimiter.fetch(url).then(r => r.json());
    if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
      return manager.failedLoad(cacheKey);

    const tags: DanbooruRelatedTag[] = resp.related_tags;

    // Dynamic candidate pool — see getCharacterDistribution for the
    // rationale. Copy/fav caps lower (40) than character (80) because
    // copyright/franchise tags consolidate harder than character tags.
    const N = await manager.getTotalPostCount(userInfo);
    const {filtered: filteredCap, raw: rawCap} = copyPoolSize(N);

    const rawCandidates: DanbooruRelatedTag[] = tags.slice(0, rawCap);

    const filteredCandidates = (
      await manager.filterTopLevelCandidates(rawCandidates)
    ).slice(0, filteredCap);

    // _item is a transient prop holding the source DanbooruRelatedTag so
    // we can fall back to its global post_count if the user-scoped count
    // query fails. It is `delete`d before the array is returned.
    const preItems: Array<
      DistributionItem & {_item?: DanbooruRelatedTag; tagName: string}
    > = filteredCandidates.map(item => ({
      name: item.tag.name.replace(/_/g, ' '),
      tagName: item.tag.name,
      count: 0,
      frequency: item.frequency,
      thumb: null,
      isOther: false,
      _item: item,
    }));

    await perfLogger.wrap(
      'dbi:db:refresh:mapConcurrent',
      () =>
        manager.mapConcurrent(preItems, 6, async obj => {
          if (reportSubStatus) reportSubStatus(`Fetching Count: ${obj.name}`);
          try {
            const c = await counts.lookup(
              `user:${normalizedName} ${obj.tagName}`,
            );
            obj.count = c || obj._item?.tag.post_count || 0;
          } catch (_e: unknown) {
            log.debug('Failed to fetch user tag count', {error: _e});
          }
        }),
      {distribution: 'copyright', n: preItems.length, concurrency: 6},
    );

    const top10 = selectTopKByCount(preItems, 10);
    for (const obj of top10) delete obj._item;

    await manager.attachSubTagBreakdowns(
      top10,
      tags,
      `user:${normalizedName}`,
      counts,
    );

    // Others = total user uploads − Σ top10.count; see getCharacterDistribution.
    const sumCount = top10.reduce(
      (acc: number, curr: {count: number}) => acc + curr.count,
      0,
    );
    const othersCount = Math.max(0, N - sumCount);

    if (othersCount > 0) {
      top10.push({
        name: 'Others',
        tagName: '',
        count: othersCount,
        frequency: 0,
        thumb: '',
        isOther: true,
      });
    }

    // Reuse unchanged thumbs before this write replaces the cache (L-2).
    await manager.carryOverThumbs(cacheKey, uploaderId, top10);
    const shown = await manager.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      top10,
      counts.failed,
    );

    // Lazy Load
    await manager.attachThumbs(
      cacheKey,
      uploaderId,
      shown,
      userInfo,
      reportSubStatus,
      !counts.failed,
      withThumbs,
    );

    return shown;
  } catch (e: unknown) {
    log.warn('Failed to fetch copyright distribution', {error: e});
    return manager.failedLoad(cacheKey);
  }
}

/**
 * Mutates `top10` in place to attach `subTags` breakdown rows where the
 * user has sub-tag variants of a displayed parent. Pure data, no DOM —
 * the UI layer reads `DistributionItem.subTags` to render the legend
 * tooltip (v9.6.0+).
 *
 * Designed to be invoked concurrently with the per-tag count-fetch
 * loop in each distribution method (Copy / Char). Sub-tag
 * candidate fetch is batched and 180d-cached.
 *
 * Per-sub counts are fetched via `/counts/posts.json` with the caller's
 * `countQueryPrefix` (`user:NAME`
 * — the same prefix `getXDistribution` uses for the parent count). The
 * accurate count avoids the rounding drift that the previous
 * `frequency * resp.post_count` estimate produced (sub-tag totals could
 * sit several percent below the parent's own count for no visible
 * reason, because two different data sources were being mixed).
 */
export async function attachSubTagBreakdowns(
  manager: AnalyticsDataManager,
  top10: DistributionItem[],
  allUserTags: DanbooruRelatedTag[],
  countQueryPrefix: string,
  counts: CountBatch,
): Promise<void> {
  // Tags the user has at all (presence-only signal from /related_tag.json).
  // Drives which sub candidates are worth a per-sub count fetch — we never
  // spend a /counts/posts.json call on a sub the user has zero of.
  const userTagNames = new Set<string>();
  for (const item of allUserTags) {
    if (item.frequency > 0) userTagNames.add(item.tag.name);
  }
  await manager.attachSubTagBreakdownsFrom(top10, userTagNames, sub =>
    counts.lookup(`${countQueryPrefix} ${sub}`),
  );
}

/**
 * {@link attachSubTagBreakdowns} given the tags the user has and how to
 * count one: `/counts/posts.json` there, the local rows' counts on the
 * local path (T-406).
 */
export async function attachSubTagBreakdownsFrom(
  manager: AnalyticsDataManager,
  top10: DistributionItem[],
  userTagNames: Set<string>,
  subCount: (sub: string) => Promise<number>,
): Promise<void> {
  const topLevelNames = top10
    .map(t => t.tagName)
    .filter((n): n is string => typeof n === 'string' && n.length > 0);
  if (topLevelNames.length === 0) return;

  const subsByParent = await fetchSubTagsForParents(
    manager.rateLimiter,
    manager.db,
    topLevelNames,
  );

  const subsToFetch = new Set<string>();
  for (const subs of subsByParent.values()) {
    for (const sub of subs) {
      if (userTagNames.has(sub)) subsToFetch.add(sub);
    }
  }
  if (subsToFetch.size === 0) return;

  const userTagCounts = new Map<string, number>();
  await manager.mapConcurrent([...subsToFetch], 5, async sub => {
    try {
      const c = await subCount(sub);
      if (c > 0) userTagCounts.set(sub, c);
    } catch (e: unknown) {
      log.debug('Failed to fetch sub-tag count', {sub, error: e});
    }
  });

  for (const item of top10) {
    if (!item.tagName) continue;
    const parentSubs = subsByParent.get(item.tagName);
    if (!parentSubs || parentSubs.size === 0) continue;
    const breakdown = applySubTagBreakdown(parentSubs, userTagCounts);
    if (breakdown.length > 0) item.subTags = breakdown;
  }
}

/**
 * Keep the candidates that are not the antecedent of an active
 * implication, in their original (frequency) order.
 *
 * One batched, cached lookup (core/top-level-tags) replaces the old
 * per-candidate `/tag_implications.json` fan-out — up to 53 requests for a
 * 46k-post character pie, 119 across the three related-tag pies, on every
 * refresh. A failed lookup keeps its candidates and caches nothing, where
 * the old path's per-tag catch silently kept variants whenever a request
 * was rate-limited.
 */
export async function filterTopLevelCandidates(
  manager: AnalyticsDataManager,
  candidates: DanbooruRelatedTag[],
): Promise<DanbooruRelatedTag[]> {
  const flags = await getTopLevelFlags(
    manager.rateLimiter,
    manager.db,
    candidates.map(c => c.tag.name),
  );
  return candidates.filter(c => flags.get(c.tag.name) !== false);
}
