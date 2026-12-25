import {AnalyticsDataManager} from '../core/analytics-data-manager';
import {perfLogger} from '../core/perf-logger';
import {getCountCacheTtlMs, getNsfwEnabled} from '../core/settings';
import type {Database} from '../core/database';
import type {RateLimitedFetch} from '../core/rate-limiter';
import type {TasteTimeline} from '../core/taste-timeline';
import {domainsOfSiteSearch} from '../core/source-sites';
import {favCopyPoolIncomplete, type FavCopyPool} from '../core/fav-copyright';
import {
  WINDOW_SIZE,
  newestPoints,
  scatterPointToWindowPoint,
} from '../core/profile-summary';
import {numericExtent} from '../utils';
import type {
  DistributionItem,
  ProfileSummaryInput,
  ScatterDataPoint,
  SourceTally,
  TagCloudItem,
  TagShare,
  TargetUser,
  WindowPoint,
} from '../types';
import {
  createResourceStore,
  type ResourceDefs,
  type ResourceStore,
} from './dashboard-resources';
import type {ReportProgress} from './progress-tracker';

/** Pre-fetched values from renderDashboard's pre-check phase. When provided,
 *  the `syncStats` / `total` resources reuse them instead of asking again. */
export interface PrefetchedDashboardData {
  syncStats: {count: number; lastSync: string | null};
  totalCount: number;
}

/**
 * Stale-while-revalidate pair: the cached value for immediate render, plus
 * an optional starter that the caller runs after the dashboard is visible.
 * When the cache was a miss, `data` is already fresh and `startRevalidate`
 * is undefined.
 *
 * The revalidate *must not* fire during the dashboard's load — it would land
 * in the load's microtask queue and compete with the rate limiter
 * against the (cheap, cached) distribution fetches, inflating render.total.
 * Deferring to post-render keeps the blocking path lean.
 */
export interface SwrResult<T> {
  data: T;
  /** Kicks off the background fetch. Returns the original Promise for error
   *  handling; resolves with fresh data iff it differs from `data`. */
  startRevalidate?: () => Promise<T | null>;
}

/**
 * Reads cached data from piestats, prepares (but does not start) a
 * background fetch if found, and blocks only on cache miss.
 *
 * `maxAgeMs` (v9.6.0) — when provided, suppresses the background revalidate
 * if the cached record is younger than the threshold. Used for count-driven
 * caches (`status_dist`, `rating_dist`) so the SWR pathway honours the same
 * "Count Refresh (min)" TTL as the 11 tryGetCachedStats-based distributions.
 * Without it, every dashboard open fires a background API call regardless
 * of cache age — wasteful when nothing has changed since the last sync.
 *
 * Cache age and partial-sync trigger interact: a partial sync (via
 * performPartialSync → refreshCriticalStats with forceRefresh=true) overwrites
 * the cache with a fresh timestamp, so the next open finds age < TTL and
 * skips revalidate.
 */
export async function swrStats<T>(
  dataManager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  freshFetch: () => Promise<T>,
  label: string,
  maxAgeMs?: number,
): Promise<SwrResult<T>> {
  // No uploader id → skip cache entirely, same behaviour as before.
  if (!uploaderId) {
    const data = await perfLogger.wrap(label, freshFetch);
    return {data};
  }

  // Fresh cache path: cache exists AND is within the TTL window. Return
  // immediately, no revalidate. This is the new behaviour gating point.
  if (maxAgeMs !== undefined) {
    const fresh = (await dataManager.getStats(
      cacheKey,
      uploaderId,
      maxAgeMs,
    )) as T | null;
    if (fresh !== null) return {data: fresh};
  }

  // Stale-but-cached path (or no TTL gate): return cached value now,
  // schedule the revalidate for after paint.
  const cached = (await dataManager.getStats(cacheKey, uploaderId)) as T | null;

  if (cached !== null) {
    const startRevalidate = () =>
      perfLogger.wrap(`${label}.revalidate`, freshFetch).then(fresh => {
        // JSON compare is good enough: data here is serialisable (posts,
        // milestones, level events) and the DB round-trip inside freshFetch
        // already went through saveStats.
        const same = JSON.stringify(fresh) === JSON.stringify(cached);
        return same ? null : fresh;
      });
    return {data: cached, startRevalidate};
  }

  // Cache miss: block on the fetch and surface it under the main label so
  // the blocking cost is still visible in perf logs.
  const data = await perfLogger.wrap(label, freshFetch);
  return {data};
}

/** The eleven heavy tag-distribution keys as they appear on the dashboard
 *  `distributions` object. */
