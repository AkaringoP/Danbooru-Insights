/**
 * The secondary pies: commentary, translation, gender, breasts, hair length and
 * hair colour, counted from the rows when they hold the tag flags, else
 * remotely.
 */
import {fitsViewerTagLimit} from '../search-terms';
import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import type {TargetUser, DistributionItem} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/**
 * Input counts for Untagged translation inclusion-exclusion formula.
 * See PLAN.md §9 for derivation and TC-A~E in test/translation-distribution.test.ts.
 */
export interface UntaggedTranslationCounts {
  /** |user:X *_text| — all posts with any _text tag */
  t: number;
  /** |user:X english_text| = |T ∩ E| (english_text ⊆ T) */
  a: number;
  /** |user:X *_text translation_request| = |T ∩ R| */
  b: number;
  /** |user:X *_text translated| = |T ∩ TR| */
  c: number;
  /** |user:X english_text translation_request| = |T ∩ E ∩ R| */
  ab: number;
  /** |user:X english_text translated| = |T ∩ E ∩ TR| */
  ac: number;
}

/**
 * Computes Untagged translation count via inclusion-exclusion:
 *   Untagged = max(0, t − a − b − c + ab + ac)
 *
 * Assumption (Assumption-1): |R ∩ TR| ≈ 0 (translation_request and translated
 * are mutually exclusive states). Necessary because |T ∩ R ∩ TR| requires a
 * 3-tag query which exceeds the Member(Blue) 2-tag limit.
 *
 * See PLAN.md §9 for full derivation.
 */
export function computeUntaggedTranslation(
  counts: UntaggedTranslationCounts,
): number {
  const {t, a, b, c, ab, ac} = counts;
  return Math.max(0, t - a - b - c + ab + ac);
}

/**
 * A pie slice whose search is over the viewer's tag limit (T-408): not
 * asked, shown locked, and — like any unknown count — given no share.
 */
function markLocked(slice: DistributionItem): void {
  slice.unknown = true;
  slice.locked = true;
}

/**
 * The three counts behind the commentary pie's "Untagged" (T-408, decision
 * G-5): posts with commentary, and those of them tagged `commentary` or
 * `commentary_request`. Untagged ≈ total − both, assuming the two tags
 * rarely meet on a post (Translation's Untagged assumes the same). Up to 3
 * search terms: a Member can run them all, an anonymous viewer the first
 * only. The old single query (`has:commentary -commentary
 * -commentary_request`) was 4 terms, over every limit below Gold.
 */
function buildUntaggedCommentaryQueries(prefix: string): {
  total: string;
  commentary: string;
  request: string;
} {
  return {
    total: `${prefix} has:commentary`,
    commentary: `${prefix} has:commentary commentary`,
    request: `${prefix} has:commentary commentary_request`,
  };
}

/** Untagged commentary from {@link buildUntaggedCommentaryQueries}'s counts. */
function computeUntaggedCommentary(counts: {
  total: number;
  commentary: number;
  request: number;
}): number {
  return Math.max(0, counts.total - counts.commentary - counts.request);
}

/**
 * Builds the 6 subqueries for Untagged inclusion-exclusion calculation plus the
 * BC intersection query used for Assumption-1 runtime monitoring. With the
 * `user:X` prefix they cost up to 3 search terms (`user:` and the `*_text`
 * wildcard count): fine for a Member (3), a 422 for an anonymous viewer (2).
 *
 * `prefix` is prepended to every subquery — `user:X` for user-side translation
 * distribution, a single tag name (e.g. `sword`) for tag-side. Pass it
 * already-normalized (spaces → underscores, no trailing whitespace).
 */
export function buildUntaggedTranslationQueries(prefix: string): {
  t: string;
  a: string;
  b: string;
  c: string;
  ab: string;
  ac: string;
  bc: string;
} {
  return {
    t: `${prefix} *_text`,
    a: `${prefix} english_text`,
    b: `${prefix} *_text translation_request`,
    c: `${prefix} *_text translated`,
    ab: `${prefix} english_text translation_request`,
    ac: `${prefix} english_text translated`,
    bc: `${prefix} translation_request translated`,
  };
}

