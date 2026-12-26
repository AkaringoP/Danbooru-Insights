import type {LocalDistributions} from '../local-distributions';
import {siteSearchTerms, tallySources} from '../source-sites';
import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {copyPoolSize, NOT_AN_ARTIST} from '../related-tag-rerank';
import {buildFavCopyItems, type FavCopyPool} from '../fav-copyright';
import type {
  TargetUser,
  DistributionItem,
  DanbooruRelatedTag,
} from '../../types';
import {type CountProgress, countTicker} from './stats-cache';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The Artist and Source pies.
 */

const log = createLogger('Analytics');

/** The Artist pie's smallest candidate pool (`getArtistDistribution`). */
const ARTIST_MIN_POOL = 15;

/** Sites the Source pie names; the rest join Others. */
const SOURCE_PIE_SITES = 10;

/**
 * Fetches the Artist distribution: the artists of the user's uploads.
 * Counted from the local rows when they hold the artist tags
 * ({@link getLocalSourceCounts}, fields version 4); otherwise the remote
 * path: one `/related_tag.json` (category 1, `user:<name>`) for the
 * candidates, then one `user:<name> <artist>` count each (2 terms, fine for
 * a logged-out viewer), reranked by count. The counts take a second each,
 * so the sample's estimates go to `onEstimate` before the first one; a
 * count that never comes keeps its estimate, marked. At fields version 4
 * the pie is counted while the dashboard opens ({@link prepareLocalPieTabs})
 * and its first thumbnails come through the `artistThumbs` resource. Only
 * below version 4, or when that preparation failed, is it lazy: the pie
 * loads it when its tab is first opened, and the slices' thumbnails follow
 * on their own ({@link followWithThumbnails}). No top-level filter and no
 * sub-tag breakdown: an artist tag implies nothing.
 * @param {Object} userInfo The user's info object.
 * @param {boolean} [forceRefresh=false] Whether to bypass cache.
 * @return {Promise<Array>}
 */
export async function getArtistDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  reportSubStatus: ((msg: string) => void) | null,
  onCountProgress?: CountProgress,
  onEstimate?: (items: DistributionItem[]) => void,
): Promise<DistributionItem[]> {
  if (!userInfo.name) return [];
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'artist_dist';
  const counts = manager.countBatch();

  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const local = await manager.getLocalSourceCounts(uploaderId);
  if (local) {
    const items = await localArtistDistribution(manager, userInfo, local);
    manager.followWithThumbnails(cacheKey, uploaderId, items, userInfo, true);
    return items;
  }

  const normalizedName = userInfo.name.replace(/ /g, '_');
  // limit=1000: see comment in getCharacterDistribution.
  const url = `/related_tag.json?commit=Search&search[category]=1&search[order]=Frequency&search[query]=user:${encodeURIComponent(normalizedName)}&limit=1000`;

  try {
    const resp = await manager.rateLimiter.fetch(url).then(r => r.json());
    if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
      return manager.failedLoad(cacheKey);

    const tags: DanbooruRelatedTag[] = resp.related_tags;
    const N = await manager.getTotalPostCount(userInfo);
    // The copyright tab's pool after its top-level filter, but never under
    // 15: with nothing filtered out, ten candidates would leave the count
    // rerank no room.
    const pool = Math.max(ARTIST_MIN_POOL, copyPoolSize(N).filtered);
    const estimates: FavCopyPool = {
      total: N,
      candidates: tags
        .filter(item => !NOT_AN_ARTIST.has(item.tag.name))
        .slice(0, pool)
        .map(item => ({
          tagName: item.tag.name,
          frequency: item.frequency,
          count: null,
        })),
    };
    // Others = uploads not credited to a top-ten artist (a post with no
    // artist tag included). A post with two of them counts twice in the
    // sum, so it is clamped at 0.
    const pieOf = (p: FavCopyPool) =>
      buildFavCopyItems(p).filter(item => item.count > 0);
    onEstimate?.(pieOf(estimates));

    const candidates = estimates.candidates.map(c => ({...c}));
    const progress = countTicker(candidates.length, onCountProgress);
    await manager.mapConcurrent(candidates, 6, async obj => {
      if (reportSubStatus) reportSubStatus(`Fetching Count: ${obj.tagName}`);
      try {
        obj.count = await counts.lookup(
          `user:${normalizedName} ${obj.tagName}`,
        );
      } catch (e: unknown) {
        log.warn('Count fetch failed for artist tag', {
          tagName: obj.tagName,
          error: e,
        });
      }
      progress();
    });
    const items = pieOf({total: N, candidates});

    // Reuse unchanged thumbs before this write replaces the cache (L-2).
    await manager.carryOverThumbs(cacheKey, uploaderId, items);
    const shown = await manager.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      items,
      counts.failed,
    );

    manager.followWithThumbnails(
      cacheKey,
      uploaderId,
      shown,
      userInfo,
      !counts.failed,
    );

    return shown;
  } catch (e: unknown) {
    log.warn('Failed to fetch artist distribution', {error: e});
    return manager.failedLoad(cacheKey);
  }
}