type HeavyDistKey =
  | 'character'
  | 'copyright'
  | 'fav_copyright'
  | 'artist'
  | 'source'
  | 'breasts'
  | 'hair_length'
  | 'hair_color'
  | 'gender'
  | 'commentary'
  | 'translation';

/**
 * Heavy distributions fetched up front even on a cold cache: the pie opens on
 * copyright, and the at-a-glance card reads copyright and character — both
 * counted from the local rows when they qualify (T-406). The other nine
 * (fav copyright, artist, source, gender, breasts, hair ×2, commentary,
 * translation) are left out of the blocking cold-cache load; the pie widget
 * fetches a missing tab when it is first opened (its "Loading..." path), and a
 * tab never opened costs nothing. Artist and source are the exception at
 * fields version 4: `prepareLocalPieTabs` counts them as the dashboard opens.
 * Fav copyright was eager until T-704: its ~37 counts at 1 req/s (a large
 * account) held a cold first open about 30 s for a tab that is not shown.
 */
const EAGER_HEAVY_DISTS: ReadonlySet<HeavyDistKey> = new Set([
  'copyright',
  'character',
]);

/** How one heavy distribution is cached and fetched. */
interface HeavyDistDef {
  key: HeavyDistKey;
  cacheKey: string;
  /** `dbi:net:fetchData:<label>` perf span of a real fetch. */
  label: string;
  method:
    | 'getCharacterDistribution'
    | 'getCopyrightDistribution'
    | 'getFavCopyrightDistribution'
    | 'getArtistDistribution'
    | 'getSourceDistribution'
    | 'getBreastsDistribution'
    | 'getHairLengthDistribution'
    | 'getHairColorDistribution'
    | 'getGenderDistribution'
    | 'getCommentaryDistribution'
    | 'getTranslationDistribution';
}

const HEAVY_DISTS: readonly HeavyDistDef[] = [
  {
    key: 'character',
    cacheKey: 'character_dist',
    label: 'character',
    method: 'getCharacterDistribution',
  },
  {
    key: 'copyright',
    cacheKey: 'copyright_dist',
    label: 'copyright',
    method: 'getCopyrightDistribution',
  },
  {
    key: 'fav_copyright',
    cacheKey: 'fav_copyright_dist',
    label: 'favCopyright',
    method: 'getFavCopyrightDistribution',
  },
  {
    key: 'artist',
    cacheKey: 'artist_dist',
    label: 'artist',
    method: 'getArtistDistribution',
  },
  {
    key: 'source',
    cacheKey: 'source_dist',
    label: 'source',
    method: 'getSourceDistribution',
  },
  {
    key: 'breasts',
    cacheKey: 'breasts_dist',
    label: 'breasts',
    method: 'getBreastsDistribution',
  },
  {
    key: 'hair_length',
    cacheKey: 'hair_length_dist',
    label: 'hairLength',
    method: 'getHairLengthDistribution',
  },
  {
    key: 'hair_color',
    cacheKey: 'hair_color_dist',
    label: 'hairColor',
    method: 'getHairColorDistribution',
  },
  {
    key: 'gender',
    cacheKey: 'gender_dist',
    label: 'gender',
    method: 'getGenderDistribution',
  },
  {
    key: 'commentary',
    cacheKey: 'commentary_dist',
    label: 'commentary',
    method: 'getCommentaryDistribution',
  },
  {
    key: 'translation',
    cacheKey: 'translation_dist',
    label: 'translation',
    method: 'getTranslationDistribution',
  },
];

/** The SWR result of one heavy distribution; `data` undefined = not loaded. */
type HeavyDistSwr = {
  data: DistributionItem[] | undefined;
  startRevalidate?: () => Promise<DistributionItem[] | null>;
};

/**
 * One heavy distribution. An eager one (`EAGER_HEAVY_DISTS`) shows its cache
 * at once or blocks on a fetch; a lazy one shows only its cache and is left
 * for the pie to load when its tab is first opened.
 */