/**
 * Fetches breast size distribution by checking specific tags.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array>}
 */
export async function getCommentaryDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Commentary Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'commentary_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const categories: Array<{
    name: string;
    tagName: string;
    query?: string;
    untagged?: boolean;
    color: string;
  }> = [
    {
      name: 'Commentary',
      tagName: 'commentary',
      query: `user:${normalizedName} commentary`,
      color: '#007bff',
    },
    {
      name: 'Requested',
      tagName: 'commentary_request',
      query: `user:${normalizedName} commentary_request`,
      color: '#ffc107',
    },
    {
      // Three counts (T-408): see buildUntaggedCommentaryQueries.
      name: 'Untagged',
      tagName: 'untagged_commentary',
      untagged: true,
      color: '#6c757d',
    },
  ];

  const results: DistributionItem[] = categories.map(cat => ({
    name: cat.name,
    tagName: cat.tagName,
    count: 0,
    frequency: 0,
    thumb: null,
    isOther: false,
    color: cat.color,
  }));
  // The two tag slices from the rows (T-703). Untagged is `has:commentary`
  // — whether the post has an artist commentary, not a tag — so it is
  // always counted.
  const local = await manager.getLocalTagCounts(uploaderId);

  await manager.mapConcurrent(
    categories.map((cat, i) => ({...cat, idx: i})),
    3,
    async item => {
      const slice = results[item.idx];
      if (local && !item.untagged) {
        slice.count = local.tagFlags.get(item.tagName) ?? 0;
        return;
      }
      if (reportSubStatus) reportSubStatus(`Fetching Commentary: ${item.name}`);
      try {
        if (item.untagged) {
          const q = buildUntaggedCommentaryQueries(`user:${normalizedName}`);
          if (!Object.values(q).every(fitsViewerTagLimit)) {
            markLocked(slice);
            return;
          }
          const [total, commentary, request] = await Promise.all([
            counts.lookup(q.total),
            counts.lookup(q.commentary),
            counts.lookup(q.request),
          ]);
          slice.count = computeUntaggedCommentary({
            total,
            commentary,
            request,
          });
        } else if (item.query) {
          if (!fitsViewerTagLimit(item.query)) {
            markLocked(slice);
            return;
          }
          slice.count = await counts.lookup(item.query);
        }
      } catch (e: unknown) {
        slice.unknown = true;
        log.debug('Failed to fetch commentary count', {error: e});
      }
    },
  );

  const filtered = results.filter(r => r.count > 0 || r.unknown);
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    filtered,
    counts.failed,
  );
  return shown;
}

/**
 * Fetches translation distribution.
 */