/**
 * The Artist pie from the local rows (fields version 4): artists ranked
 * by their exact count, the remote path's left-out names skipped
 * (`NOT_AN_ARTIST`), the top ten, Others = the uploads − their sum
 * (clamped at 0: a co-credited post counts in two slices). Cached with the
 * thumbnails known so far; the caller sees to the missing ones.
 */
async function localArtistDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  local: LocalDistributions,
): Promise<DistributionItem[]> {
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'artist_dist';
  const items: DistributionItem[] = [...local.artists]
    .filter(([tag]) => !NOT_AN_ARTIST.has(tag))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([tag, count]) => ({
      name: tag.replace(/_/g, ' '),
      tagName: tag,
      count,
      frequency: count / local.rows,
      thumb: null,
      isOther: false,
    }));
  const sum = items.reduce((acc, item) => acc + item.count, 0);
  const others = Math.max(0, local.rows - sum);
  if (others > 0) {
    items.push({
      name: 'Others',
      tagName: '',
      count: others,
      frequency: 0,
      thumb: '',
      isOther: true,
    });
  }
  await manager.carryOverThumbs(cacheKey, uploaderId, items);
  return manager.cacheUnlessPartial(cacheKey, uploaderId, items, false);
}

/**
 * The Artist and Source pies counted and cached while a dashboard opens,
 * from the one scan of the rows it makes anyway, so their tabs show at
 * once like Copyright and Character. Sends nothing: the Artist pie's
 * missing thumbnails are the caller's to ask for
 * ({@link enrichDeferredThumbnails}). `artistIsNew`: no Artist pie was
 * stored before, so none of its thumbnails is known.
 * Null, and nothing cached, while the rows lack the sources and artists
 * ({@link getLocalSourceCounts}); the tabs then load when opened.
 */
export async function prepareLocalPieTabs(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<{
  artist: DistributionItem[];
  source: DistributionItem[];
  artistIsNew: boolean;
} | null> {
  const uploaderId = parseInt(userInfo.id || '0');
  try {
    const local = await manager.getLocalSourceCounts(uploaderId);
    if (!local) return null;
    const artistIsNew =
      (await manager.getStats('artist_dist', uploaderId)) === null;
    const artist = await localArtistDistribution(manager, userInfo, local);
    manager.deferredThumbs.set('artist_dist', {items: artist, persist: true});
    return {
      artist,
      source: await localSourceDistribution(manager, uploaderId, local),
      artistIsNew,
    };
  } catch (e: unknown) {
    // The tabs still load when opened: no reason to fail the dashboard.
    log.warn('Artist and Source pies not prepared', {error: e});
    return null;
  }
}

/**
 * The Source pie: the user's uploads by the site of their source
 * (`core/source-sites`), from the local rows only — the ten sites with
 * the most posts, then Others (an unknown site, a shared CDN, a source
 * that is not a URL, and the sites past the ten) and No source. Empty,
 * and not cached, while the rows do not hold the sources
 * ({@link getLocalSourceCounts}): the pie then says it waits for them.
 * A slice searches `user:<name>` and its site's domains OR'ed, as many as
 * the viewer's tag limit takes (`siteSearchTerms`; one domain, the one
 * most of its posts are on, for a logged-out viewer); No source searches
 * `source:none`. No thumbnails.
 */
export async function getSourceDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
  _reportSubStatus: ((msg: string) => void) | null,
): Promise<DistributionItem[]> {
  const uploaderId = parseInt(userInfo.id || '0');
  if (!uploaderId) return [];
  const cacheKey = 'source_dist';
  const cached = await manager.tryGetCachedStats<DistributionItem[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;
  const local = await manager.getLocalSourceCounts(uploaderId);
  return local ? localSourceDistribution(manager, uploaderId, local) : [];
}

/** The Source pie from the local rows, cached. */
async function localSourceDistribution(
  manager: AnalyticsDataManager,
  uploaderId: number,
  local: LocalDistributions,
): Promise<DistributionItem[]> {
  const tally = tallySources(local.sourceHosts);
  const shown = tally.sites.slice(0, SOURCE_PIE_SITES);
  const rest = tally.sites
    .slice(SOURCE_PIE_SITES)
    .reduce((acc, site) => acc + site.count, tally.other);
  const items: DistributionItem[] = shown.map(site => ({
    name: site.site,
    tagName: '',
    originalTag: siteSearchTerms(site),
    count: site.count,
    frequency: site.count / tally.total,
    thumb: '',
    isOther: false,
  }));
  if (rest > 0) {
    items.push({
      name: 'Others',
      tagName: '',
      count: rest,
      frequency: rest / tally.total,
      thumb: '',
      isOther: true,
    });
  }
  if (tally.none > 0) {
    items.push({
      name: 'No source',
      tagName: '',
      originalTag: 'source:none',
      count: tally.none,
      frequency: tally.none / tally.total,
      thumb: '',
      isOther: false,
    });
  }
  return manager.cacheUnlessPartial('source_dist', uploaderId, items, false);
}