async function heavyDistSwr(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  uploaderId: number,
  sub: (msg: string) => void,
  forceRevalidate: boolean,
  def: HeavyDistDef,
  fetch: () => Promise<DistributionItem[]> = () =>
    dataManager[def.method](user, true, sub),
): Promise<HeavyDistSwr> {
  if (!EAGER_HEAVY_DISTS.has(def.key) && uploaderId) {
    const cached = await dataManager.getStats(def.cacheKey, uploaderId);
    if (cached === null) return {data: undefined};
  }
  if (def.key === 'fav_copyright' && uploaderId && !forceRevalidate) {
    const unfinished = await unfinishedFavCopy(dataManager, user, uploaderId);
    if (unfinished) return unfinished;
  }
  // After a sync the per-tag counts may have moved (new uploads, deletions),
  // so force a post-paint revalidate regardless of the count-cache TTL — the
  // pie live-patch converges the shown counts to fresh within seconds without
  // a reopen. On a plain browse-open (no sync) we honour the TTL so repeated
  // opens don't re-run ~130 count fetches (audit R2 + M-5). Passing
  // `undefined` to swrStats skips its fresh-cache short-circuit → always
  // returns a revalidate starter.
  const ttl = forceRevalidate ? undefined : getCountCacheTtlMs();
  return swrStats<DistributionItem[]>(
    dataManager,
    def.cacheKey,
    uploaderId,
    fetch,
    `dbi:net:fetchData:${def.label}`,
    ttl,
  );
}

/**
 * A Fav_Copy pie cached within the count TTL whose stored pool still lacks
 * a count Danbooru did not return (a slice `estimated` or `unknown`, or
 * the total, without which there is no Others): shown as it is, with a
 * revalidate that counts only what is missing (`forceRefresh` false, the
 * stored pool). Without it a pie within the TTL has no revalidate at all,
 * and past it the whole pie is counted again, so the missing counts were
 * never the only ones asked. Null for a whole pie, or none.
 */
async function unfinishedFavCopy(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  uploaderId: number,
): Promise<HeavyDistSwr | null> {
  const cached = (await dataManager.getStats(
    'fav_copyright_dist',
    uploaderId,
    getCountCacheTtlMs(),
  )) as DistributionItem[] | null;
  if (!cached) return null;
  // By the stored pool, not the slices: a lost total leaves every slice
  // counted and only Others missing.
  const pool = (await dataManager.getStats(
    'fav_copyright_pool',
    uploaderId,
    getCountCacheTtlMs(),
  )) as FavCopyPool | null;
  if (!pool || !favCopyPoolIncomplete(pool)) return null;
  return {
    data: cached,
    startRevalidate: async () => {
      const next = await dataManager.getFavCopyrightDistribution(user, false);
      return JSON.stringify(next) === JSON.stringify(cached) ? null : next;
    },
  };
}

function heavyDef(key: HeavyDistKey): HeavyDistDef {
  return HEAVY_DISTS.find(d => d.key === key) as HeavyDistDef;
}

/**
 * SWR-fetches heavy tag distributions in parallel (all eleven unless `only`
 * names some). Each returns its cached value immediately (stale allowed);
 * when the cache is older than the count-cache TTL, `revalidators` carries a
 * starter the caller runs post-paint.
 *
 * Cold cache (first open, or after a full reset): only `EAGER_HEAVY_DISTS`
 * block. A 46k-post account's first dashboard load used to fire ~250
 * requests here, all at once, on top of a 235-page sync — most of the
 * post-sync 429s came from this burst.
 *
 * These used to be force-refreshed on the blocking sync path (the old
 * `refreshAllStats`); moving them behind the same SWR machinery status/rating
 * already use is what keeps a post-sync open fast. A top-10 distribution
 * barely shifts when a few posts are added, so the previous sync's cache is
 * shown at once and freshened in the background — thumbnails live-patch via the
 * `DanbooruInsights:DataUpdated` event; slice proportions land on the next
 * open. Audit R2. On a genuine cache miss only the eager ones block; the
 * rest wait for their tab.
 *
 * Exported for the eager/lazy split's regression tests.
 */
export async function fetchHeavyDistributionsSwr(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  uploaderId: number,
  sub: (msg: string) => void,
  forceRevalidate: boolean,
  only?: readonly HeavyDistKey[],
): Promise<PieTabs> {
  const defs = only ? only.map(heavyDef) : HEAVY_DISTS;
  const results = await Promise.all(
    defs.map(d =>
      heavyDistSwr(dataManager, user, uploaderId, sub, forceRevalidate, d),
    ),
  );
  const distributions: Partial<Record<HeavyDistKey, DistributionItem[]>> = {};
  // Keyed by piestats cacheKey (contentType) so renderDashboard can dispatch
  // DanbooruInsights:DataUpdated with a key the pie widget's map understands.
  const revalidators: PieTabs['revalidators'] = [];
  results.forEach((r, i) => {
    if (r.data !== undefined) distributions[defs[i].key] = r.data;
    revalidators.push([defs[i].cacheKey, r.startRevalidate]);
  });
  return {distributions, revalidators};
}

/** Heavy distributions shown from their cache, with their revalidators. */
export interface PieTabs {
  /** A lazy tab with no cache is absent: the pie loads it when opened. */
  distributions: Partial<Record<HeavyDistKey, DistributionItem[]>>;
  revalidators: Array<
    [string, (() => Promise<DistributionItem[] | null>) | undefined]
  >;
  /** The Artist pie was counted for the first time in this open. */
  artistIsNew?: boolean;
}