export async function getTranslationDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Translation Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'translation_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const categories: Array<{
    name: string;
    tagName: string;
    query?: string;
    useInclusionExclusion?: boolean;
    color: string;
  }> = [
    {
      name: 'Translated',
      tagName: 'translated',
      query: `user:${normalizedName} translated`,
      color: '#28a745',
    },
    {
      name: 'Requested',
      tagName: 'translation_request',
      query: `user:${normalizedName} translation_request`,
      color: '#ffc107',
    },
    {
      name: 'Untagged',
      tagName: 'untagged_translation',
      useInclusionExclusion: true,
      color: '#6c757d',
    },
  ];

  const results: DistributionItem[] = categories.map(cat => ({
    name: cat.name,
    tagName: cat.tagName,
    count: 0,
    frequency: 0,
    thumb: null,
    isOther: false,
    color: cat.color,
  }));

  // From the rows (T-703): Untagged exactly, where the counts estimate it.
  const fromRows = await manager.fillFromLocalTags(
    uploaderId,
    results,
    (slice, local) =>
      slice.tagName === 'untagged_translation'
        ? local.untranslated
        : (local.tagFlags.get(slice.tagName ?? '') ?? 0),
  );

  await manager.mapConcurrent(
    fromRows ? [] : categories.map((cat, i) => ({...cat, idx: i})),
    3,
    async item => {
      if (reportSubStatus)
        reportSubStatus(`Fetching Translation: ${item.name}`);
      try {
        if (item.useInclusionExclusion) {
          // Untagged via inclusion-exclusion: max(0, t − a − b − c + ab + ac).
          // See PLAN.md §9 for derivation. b, c, ab and ac are 3 terms
          // (the `*_text` wildcard counts), so an anonymous viewer gets a
          // 422 on them; any lost term throws and leaves Untagged unknown
          // rather than computed from a 0 that is not one.
          const q = buildUntaggedTranslationQueries(`user:${normalizedName}`);
          // Over the viewer's limit, none of the six is sent (T-408).
          if (![q.t, q.a, q.b, q.c, q.ab, q.ac].every(fitsViewerTagLimit)) {
            markLocked(results[item.idx]);
            return;
          }
          const [t, a, b, c, ab, ac] = await Promise.all([
            counts.lookup(q.t),
            counts.lookup(q.a),
            counts.lookup(q.b),
            counts.lookup(q.c),
            counts.lookup(q.ab),
            counts.lookup(q.ac),
          ]);
          results[item.idx].count = computeUntaggedTranslation({
            t,
            a,
            b,
            c,
            ab,
            ac,
          });

          // Assumption-1 runtime validation (monitoring only, does not affect result).
          // If |R ∩ TR| / t > 0.5%, the mutual exclusivity assumption is violated.
          if (!fitsViewerTagLimit(q.bc)) return;
          manager
            .fetchRemoteCount(q.bc)
            .then(bc => {
              const ratio = bc / Math.max(1, t);
              if (ratio > 0.005) {
                log.warn(
                  'Assumption-1 violation: R∩TR / T exceeds 0.5% threshold',
                  {
                    user: normalizedName,
                    ratio: `${(ratio * 100).toFixed(2)}%`,
                    bc,
                    t,
                  },
                );
              }
            })
            .catch(() => {
              /* monitoring only */
            });
        } else if (item.query) {
          if (!fitsViewerTagLimit(item.query)) {
            markLocked(results[item.idx]);
            return;
          }
          results[item.idx].count = await counts.lookup(item.query);
        }
      } catch (e: unknown) {
        results[item.idx].unknown = true;
        log.debug('Failed to fetch translation count', {error: e});
      }
    },
  );

  const filtered = results.filter(r => r.count > 0 || r.unknown);
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    filtered,
    counts.failed,
  );
  return shown;
}

/**
 * Fetches gender distribution.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array>}
 */