/**
 * Discriminated union for `PieSlice.details`. Replaces the historic
 * `any` typing so click-handler / legend-link branching can be checked
 * exhaustively at compile time and a typo on `details.rating` /
 * `details.tagName` no longer slides through to a broken URL at runtime.
 *
 * - `rating` (rating tab): `getRatingDistribution` returns `{rating, count, label}`.
 * - `status` (status tab): `getStatusDistribution` returns `{name, count, label}`.
 * - `tag`    (everything else): `DistributionItem`-shaped, possibly with
 *   `originalTag` / `untagged_*` sentinels.
 */
export type PieDetails =
  | {
      kind: 'rating';
      rating: 'g' | 's' | 'q' | 'e' | '';
      count: number;
      label?: string;
      thumb?: string | null;
    }
  | {
      kind: 'status';
      name: string;
      count: number;
      label?: string;
      thumb?: string | null;
    }
  | {
      kind: 'tag';
      tagName?: string;
      originalTag?: string;
      isOther?: boolean;
      count: number;
      thumb?: string | null;
      /** The post `thumb` is of (`DistributionItem.thumbPost`). */
      thumbPost?: number;
      /** The terms that find it (`DistributionItem.thumbTerms`). */
      thumbTerms?: string;
      color?: string;
      frequency?: number;
      name?: string;
      /** The count could not be had: legend "—" (`DistributionItem.unknown`). */
      unknown?: boolean;
      /** Not asked, over the viewer's tag limit: legend "🔒" (T-408). */
      locked?: boolean;
      /** Fav_Copy's sample estimate: legend "≈" (`DistributionItem.estimated`). */
      estimated?: boolean;
      /**
       * Sub-tag breakdown for legend hover/tap (Copy / Char,
       * v9.6.0+). Source: `DistributionItem.subTags` from the resolver.
       */
      subTags?: import('../types').SubTagBreakdownEntry[];
    };

/** Processed pie chart slice used for D3 rendering. */
export interface PieSlice {
  value: number;
  label: string;
  color: string;
  details: PieDetails;
}

/** What an {@link AnalyticsDataManager} method resolves to. */
type Got<M extends keyof AnalyticsDataManager> =
  AnalyticsDataManager[M] extends (...args: never[]) => Promise<infer R>
    ? R
    : never;

/**
 * The user dashboard's resources (v10 stage 2), one open's worth. A widget
 * names the ones it reads (`UserWidgetDef.needs`); the dashboard loads the
 * union before it mounts them. The SWR ones carry their post-paint
 * revalidate (`startRevalidate`), which the dashboard runs only for the
 * resources this open built.
 */
export interface UserResources {
  summaryStats: Got<'getSummaryStats'>;
  syncStats: Got<'getSyncStats'>;
  total: number;
  status: SwrResult<Got<'getStatusDistribution'>>;
  rating: SwrResult<Got<'getRatingDistribution'>>;
  /** Counts only: a freshly computed pie leaves its thumbnails for later. */
  copyright: SwrResult<DistributionItem[]>;
  character: SwrResult<DistributionItem[]>;
  /** The pictures of a freshly computed pie, put on its items in place. */
  copyrightThumbs: true;
  characterThumbs: true;
  artistThumbs: true;
  /**
   * The pie's other nine tabs, from their cache only; Artist and Source are
   * counted from the open's row scan (`prepareLocalPieTabs`) at fields
   * version 4.
   */
  pieTabs: PieTabs;
  topPosts: SwrResult<Got<'getTopPostsByType'>>;
  recentPopular: SwrResult<Got<'getRecentPopularPosts'>>;
  /** Not waited for: the Random tab shows a placeholder until it lands. */
  randomPosts: {promise: Promise<Got<'getRandomPosts'>>};
  milestones1k: SwrResult<Got<'getMilestones'>>;
  /** One point per synced upload (the open's one scan of the rows, T-501). */
  scatter: ScatterDataPoint[];
  levelChanges: SwrResult<Got<'getLevelChangeHistory'>>;
  timeline: Got<'getTimelineMilestones'>;
  tagCloud: SwrResult<TagCloudItem[]>;
  userStats: Got<'getUserStats'>;
  needsBackfill: boolean;
  /** "At a glance" input over every synced upload. */
  glance: ProfileSummaryInput;
  /** Null until the rows can stand for every upload (the local pies' rule). */
  tasteTimeline: TasteTimeline | null;
}

export type UserResourceKey = keyof UserResources & string;

/** What the user dashboard's resources are made from. */
interface UserResourceOptions {
  /** This open's manager: it holds the one scan of the rows (T-501). */
  dataManager: AnalyticsDataManager;
  user: TargetUser;
  /** The pre-check's values, when no sync ran since. */
  prefetched?: PrefetchedDashboardData;
  /**
   * Set after a sync: the heavy distributions revalidate post-paint
   * regardless of TTL, so their per-tag counts converge to fresh (the pie
   * live-patches them in place).
   */
  forceDistRevalidate: boolean;
  /** Whether this open has built a resource (it has loaded). */
  built(key: UserResourceKey): boolean;
}

/**
 * An SWR resource: cached piestats value now, background revalidate later
 * (see {@link swrStats}). `maxAgeMs` defaults to the count-cache TTL; pass
 * `undefined` explicitly to force a post-paint revalidate.
 */
function swrResource<T>(
  o: UserResourceOptions,
  cacheKey: string,
  label: string,
  load: () => Promise<T>,
  ...ttl: [maxAgeMs?: number]
): Promise<SwrResult<T>> {
  const maxAgeMs = ttl.length ? ttl[0] : getCountCacheTtlMs();
  return swrStats(
    o.dataManager,
    cacheKey,
    uploaderIdOf(o.user),
    load,
    `dbi:net:fetchData:${label}`,
    maxAgeMs,
  );
}

function uploaderIdOf(user: TargetUser): number {
  return parseInt(user.id ?? '0');
}

/** A resource read with a `dbi:net:fetchData:<label>` perf span. */
function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  return perfLogger.wrap(`dbi:net:fetchData:${label}`, run);
}

/**
 * The taste timeline. The pies' top-level check of the same tags runs
 * first when they are loading anyway, so the two do not ask for the same
 * implications at once.
 */
function tasteTimelineResource(
  o: UserResourceOptions,
): ResourceDefs<UserResources>['tasteTimeline'] {
  return {
    label: 'taste timeline',
    load: async rc => {
      for (const key of ['copyright', 'character'] as const) {
        if (o.built(key)) await rc.need(key);
      }
      return timed('tasteTimeline', () =>
        o.dataManager.getTasteTimeline(o.user),
      );
    },
  };
}

/**
 * The dashboard's "At a glance" card judges every synced upload — no live
 * window request on the dashboard path (that lives in the popover) — and
 * adds the lifetime habits: the taste shift, the weekday and season lean
 * and the breadth (v10).
 */
function glanceResource(
  o: UserResourceOptions,
): ResourceDefs<UserResources>['glance'] {
  const {dataManager: dm, user} = o;
  return {
    label: 'at a glance',
    load: async rc => {
      const [summary, total, status, copyright, character, scatterData] =
        await Promise.all([
          rc.need('summaryStats'),
          rc.need('total'),
          rc.need('status'),
          rc.need('copyright'),
          rc.need('character'),
          rc.need('scatter'),
        ]);
      const [taste, habits] = await Promise.all([
        rc.need('tasteTimeline'),
        dm.getGlanceHabits(user),
      ]);
      const input = await assembleProfileSummaryInput({
        dataManager: dm,
        user,
        firstUploadDate: summary.firstUploadDate,
        total,
        status: status.data,
        copyright: copyright.data,
        character: character.data,
        scatterData,
        recentWindow: [],
      });
      return {
        ...input,
        uploadDays: habits.days,
        breadth: habits.breadth,
        yearLeaders: yearLeadersOf(taste),
        sources: habits.sources,
      };
    },
  };
}