export async function getGenderDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Gender Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'gender_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');

  // `originalTag` preserves the semantic OR query for click navigation
  // (matches the conceptual count query). On Gold+ accounts this navigates to
  // the full union of girl/boy/other variants. On Member(Blue) accounts the
  // 6-tag query exceeds the 2-tag limit and Danbooru returns an error page —
  // consistent with Translation Untagged click behavior.
  // A group's count is the sum of its tags' counts, on both paths.
  const girls = ['1girl', '2girls', '3girls', '4girls', '5girls', '6+girls'];
  const boys = ['1boy', '2boys', '3boys', '4boys', '5boys', '6+boys'];
  const others = [
    '1other',
    '2others',
    '3others',
    '4others',
    '5others',
    '6+others',
  ];
  const userQuery = (tag: string) => `user:${normalizedName} ${tag}`;
  const genderCategories: Array<{
    name: string;
    tagName: string;
    tags: string[];
    originalTag?: string;
    subQueries?: string[];
    query?: string;
    color: string;
  }> = [
    {
      name: 'Girl',
      tagName: 'girl',
      tags: girls,
      originalTag: '~1girl ~2girls ~3girls ~4girls ~5girls ~6+girls',
      subQueries: girls.map(userQuery),
      color: '#e91e63',
    },
    {
      name: 'Boy',
      tagName: 'boy',
      tags: boys,
      originalTag: '~1boy ~2boys ~3boys ~4boys ~5boys ~6+boys',
      subQueries: boys.map(userQuery),
      color: '#2196f3',
    },
    {
      name: 'Other',
      tagName: 'other',
      tags: others,
      originalTag: '~1other ~2others ~3others ~4others ~5others ~6+others',
      subQueries: others.map(userQuery),
      color: '#9c27b0',
    },
    {
      name: 'No Humans',
      tagName: 'no_humans',
      tags: ['no_humans'],
      query: userQuery('no_humans'),
      color: '#607d8b',
    },
  ];

  const results: DistributionItem[] = genderCategories.map(cat => ({
    name: cat.name,
    tagName: cat.tagName,
    originalTag: cat.originalTag,
    count: 0,
    frequency: 0,
    thumb: null,
    isOther: false,
    color: cat.color,
  }));

  // From the rows (T-703).
  const fromRows = await manager.fillFromLocalTags(
    uploaderId,
    results,
    (slice, local) =>
      (
        genderCategories.find(cat => cat.tagName === slice.tagName)?.tags ?? []
      ).reduce((sum, tag) => sum + (local.tagFlags.get(tag) ?? 0), 0),
  );

  await manager.mapConcurrent(
    fromRows ? [] : genderCategories.map((cat, i) => ({...cat, idx: i})),
    3,
    async item => {
      if (reportSubStatus) reportSubStatus(`Fetching Gender: ${item.name}`);
      try {
        if (item.subQueries) {
          const subCounts = await Promise.all(
            item.subQueries.map((q: string) => counts.lookup(q).catch(() => 0)),
          );
          results[item.idx].count = subCounts.reduce((sum, n) => sum + n, 0);
        } else if (item.query) {
          results[item.idx].count = await counts.lookup(item.query);
        }
      } catch (e: unknown) {
        log.debug('Failed to fetch gender count', {error: e});
      }
    },
  );

  const filtered = results.filter(r => r.count > 0);
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    filtered,
    counts.failed,
  );
  return shown;
}

/**
 * Fetches breasts size distribution.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array>}
 */
export async function getBreastsDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Breasts Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'breasts_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const breastTags = [
    'flat_chest',
    'small_breasts',
    'medium_breasts',
    'large_breasts',
    'huge_breasts',
    'gigantic_breasts',
  ];

  // Use mapConcurrent from base class to fetch efficiently
  // But Lazy Load the thumbs
  const results = breastTags.map(tag => ({
    name: tag
      .split('_')
      .map(s => s.charAt(0).toUpperCase() + s.slice(1))
      .join(' '),
    tagName: tag,
    count: 0,
    frequency: 0,
    thumb: null,
    isOther: false,
  }));

  // Calculate Counts — from the rows when they can (T-703).
  const fromRows = await manager.fillFromLocalTags(
    uploaderId,
    results,
    (slice, local) => local.tagFlags.get(slice.tagName) ?? 0,
  );
  await manager.mapConcurrent(fromRows ? [] : results, 3, async obj => {
    const tag = obj.tagName;
    if (reportSubStatus) reportSubStatus(`Fetching Breasts: ${obj.name}`);
    try {
      obj.count = await counts.lookup(`user:${normalizedName} ${tag}`);
    } catch (e: unknown) {
      log.debug('Failed to fetch breasts count', {error: e});
    }
  });

  // Filter out zero counts
  const filtered = results
    .filter(r => r.count > 0)
    .sort((a, b) => b.count - a.count);

  // Reuse unchanged thumbs before this write replaces the cache (L-2).
  await manager.carryOverThumbs(cacheKey, uploaderId, filtered);
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    filtered,
    counts.failed,
  );

  await manager.enrichThumbnails(
    cacheKey,
    uploaderId,
    shown,
    userInfo,
    reportSubStatus,
    !counts.failed,
  );

  return shown;
}

/**
 * Fetches hair length distribution.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array>}
 */