/** The definitions of {@link UserResources} for one open. */
function userDashboardResources(
  o: UserResourceOptions,
): ResourceDefs<UserResources> {
  const {dataManager: dm, user} = o;
  const uploaderId = uploaderIdOf(user);
  return {
    summaryStats: {
      label: 'summary stats',
      load: () => timed('summaryStats', () => dm.getSummaryStats(user)),
    },
    syncStats: {
      label: 'sync stats',
      load: async () =>
        o.prefetched?.syncStats ??
        timed('syncStats', () => dm.getSyncStats(user)),
    },
    total: {
      label: 'total post count',
      load: async () =>
        o.prefetched?.totalCount ??
        timed('totalCount', () => dm.getTotalPostCount(user)),
    },
    // Status + Rating used to fire 10 API calls on every open (6 status +
    // 4 rating). SWR-cached with the count-cache TTL, so a sub-TTL cache hit
    // skips the background revalidate — matches the other count-driven
    // distributions and honours the "Count Refresh (min)" setting.
    status: {
      label: 'status counts',
      load: async rc => {
        const {firstUploadDate} = await rc.need('summaryStats');
        return swrResource(o, 'status_dist', 'status', () =>
          dm.getStatusDistribution(user, firstUploadDate, true),
        );
      },
    },
    rating: {
      label: 'rating counts',
      load: async rc => {
        const {firstUploadDate} = await rc.need('summaryStats');
        return swrResource(o, 'rating_dist', 'rating', () =>
          dm.getRatingDistribution(user, firstUploadDate, true),
        );
      },
    },
    // The heavy tag distributions — SWR (stale cache now, background
    // revalidate post-paint), off the blocking sync path so a post-sync open
    // stays fast. A genuine cache miss (first open) still reports its
    // per-tag count fetches in the spinner's detail line.
    //
    // Counts only: the "At a glance" card reads them too and shows no
    // pictures, so a fresh pie's thumbnails are the pie's own resource
    // below. A revalidate after paint fetches them at once when the pie is
    // drawn (it live-patches them), and not at all when it is not.
    copyright: {
      label: 'copyright distribution',
      load: rc =>
        heavyDistSwr(
          dm,
          user,
          uploaderId,
          rc.sub,
          o.forceDistRevalidate,
          heavyDef('copyright'),
          () =>
            dm.getCopyrightDistribution(
              user,
              true,
              rc.sub,
              o.built('copyrightThumbs'),
            ),
        ) as Promise<SwrResult<DistributionItem[]>>,
    },
    character: {
      label: 'character distribution',
      load: rc =>
        heavyDistSwr(
          dm,
          user,
          uploaderId,
          rc.sub,
          o.forceDistRevalidate,
          heavyDef('character'),
          () =>
            dm.getCharacterDistribution(
              user,
              true,
              rc.sub,
              o.built('characterThumbs'),
            ),
        ) as Promise<SwrResult<DistributionItem[]>>,
    },
    copyrightThumbs: {
      label: 'copyright thumbnails',
      load: async rc => {
        await rc.need('copyright');
        await dm.enrichDeferredThumbnails('copyright_dist', user, rc.sub);
        return true;
      },
    },
    characterThumbs: {
      label: 'character thumbnails',
      load: async rc => {
        await rc.need('character');
        await dm.enrichDeferredThumbnails('character_dist', user, rc.sub);
        return true;
      },
    },
    pieTabs: {
      label: 'cached pie tabs',
      load: async rc => {
        // Artist and Source from this open's scan of the rows, when they
        // hold them: cached just now, so there is nothing to revalidate.
        const prepared = await dm.prepareLocalPieTabs(user);
        const tabs = await fetchHeavyDistributionsSwr(
          dm,
          user,
          uploaderId,
          rc.sub,
          o.forceDistRevalidate,
          HEAVY_DISTS.map(d => d.key).filter(
            k =>
              !EAGER_HEAVY_DISTS.has(k) &&
              !(prepared && (k === 'artist' || k === 'source')),
          ),
        );
        if (!prepared) return tabs;
        const {artist, source, artistIsNew} = prepared;
        Object.assign(tabs.distributions, {artist, source});
        return {...tabs, artistIsNew};
      },
    },
    // As the copyright and character pies' above: waited for when the pie
    // is new. Later opens show the stored ones, and the few a changed top
    // ten lacks are asked for when the tab is opened.
    artistThumbs: {
      label: 'artist thumbnails',
      load: async rc => {
        const {artistIsNew} = await rc.need('pieTabs');
        if (artistIsNew) {
          await dm.enrichDeferredThumbnails('artist_dist', user, rc.sub);
        }
        return true;
      },
    },
    // SWR with the count-cache TTL: without it, `refreshCriticalStats`
    // freshens these on sync and then the post-paint revalidate re-fetches
    // the very same data seconds later (audit M-5).
    topPosts: {
      label: 'top posts',
      load: () =>
        swrResource(o, 'top_posts_by_type', 'topPosts', () =>
          dm.getTopPostsByType(user, true),
        ),
    },
    recentPopular: {
      label: 'recent popular posts',
      load: async () => {
        const got = await swrResource(
          o,
          'recent_popular_posts',
          'recentPopular',
          () => dm.getRecentPopularPosts(user, true),
        );
        // A value saved before v10.2 holds an SFW and an NSFW post, not
        // one a rating: it is not drawn, the posts are asked for now.
        if (got.data && 'g' in got.data) return got;
        return {data: await dm.getRecentPopularPosts(user, true)};
      },
    },
    // Random is uncached on purpose (every open picks anew), so waiting for
    // it would dominate the load's tail (~1.3 s): the resource holds the
    // promise and the Random tab shows a placeholder until it lands.
    randomPosts: {
      label: 'random posts',
      load: async () => ({
        promise: timed('randomPosts', () => dm.getRandomPosts(user)),
      }),
    },
    milestones1k: {
      label: 'milestones',
      load: async () => {
        const nsfw = getNsfwEnabled();
        return swrResource(
          o,
          `milestones_1000_${nsfw ? '1' : '0'}`,
          'milestones1k',
          () => dm.getMilestones(user, nsfw, 1000, true),
        );
      },
    },
    scatter: {
      label: 'upload points',
      load: () => timed('scatterData', () => dm.getScatterData(user)),
    },
    levelChanges: {
      label: 'level change history',
      load: () =>
        swrResource(o, 'level_change_history', 'levelChanges', () =>
          dm.getLevelChangeHistory(user, true),
        ),
    },
    timeline: {
      label: 'timeline milestones',
      load: () =>
        timed('timelineMilestones', () => dm.getTimelineMilestones(user)),
    },
    // Stale cache now, background revalidate post-paint (as the heavy
    // distributions); the widget refreshes on a tab switch.
    tagCloud: {
      label: 'tag cloud',
      load: () =>
        swrResource(o, 'tag_cloud_general', 'tagCloudGeneral', () =>
          dm.getTagCloudData(user, 0, true),
        ),
    },
    userStats: {
      label: 'user stats',
      load: () => timed('userStats', () => dm.getUserStats(user)),
    },
    needsBackfill: {
      label: 'backfill check',
      load: () =>
        timed('needsBackfill', () => dm.needsPostMetadataBackfill(user)),
    },
    tasteTimeline: tasteTimelineResource(o),
    glance: glanceResource(o),
  };
}

/** Each year's uploads and top copyright, from the taste timeline. */
function yearLeadersOf(
  taste: TasteTimeline | null,
): ProfileSummaryInput['yearLeaders'] {
  if (!taste) return [];
  return taste.years.map((year, i) => {
    const top = taste.copyright.top[i]?.[0];
    return {
      year,
      posts: taste.posts[i],
      top: top ? {tag: top.tag, count: top.count} : null,
    };
  });
}

/** What a dashboard open is given by {@link UserAnalyticsDataService.open}. */
export interface UserDashboardOpen {
  resources: ResourceStore<UserResources>;
  /** The manager the resources were made with (T-501). */
  dataManager: AnalyticsDataManager;
}

/**
 * Data service for UserAnalyticsApp: makes each dashboard open's manager
 * and resource store.
 */
export class UserAnalyticsDataService {
  private readonly db: Database;
  private readonly rateLimiter: RateLimitedFetch;

  /**
   * @param db The Dexie database instance.
   * @param rateLimiter The app's shared rate limiter. Passing it keeps the
   *   dashboard fetch (and the post-paint SWR revalidate flood) on the
   *   TabCoordinator-managed, 429-backoff-aware limiter instead of a private
   *   bucket that would blow past Danbooru's server cap (audit H-1).
   */
  constructor(db: Database, rateLimiter: RateLimitedFetch) {
    this.db = db;
    this.rateLimiter = rateLimiter;
  }

  /**
   * A new open: its own manager (one scan of the rows, T-501) and a resource
   * store over it. `report` drives the loading spinner while the dashboard
   * loads what its widgets need.
   */
  open(
    user: TargetUser,
    options: {
      prefetched?: PrefetchedDashboardData;
      forceDistRevalidate: boolean;
      report?: ReportProgress;
    },
  ): UserDashboardOpen {
    const dataManager = new AnalyticsDataManager(this.db, this.rateLimiter);
    const resources: ResourceStore<UserResources> = createResourceStore(
      userDashboardResources({
        dataManager,
        user,
        prefetched: options.prefetched,
        forceDistRevalidate: options.forceDistRevalidate,
        built: key => resources.peek(key) !== undefined,
      }),
      {
        label: 'Loading dashboard',
        report: options.report,
        name: 'user dashboard',
      },
    );
    return {resources, dataManager};
  }
}

/**
 * Builds the "At a glance" input. The lifetime baseline is every locally
 * synced upload: the scatter data when it was fetched (≥
 * SCATTER_MIN_UPLOADS), otherwise one local cursor pass — the scatter gate
 * exists because the widget is meaningless that small, not because the read
 * is expensive. Without a live window (dashboard, or a failed popover fetch)
 * the newest local uploads stand in for "recent".
 */