export async function getHairLengthDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Hair Length Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'hair_length_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const hairLengthTags = [
    '~bald ~bald_female',
    'very_short_hair',
    'short_hair',
    'medium_hair',
    'long_hair',
    'very_long_hair',
    'absurdly_long_hair',
  ];

  const results = hairLengthTags.map((tag): DistributionItem => {
    let label = tag;
    if (tag.includes('~bald')) label = 'Bald';
    else
      label = tag
        .split('_')
        .map(s => s.charAt(0).toUpperCase() + s.slice(1))
        .join(' ');

    return {
      name: label,
      count: 0,
      frequency: 0,
      originalTag: tag,
      thumb: null,
      isOther: false,
    };
  });

  // From the rows when they can (T-703): "Bald" is `bald` or `bald_female`,
  // with nothing to lock for a logged-out viewer.
  const fromRows = await manager.fillFromLocalTags(
    uploaderId,
    results,
    (slice, local) =>
      slice.originalTag?.includes('~bald')
        ? local.bald
        : (local.tagFlags.get(slice.originalTag ?? '') ?? 0),
  );
  await manager.mapConcurrent(fromRows ? [] : results, 3, async obj => {
    if (reportSubStatus) reportSubStatus(`Fetching Hair Length: ${obj.name}`);
    const query = `user:${normalizedName} ${obj.originalTag}`;
    // "Bald" is 3 terms: not sent for an anonymous viewer (T-408).
    if (!fitsViewerTagLimit(query)) {
      markLocked(obj);
      return;
    }
    try {
      obj.count = await counts.lookup(query);
    } catch (e: unknown) {
      obj.unknown = true;
      log.debug('Failed to fetch count', {error: e});
    }
  });

  const filtered = results
    .filter(r => r.count > 0 || r.unknown)
    .sort((a, b) => b.count - a.count);
  // Reuse unchanged thumbs before this write replaces the cache (L-2).
  await manager.carryOverThumbs(cacheKey, uploaderId, filtered);
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    filtered,
    counts.failed,
  );

  await manager.enrichThumbnails(
    cacheKey,
    uploaderId,
    shown,
    userInfo,
    reportSubStatus,
    !counts.failed,
  );

  return shown;
}

/**
 * Fetches hair color distribution.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array>}
 */
export async function getHairColorDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  if (reportSubStatus) reportSubStatus('Fetching Hair Color Distribution...');
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'hair_color_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const hairColorMap = [
    {tag: 'black_hair', color: '#000000'},
    {tag: 'brown_hair', color: '#A52A2A'},
    {tag: 'blonde_hair', color: '#FFD700'},
    {tag: 'red_hair', color: '#FF0000'},
    {tag: 'orange_hair', color: '#FFA500'},
    {tag: 'pink_hair', color: '#FFC0CB'},
    {tag: 'purple_hair', color: '#800080'},
    {tag: 'green_hair', color: '#008000'},
    {tag: 'blue_hair', color: '#0000FF'},
    {tag: 'aqua_hair', color: '#00FFFF'},
    {tag: 'grey_hair', color: '#808080'},
    {tag: 'white_hair', color: '#FFFFFF'},
  ];

  const results = hairColorMap.map(item => ({
    name:
      item.tag.split('_')[0].charAt(0).toUpperCase() +
      item.tag.split('_')[0].slice(1) +
      ' Hair',
    count: 0,
    frequency: 0,
    color: item.color,
    originalTag: item.tag,
    thumb: null,
    isOther: false,
  }));

  // From the rows when they can (T-703).
  const fromRows = await manager.fillFromLocalTags(
    uploaderId,
    results,
    (slice, local) => local.tagFlags.get(slice.originalTag) ?? 0,
  );
  await manager.mapConcurrent(fromRows ? [] : results, 3, async obj => {
    if (reportSubStatus) reportSubStatus(`Fetching Hair Color: ${obj.name}`);
    try {
      obj.count = await counts.lookup(
        `user:${normalizedName} ${obj.originalTag}`,
      );
    } catch (e: unknown) {
      log.debug('Failed to fetch count', {error: e});
    }
  });

  const filtered = results
    .filter(r => r.count > 0)
    .sort((a, b) => b.count - a.count);
  // Reuse unchanged thumbs before this write replaces the cache (L-2).
  await manager.carryOverThumbs(cacheKey, uploaderId, filtered);
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    filtered,
    counts.failed,
  );

  await manager.enrichThumbnails(
    cacheKey,
    uploaderId,
    shown,
    userInfo,
    reportSubStatus,
    !counts.failed,
  );

  return shown;
}