export async function assembleProfileSummaryInput(args: {
  dataManager: AnalyticsDataManager;
  user: TargetUser;
  firstUploadDate: Date | null;
  total: number;
  status: Array<{name: string; count: number}>;
  copyright: DistributionItem[];
  character: DistributionItem[];
  scatterData: ScatterDataPoint[];
  recentWindow: WindowPoint[];
}): Promise<ProfileSummaryInput> {
  const scatter = args.scatterData.length
    ? args.scatterData
    : await args.dataManager.getScatterData(args.user);
  const lifetimePoints = scatter.map(scatterPointToWindowPoint);
  const window = args.recentWindow.length
    ? args.recentWindow
    : newestPoints(lifetimePoints, WINDOW_SIZE);
  return {
    userName: args.user.name.replace(/ /g, '_'),
    firstUploadDate: args.firstUploadDate,
    total: args.total,
    lifetimeDeleted: deletedCount(args.status),
    lifetimeStatus: statusTriple(args.status),
    copyrightTop: topTagNames(args.copyright),
    characterTop: topTagNames(args.character),
    lifetimeFocus: {
      copyright: topTagShares(args.copyright),
      character: topTagShares(args.character),
    },
    lifetimePoints,
    window,
  };
}

/** Lifetime deleted uploads from the status distribution, if present. */
export function deletedCount(
  status: Array<{name: string; count: number}>,
): number | null {
  return status.find(s => s.name === 'deleted')?.count ?? null;
}

/** Lifetime pending / flagged / banned counts, when the status row exists. */
export function statusTriple(
  status: Array<{name: string; count: number}>,
): ProfileSummaryInput['lifetimeStatus'] {
  if (!status.length) return null;
  const get = (n: string) => status.find(s => s.name === n)?.count ?? 0;
  return {
    pending: get('pending'),
    flagged: get('flagged'),
    banned: get('banned'),
  };
}

/**
 * Popover ("mini report") input: the live newest-200 window (1 request,
 * piestats-cached with the count TTL) judged against whatever is already
 * local — synced posts and the cached status / copyright / character
 * distributions. No other network: a user who was never synced simply gets
 * the window's own health without lifetime comparisons.
 */
export async function buildRecentSummaryInput(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  total: number,
): Promise<ProfileSummaryInput> {
  const uploaderId = parseInt(user.id ?? '0');
  const cached = async <T>(key: string, fallback: T): Promise<T> =>
    uploaderId
      ? (((await dataManager.getStats(key, uploaderId)) as T | null) ??
        fallback)
      : fallback;
  const [recentWindow, scatterData, status, copyright, character, source] =
    await Promise.all([
      dataManager.getRecentUploadWindow(user, WINDOW_SIZE),
      dataManager.getScatterData(user),
      cached<Array<{name: string; count: number}>>('status_dist', []),
      cached<DistributionItem[]>('copyright_dist', []),
      cached<DistributionItem[]>('character_dist', []),
      cached<DistributionItem[]>('source_dist', []),
    ]);
  // One entry per synced upload — no spread into Math.min (see numericExtent).
  const firstTs = scatterData.length
    ? numericExtent(scatterData.map(p => p.d)).min
    : null;
  const input = await assembleProfileSummaryInput({
    dataManager,
    user,
    firstUploadDate: firstTs === null ? null : new Date(firstTs),
    total,
    status,
    copyright,
    character,
    scatterData,
    recentWindow,
  });
  const life = sourceTallyOfPie(source);
  return {...input, sources: life ? {life, lately: null} : null};
}

/**
 * The cached Source pie as a tally, the popover's usual sources: its named
 * sites (the domains read back from the slice's search), Others and No
 * source. Null when it was never counted.
 */
export function sourceTallyOfPie(
  items: DistributionItem[],
): SourceTally | null {
  if (!items.length) return null;
  const tally: SourceTally = {sites: [], other: 0, none: 0, total: 0};
  for (const item of items) {
    tally.total += item.count;
    const domains = domainsOfSiteSearch(item.originalTag ?? '');
    if (item.isOther) tally.other += item.count;
    else if (domains.length) {
      tally.sites.push({
        site: item.name,
        count: item.count,
        domain: domains[0],
        domains,
      });
    } else tally.none += item.count;
  }
  return tally;
}

/** Tag + count of a pie distribution's real slices, largest first. */
function topTagShares(items: DistributionItem[]): TagShare[] {
  return items
    .filter(i => !i.isOther && i.tagName)
    .map(i => ({tag: i.tagName as string, count: i.count}))
    .sort((a, b) => b.count - a.count);
}

/** Raw tag names of a pie distribution's real (non-"Others") slices. */
function topTagNames(items: DistributionItem[]): string[] {
  return items
    .filter(i => !i.isOther && i.tagName)
    .map(i => i.tagName as string);
}
