import {CONFIG, DAY_MS} from '../config';
import {createLocalDistributionCounter} from '../core/local-distributions';
import {toPostRecord} from '../core/post-record';
import {
  buildUntaggedTranslationQueries,
  computeUntaggedTranslation,
} from '../core/analytics/secondary-distributions';
import {
  CountUnavailableError,
  claimDailySweep,
  fetchRemoteCount,
} from '../core/data-manager';
import {accountHistoryBasis} from '../core/account-time-zone';
import {classifySyncFetchError} from '../core/fetch-retry';
import {createLogger} from '../core/logger';
import {
  MONTHLY_REPORT_FROM,
  buildMonthlyReportUrl,
  defaultReportTo,
  accountMonthStartOf,
  mergeMonthlyCounts,
  monthKeysBetween,
  nextMonthStart,
  parseGroupReport,
  parseMonthlyReport,
  splitReportRange,
  trimMonthlyCounts,
  zonedDayString,
  type MonthlyCounts,
} from '../core/monthly-report';
import {bulkPutSafe} from '../core/quota-manager';
import {RateLimitedFetch} from '../core/rate-limiter';
import {NOT_AN_ARTIST} from '../core/related-tag-rerank';
import {fitsViewerTagLimit, isAnonymousViewer} from '../core/search-terms';
import {getTopLevelFlags, pruneImplicationCache} from '../core/top-level-tags';
import type {Database} from '../core/database';
import type {
  DanbooruPost,
  DanbooruTag,
  DanbooruUser,
  DanbooruRelatedTag,
  DanbooruRelatedTagResponse,
  HistoryEntry,
  MilestoneEntry,
  RankingSlot,
  UserRanking,
  TagAnalyticsMeta,
  TagAnalyticsReport,
  TagCountMap,
  MonthlyCountRecord,
} from '../types';

/**
 * `fetchMonthlyCounts`'s history. `partial`: some month's count was lost
 * and reads as 0 in it, so the history must not be cached (G-4).
 */
type MonthlyCountsData = HistoryEntry[] & {partial?: boolean};

/** A tag's monthly history from {@link TagAnalyticsDataService.fetchMonthlyHistory}. */
export type MonthlyHistory = {
  /**
   * Consecutive months of the account's time zone from the first one with
   * posts, running total.
   */
  history: HistoryEntry[];
  /**
   * How it was fetched: 1 one report for the whole range, 2 the range in
   * pieces (or a remainder after cached months), 3 one count per month;
   * 0 not at all (`locked`).
   */
  layer: 0 | 1 | 2 | 3;
  /** Some month was lost (layer 3 only): show it, but do not cache it. */
  partial: boolean;
  /**
   * Not asked for: the viewer is logged out, and reports need a login. The
   * history is empty and the dashboard says why.
   */
  locked: boolean;
};

/**
 * Reports a monthly history may cost before it falls back to one count per
 * month (layer 3). The first, whole-range request counts.
 */
export const REPORT_HISTORY_MAX_REQUESTS = 24;

/** The smallest piece a timed-out report range is split into, in months. */
const REPORT_HISTORY_MIN_SPLIT_MONTHS = 12;

/**
 * Whether a cached tag report's history counts the months of the viewer's
 * account time zone (`historyBasis`, {@link accountHistoryBasis}), the
 * months Danbooru's reports and searches use. Records without a mark
 * predate T-302 (the browser's months, maybe a lost month as 0); `'utc'`
 * ones were UTC months (T-302 through v9.13), still right for a UTC
 * account. Any other history is fetched again rather than mixed in.
 */
export function hasAccountHistory(
  meta: Pick<TagAnalyticsMeta, 'historyBasis'> | null | undefined,
): boolean {
  return meta?.historyBasis === accountHistoryBasis();
}

/** A date without a time: `YYYY-MM-DD`. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Milestone posts fetched at a time (the shared limiter paces them). */
const MILESTONE_CONCURRENCY = 3;

/**
 * Numbered pages every viewer may ask for: Danbooru answers 410 past
 * `User.page_limit` (1000 below Gold, 5000 from Gold).
 */
const MILESTONE_MAX_PAGE = 1000;

/** Where to find one milestone post: the search, the page, the row. */
export type MilestoneLookup = {
  milestone: number;
  /** `<tag> status:any date:>=<month start> order:id`. */
  query: string;
  limit: number;
  page: number;
  /** Zero-based row of the post on that page. */
  index: number;
};

/**
 * Where the `target`-th post of the tag is (T-304): the month the running
 * total reaches it, then its place among that month's posts in id order.
 *
 * - The month starts at its first midnight in the account's time zone, as
 *   the history's months do: Danbooru reads the bare date in that zone.
 *   The old `date:>` the previous month's last day let that day's posts
 *   in, so the post found was ahead of the milestone by them.
 * - The page size grows with the offset, `limit = ceil(offset / 1000)` up
 *   to 200, so the page number stays within 1000 — the page limit of every
 *   account level — up to 200,000 posts into the month.
 *
 * Null when the history never reaches `target`, or the post would lie past
 * that page limit.
 */
export function milestoneLookup(
  tagName: string,
  history: HistoryEntry[],
  target: number,
): MilestoneLookup | null {
  let prevCumulative = 0;
  const month = history.find(m => {
    if (m.cumulative >= target) return true;
    prevCumulative = m.cumulative;
    return false;
  });
  if (!month) return null;

  const offset = target - prevCumulative;
  const limit = Math.min(200, Math.max(1, Math.ceil(offset / 1000)));
  const page = Math.ceil(offset / limit);
  if (page > MILESTONE_MAX_PAGE) return null;
  return {
    milestone: target,
    query: `${tagName} status:any date:>=${month.date.slice(0, 7)}-01 order:id`,
    limit,
    page,
    index: (offset - 1) % limit,
  };
}

/** A report request that came back with an HTTP error. */
class ReportStatusError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'ReportStatusError';
  }
}

/**
 * Whether a failed report is worth asking for again in smaller pieces: the
 * server ran out of time (Danbooru answers a statement timeout with 500)
 * or a gateway in front of it did.
 */
function isReportTimeout(e: unknown): boolean {
  return e instanceof ReportStatusError && e.status >= 500;
}

export type InitialStats = {
  firstPost?: DanbooruPost;
  hundredthPost?: DanbooruPost | null;
  totalCount: number;
  startDate?: Date;
  timeToHundred?: number | null;
  meta: DanbooruTag;
  initialPosts?: DanbooruPost[] | null;
  /** A small tag's counts, from its posts. */
  smallTagCounts?: SmallTagCounts;
  updatedAt?: number;
  /** Cached first-100 stats for delta sync path. */
  first100Stats?: LocalStats;
};

export type LocalStats = {
  ratingCounts: Record<string, number>;
  uploaderRanking: UserRanking[];
  approverRanking: UserRanking[];
};

type ReportEntry = {
  id?: number | string;
  name?: string;
  uploader?: string;
  approver?: string;
  user?: string;
  posts?: number;
  count?: number;
  post_count?: number;
};

export type RankingResult = {
  uploaderAll: UserRanking[];
  approverAll: UserRanking[];
  uploaderYear: UserRanking[];
  approverYear: UserRanking[];
  /**
   * Slots whose report could not be fetched (a 429, 5xx, network error or
   * an error body). Their list is empty, which here means "unknown", not
   * "nobody": see {@link keepCachedOnFailure}.
   */
  failed?: RankingSlot[];
};

const RANKING_SLOTS: readonly RankingSlot[] = [
  'uploaderAll',
  'approverAll',
  'uploaderYear',
  'approverYear',
];

/**
 * `fresh` with each failed slot filled from `cached`, so a report that
 * failed never replaces a ranking that was there (the empty list would be
 * shown and then saved for a day). A failed slot with nothing cached stays
 * empty and stays listed in `failed` — and so does one whose cached list
 * is itself a failure (listed in the cache's `failed`).
 */
export function keepCachedOnFailure(
  fresh: RankingResult,
  cached: RankingResult | null,
): RankingResult {
  if (!fresh.failed?.length) return fresh;
  const out: RankingResult = {...fresh};
  const stillFailed: RankingSlot[] = [];
  for (const slot of fresh.failed) {
    const previous = cached?.[slot];
    if (previous && !cached?.failed?.includes(slot)) out[slot] = previous;
    else stillFailed.push(slot);
  }
  if (stillFailed.length > 0) out.failed = stillFailed;
  else delete out.failed;
  return out;
}

/**
 * The report rankings saved with a cached tag report, or null. Slots the
 * report saved as failed (`rankingsFailed`) come back in `failed`.
 */
export function cachedRankingResult(
  meta:
    | Pick<TagAnalyticsMeta, 'rankings' | 'rankingsFailed'>
    | null
    | undefined,
): RankingResult | null {
  const r = meta?.rankings;
  if (!r) return null;
  const result: RankingResult = {
    uploaderAll: r.uploader?.allTime,
    approverAll: r.approver?.allTime,
    uploaderYear: r.uploader?.year,
    approverYear: r.approver?.year,
  };
  const failed = RANKING_SLOTS.filter(s => meta?.rankingsFailed?.includes(s));
  if (failed.length > 0) result.failed = failed;
  return result;
}

/**
 * The count searches behind each key of a tag's `commentaryCounts`. The two
 * breakdowns search three tags (`has:` counts as one).
 */
export function commentaryCountQueries(
  tagName: string,
): Record<string, string[]> {
  return {
    total: [`${tagName} has:commentary`],
    translated: [`${tagName} has:commentary commentary`],
    requested: [`${tagName} has:commentary commentary_request`],
  };
}

/**
 * The count searches behind each key of a tag's `translationCounts`.
 * Untagged is the inclusion–exclusion of six (`computeUntaggedTranslation`),
 * four of which search three tags.
 */
export function translationCountQueries(
  tagName: string,
): Record<string, string[]> {
  const {t, a, b, c, ab, ac} = buildUntaggedTranslationQueries(tagName);
  return {
    translated: [`${tagName} translated`],
    requested: [`${tagName} translation_request`],
    untagged: [t, a, b, c, ab, ac],
  };
}

/**
 * Keys of `queries` the viewer cannot count: a search behind them uses more
 * tags than the viewer's limit (anonymous 2), so Danbooru would answer 422.
 * They are never asked and show locked (T-308).
 */
export function lockedCountKeys(
  queries: Record<string, string[]>,
): Set<string> {
  return new Set(
    Object.keys(queries).filter(k => !queries[k].every(fitsViewerTagLimit)),
  );
}

/** Whether any slice of a count pie could not be had (`null`). */
export function hasUnknownCount(counts: TagCountMap | undefined): boolean {
  return !!counts && Object.values(counts).some(v => typeof v !== 'number');
}

/**
 * One count pie to keep: `fresh`, unless it lost a count and `previous` has
 * them all — then `previous`, so a count Danbooru did not return never
 * replaces one it did (T-308). The pie is kept whole rather than mixed,
 * since some slices derive from others (active = not deleted − pending −
 * flagged).
 */
export function knownCounts(
  fresh: TagCountMap,
  previous: TagCountMap | undefined,
): TagCountMap {
  return hasUnknownCount(fresh) && previous && !hasUnknownCount(previous)
    ? previous
    : fresh;
}

/** The count pies of a tag report (T-308). */
const COUNT_PIES = [
  'statusCounts',
  'ratingCounts',
  'commentaryCounts',
  'translationCounts',
] as const;

/**
 * The report to save: each count pie that lost a count is replaced by the
 * previous report's when that one is whole ({@link knownCounts}). Without a
 * whole previous pie the new one is saved with its `null`s, which read as
 * unknown, never 0. `data` itself is not changed: the open dashboard keeps
 * showing what this run got.
 */
export function keepKnownCounts(
  data: TagAnalyticsMeta,
  previous: TagAnalyticsMeta | undefined,
): TagAnalyticsMeta {
  if (!previous) return data;
  let kept: TagAnalyticsMeta | null = null;
  for (const pie of COUNT_PIES) {
    const fresh = data[pie];
    if (!fresh) continue;
    const counts = knownCounts(fresh, previous[pie]);
    if (counts !== fresh) {
      kept ??= {...data};
      kept[pie] = counts;
    }
  }
  return kept ?? data;
}

/**
 * The report to save: a ranking Danbooru did not return this run is
 * replaced by the previous report's when that one has it. The run itself
 * only knows the previous rankings on a delta ({@link keepCachedOnFailure});
 * on a revisit after the cache expired this is what keeps a failed report
 * (a logged-out viewer's 3-second timeout, say) from replacing a ranking
 * that was saved. `data` itself is not changed.
 */
export function keepKnownRankings(
  data: TagAnalyticsMeta,
  previous: TagAnalyticsMeta | undefined,
): TagAnalyticsMeta {
  const fresh = cachedRankingResult(data);
  if (!fresh?.failed?.length || !previous) return data;
  const kept = keepCachedOnFailure(fresh, cachedRankingResult(previous));
  if (kept.failed?.length === fresh.failed.length) return data;
  const out: TagAnalyticsMeta = {
    ...data,
    rankings: {
      uploader: {
        ...data.rankings.uploader,
        allTime: kept.uploaderAll,
        year: kept.uploaderYear,
      },
      approver: {
        ...data.rankings.approver,
        allTime: kept.approverAll,
        year: kept.approverYear,
      },
    },
  };
  if (kept.failed) out.rankingsFailed = kept.failed;
  else delete out.rankingsFailed;
  return out;
}

/** localStorage: when the tag pages' daily cache sweep last ran (T-309). */
const TAG_CACHE_SWEEP_KEY = 'di.tagCache.sweptAt';

/** Posts per page of a small tag, and the pages it may take. */
const SMALL_TAG_PAGE = 200;
const SMALL_TAG_MAX_PAGES = 10;

const FIRST_POSTS_FIELDS =
  'id,created_at,uploader_id,approver_id,file_url,preview_file_url,rating,score,tag_string_artist,tag_string_copyright,tag_string_character';

const byId = (a: DanbooruPost, b: DanbooruPost): number => a.id - b.id;

/** What a small tag's posts tell, each a request or more otherwise. */
export interface SmallTagCounts {
  /** All but `appealed`. */
  status: TagCountMap;
  translation: TagCountMap;
  /** Uploads of the last 24 hours (`age:..1d`). */
  newPosts: number;
}

/** Counts a small tag's posts as the user dashboard counts its rows. */
export function countSmallTag(
  posts: DanbooruPost[],
  now: number,
): SmallTagCounts {
  const counter = createLocalDistributionCounter();
  posts.forEach((p, i) => counter.add(toPostRecord(p, i + 1)));
  const {status, tagFlags, untranslated} = counter.result();
  return {
    status: {...status},
    translation: {
      translated: tagFlags.get('translated') ?? 0,
      requested: tagFlags.get('translation_request') ?? 0,
      untagged: untranslated,
    },
    newPosts: posts.filter(
      p => now - new Date(p.created_at).getTime() <= DAY_MS,
    ).length,
  };
}

/** A post without the tag strings only {@link countSmallTag} reads. */
function withoutCountedTags(post: DanbooruPost): DanbooruPost {
  const kept = {...post};
  delete kept.tag_string_general;
  delete kept.tag_string_meta;
  return kept;
}

/** Names per `/users.json` search (its page size cap is 1000). */
const USER_NAMES_PER_REQUEST = 100;

/** A name as the account holds it, from the one a report writes. */
const accountName = (name: string): string => name.replace(/ /g, '_');

type UserEntry = {name: string; level: string};
type UserEntryWithId = {id: number; name: string; level: string};

const log = createLogger('TagAnalyticsData');

// ---------------------------------------------------------------------------
// Monthly count cache TTL (pure, exported for testing)
// ---------------------------------------------------------------------------

/** Milliseconds per day — local copy so TTL logic stays self-contained. */
const CACHE_DAY_MS = 24 * 60 * 60 * 1000;

/** Drift threshold above which cached monthly sums force a cache invalidation. */
export const MONTHLY_CACHE_DRIFT_THRESHOLD = 0.02;

/** Interval after which a full rescan is forced regardless of per-month TTL. */
export const MONTHLY_CACHE_FULL_RESCAN_MS = 90 * CACHE_DAY_MS;

/**
 * Distance in whole months from `yearMonth` (`YYYY-MM`) to `now`'s month in
 * the account's time zone (or `zone`). Returns 0 for the current month, 1
 * for last month, and so on. Negative values (future months) should not
 * occur in practice but are handled.
 */
export function computeMonthsDistance(
  yearMonth: string,
  now: Date = new Date(),
  zone?: string,
): number {
  const [y, m] = yearMonth.split('-').map(Number);
  const [ny, nm] = zonedDayString(now, zone).split('-').map(Number);
  return (ny - y) * 12 + (nm - m);
}

/**
 * Distance-based TTL for monthly count cache entries.
 *   0–1 months old: always stale (Delta sync owns this window)
 *   2–12 months: 7 days
 *   13–36 months: 30 days
 *   37+ months: 180 days
 */
export function isMonthlyCountValid(
  yearMonth: string,
  fetchedAt: number,
  now: number,
): boolean {
  const distance = computeMonthsDistance(yearMonth, new Date(now));
  if (distance <= 1) return false;
  const age = now - fetchedAt;
  if (age < 0) return false;
  if (distance <= 12) return age < 7 * CACHE_DAY_MS;
  if (distance <= 36) return age < 30 * CACHE_DAY_MS;
  return age < 180 * CACHE_DAY_MS;
}

// ---------------------------------------------------------------------------
// Related-tag distribution: approximation + SWR helpers
// ---------------------------------------------------------------------------

/** Minimum total frequency to emit an "Others" slice (0.5%). */
export const DISTRIBUTION_OTHERS_MIN_FREQ = 0.005;

/** Cumulative frequency cutoff where we stop emitting individual slices. */
export const DISTRIBUTION_CUTOFF_FREQ = 0.95;

/** Top-N candidates kept after top-level filtering, capped to what the UI needs. */
export const DISTRIBUTION_TOP_N = 10;

/** Shape of a single slice returned by `buildDistributionApprox`. */
export interface DistributionSlice {
  /** Display name (underscores replaced with spaces). */
  name: string;
  /** Raw tag name (underscored); `"others"` for the residual slice. */
  key: string;
  /** 0..1 frequency from `/related_tag.json`. */
  frequency: number;
  /** Approximate post count (`frequency × totalCount`, rounded down). */
  count: number;
  /** Present + true only for the residual aggregate slice. */
  isOther?: boolean;
}

/**
 * Builds the sorted top-10 distribution with approximate counts + "Others"
 * cutoff. Pure / exported for testing.
 *
 * Counts are derived as `frequency × totalCount`; the exact per-combination
 * `/counts/posts.json` query is deferred to `revalidateRelatedTagCounts`
 * (SWR pattern) so initial render never blocks on 10 serial-rate-limited
 * requests.
 */
export function buildDistributionApprox(
  filteredCandidates: DanbooruRelatedTag[],
  totalCount: number,
): DistributionSlice[] {
  // Sort defensively before slicing to top-N — the production caller
  // receives already-sorted input from /related_tag.json, but we don't
  // want correctness to rely on that assumption.
  const getFreq = (c: DanbooruRelatedTag): number =>
    c.related_tag ? c.related_tag.frequency : c.frequency || 0;
  const sorted = [...filteredCandidates].sort(
    (a, b) => getFreq(b) - getFreq(a),
  );

  const topTags: DistributionSlice[] = sorted
    .slice(0, DISTRIBUTION_TOP_N)
    .map(item => {
      const freq = getFreq(item);
      return {
        name: item.tag.name.replace(/_/g, ' '),
        key: item.tag.name,
        frequency: freq,
        count: Math.max(0, Math.floor(freq * Math.max(0, totalCount))),
      };
    });

  const finalTags: DistributionSlice[] = [];
  let currentSumFreq = 0;
  for (const t of topTags) {
    finalTags.push(t);
    currentSumFreq += t.frequency;
    if (currentSumFreq > DISTRIBUTION_CUTOFF_FREQ) break;
  }

  // Only emit "Others" when there's at least one real slice to be "other"
  // relative to — a zero-candidate input should yield an empty list, not
  // a single all-encompassing Others slice.
  if (finalTags.length > 0) {
    const remainFreq = Math.max(0, 1 - currentSumFreq);
    if (remainFreq > DISTRIBUTION_OTHERS_MIN_FREQ) {
      const othersCount = Math.floor(Math.max(0, totalCount) * remainFreq);
      if (othersCount > 0) {
        finalTags.push({
          name: 'Others',
          key: 'others',
          frequency: remainFreq,
          count: othersCount,
          isOther: true,
        });
      }
    }
  }

  return finalTags;
}

/** How many artists Top Artists lists. */
const TOP_ARTISTS_N = 10;

/**
 * A tag's most frequent artists from a `/related_tag.json` answer
 * (category 1), as `{artist: frequency × the tag's post count}`: an
 * estimate from Danbooru's sample, refined by
 * {@link TagAnalyticsDataService.fetchExactRelatedCounts}. Pure.
 */
export function topArtistsApprox(
  related: DanbooruRelatedTag[],
  totalCount: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  const freq = (c: DanbooruRelatedTag): number =>
    c.related_tag ? c.related_tag.frequency : c.frequency || 0;
  [...related]
    .filter(c => !NOT_AN_ARTIST.has(c.tag.name))
    .sort((a, b) => freq(b) - freq(a))
    .slice(0, TOP_ARTISTS_N)
    .forEach(c => {
      out[c.tag.name] = Math.floor(freq(c) * Math.max(0, totalCount));
    });
  return out;
}

/**
 * The most frequent artists among a small tag's posts, all of which are in
 * memory: exact counts. Pure.
 */
export function countArtistsLocally(
  posts: Array<Pick<DanbooruPost, 'tag_string_artist'>>,
): Record<string, number> {
  const counts = new Map<string, number>();
  for (const p of posts) {
    for (const tag of (p.tag_string_artist ?? '').split(' ')) {
      if (tag && !NOT_AN_ARTIST.has(tag)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
  }
  const out: Record<string, number> = {};
  [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_ARTISTS_N)
    .forEach(([tag, n]) => {
      out[tag] = n;
    });
  return out;
}

/** What the Popular Posts card shows. */
export type PopularPostMode = 'all' | 'month' | 'random';

/** The rating a Popular Posts card shows: one of Danbooru's four. */
export type PopularPostRating = 'g' | 's' | 'q' | 'e';

/**
 * The search behind a Popular Posts mode: two counted terms (the tag and
 * `order:` or `random:`; `age:`, `rating:` and `status:` are free), within an
 * anonymous viewer's limit. Posts that are not active are left out, as
 * the user dashboard's random post leaves them out.
 *
 * A random post is asked as `random:1`, which Danbooru picks by a random
 * md5 (`Post.random`); `order:random` sorts every post of the tag and
 * times out on a large one (live, 2026-12-22: `original`, 500 after 4 s).
 */
export function popularPostQuery(
  tagName: string,
  mode: PopularPostMode,
  rating: PopularPostRating,
): string {
  const order =
    mode === 'random'
      ? 'random:1'
      : mode === 'month'
        ? 'order:score age:..1mo'
        : 'order:score';
  return `${tagName} ${order} ${popularPostFilter(rating)}`;
}

function popularPostFilter(rating: PopularPostRating): string {
  return `rating:${rating} status:active`;
}

/**
 * The search a Popular Posts mode's link opens: the posts its card is
 * picked from, the best scored first; a random post's are the tag's.
 */
export function popularPostsSearch(
  tagName: string,
  mode: PopularPostMode,
  rating: PopularPostRating,
): string {
  return mode === 'random'
    ? `${tagName} ${popularPostFilter(rating)}`
    : popularPostQuery(tagName, mode, rating);
}

/** Collapses distribution slices into the `{tag: count}` shape the pie chart expects. */
export function distributionToCountMap(
  slices: DistributionSlice[],
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const s of slices) {
    result[s.key] = s.count;
  }
  return result;
}

/**
 * Data service for TagAnalyticsApp.
 * Handles all API fetching, caching, and data computation.
 */
export class TagAnalyticsDataService {
  db: Database;
  rateLimiter: RateLimitedFetch;
  tagName: string;
  userNames: Record<
    string,
    {name: string; level: string; id?: number | string}
  >;

  /**
   * Stash for `lastFullScanAt` to be merged into the next `saveToCache`
   * call. Set by `fetchMonthlyCounts` when a full rescan completes and
   * the tag_analytics record does not yet exist (first visit).
   */
  private _pendingLastFullScanAt: number | null = null;

  /**
   * v9.6: stash for `countsUpdatedAt`. Set by `markCountsRefreshed()`
   * whenever statusCounts/ratingCounts are freshly fetched (initial
   * Phase 3 or TTL refresh in `_checkCache`). Reset to null after save
   * so volatile-data-only saves preserve the existing timestamp.
   */
  private _pendingCountsUpdatedAt: number | null = null;

  /**
   * v9.6: marks the count overlays (statusCounts + ratingCounts) as
   * freshly fetched. The next `saveToCache` stamps the record's
   * `countsUpdatedAt` with this moment.
   */
  markCountsRefreshed(): void {
    this._pendingCountsUpdatedAt = Date.now();
  }

  /**
   * Per-session memo for `/tags.json` responses. A single analysis run
   * calls `fetchTagData` from up to four paths (run, _checkCache,
   * fetchInitialStats, and the backward-scan retry), each costing ~300ms.
   * Memoizing eliminates the redundant calls; the 5-minute TTL keeps the
   * value fresh enough that `post_count` diffs still catch new uploads.
   */
  private _tagDataMemo = new Map<
    string,
    {value: DanbooruTag | null; ts: number}
  >();
  private readonly _tagDataTTL = 5 * 60 * 1000;

  constructor(db: Database, rateLimiter: RateLimitedFetch, tagName: string) {
    this.db = db;
    this.rateLimiter = rateLimiter;
    this.tagName = tagName;
    this.userNames = {};
  }

  /**
   * Loads the tag analytics report from the cache if not expired.
   * Cache is considered stale after 24 hours.
   *
   * A report whose history counts other months than the account's time
   * zone ({@link hasAccountHistory}) is not used: the analysis runs again,
   * and this tag's monthly count rows go with it. Nor is one saved for a
   * logged-out viewer without a history (`historyLocked`) once the viewer
   * is logged in: reports can be asked now.
   *
   * @return {Promise<?Object>} The cached data object or null if not found/expired.
   */
  async loadFromCache(): Promise<TagAnalyticsMeta | null> {
    if (!this.db || !this.db.tag_analytics) return null;
    try {
      const cached = await this.db.tag_analytics.get(this.tagName);
      if (cached && !hasAccountHistory(cached.data)) {
        log.debug('Cached report counts other months, refetching', {
          tag: this.tagName,
          basis: cached.data.historyBasis,
        });
        await this.invalidateMonthlyCountsCache();
        return null;
      }
      if (cached?.data.historyLocked && !isAnonymousViewer()) {
        log.debug('Cached report has no history, logged in now', {
          tag: this.tagName,
        });
        return null;
      }
      if (cached) {
        // Check expiry (e.g. 24 hours)
        const age = Date.now() - cached.updatedAt;
        if (age < CONFIG.CACHE_EXPIRY_MS) {
          return {
            ...cached.data,
            updatedAt: cached.updatedAt,
            // Surface countsUpdatedAt from the cache record so the app
            // layer can decide whether the deferred count overlays
            // (statusCounts / ratingCounts) need a TTL refresh.
            countsUpdatedAt: cached.countsUpdatedAt,
          };
        }
      }
    } catch (e) {
      log.warn('Cache load failed', {error: e});
    }
    return null;
  }

  /**
   * Saves the current tag analytics data to the cache with a timestamp.
   * A count pie that lost a count keeps the saved report's pie when that
   * one is whole ({@link keepKnownCounts}, T-308), and a ranking that
   * failed keeps the saved one ({@link keepKnownRankings}).
   * @param {!Object} data The analytics data to cache.
   * @param options.refreshed Only what changes by the minute (latest and
   *   trending posts, the 24-hour count, the status counts) was fetched
   *   again: the saved report keeps its age. Stamping it anew each time let
   *   a report opened every day never expire, its history, rankings and
   *   milestones frozen.
   * @return {Promise<void>}
   */
  async saveToCache(
    data: TagAnalyticsMeta,
    {refreshed = false}: {refreshed?: boolean} = {},
  ): Promise<void> {
    if (!this.db || !this.db.tag_analytics) return;
    try {
      const existing = await this.db.tag_analytics.get(this.tagName);
      // Reset while it was being refreshed: leave it gone.
      if (refreshed && !existing) return;
      const kept = refreshed ? existing : undefined;
      await this.db.tag_analytics.put({
        ...this.scanMarks(existing),
        tagName: this.tagName,
        updatedAt: kept?.updatedAt ?? Date.now(),
        data: keepKnownRankings(
          keepKnownCounts(data, existing?.data),
          existing?.data,
        ),
      });
      this._pendingLastFullScanAt = null;
      this._pendingCountsUpdatedAt = null;
    } catch (e) {
      log.warn('Cache save failed', {error: e});
    }
  }

  /**
   * The record's marks beside the report itself. The lifecycle stash (set by
   * the most recent fresh fetch) wins; otherwise the saved record's stay, so
   * a save of the volatile data alone does not wipe them.
   */
  private scanMarks(
    existing: TagAnalyticsReport | undefined,
  ): Pick<TagAnalyticsReport, 'lastFullScanAt' | 'countsUpdatedAt'> {
    return {
      lastFullScanAt: this._pendingLastFullScanAt ?? existing?.lastFullScanAt,
      countsUpdatedAt:
        this._pendingCountsUpdatedAt ?? existing?.countsUpdatedAt,
    };
  }

  /**
   * Bulk-reads monthly count cache entries for this tag.
   * Returns a Map keyed by `yearMonth` (missing entries are simply absent).
   * Rows of other months than the account's time zone (another `basis`)
   * count as missing.
   */
  private async readMonthlyCountsCache(
    yearMonths: string[],
  ): Promise<Map<string, MonthlyCountRecord>> {
    const result = new Map<string, MonthlyCountRecord>();
    if (!this.db?.tag_monthly_counts || yearMonths.length === 0) return result;
    try {
      const keys = yearMonths.map(ym => [this.tagName, ym] as [string, string]);
      const records = await this.db.tag_monthly_counts.bulkGet(keys);
      const basis = accountHistoryBasis();
      records.forEach((r, i) => {
        if (r?.basis === basis) result.set(yearMonths[i], r);
      });
    } catch (e) {
      log.warn('Failed to read monthly counts cache', {error: e});
    }
    return result;
  }

  /**
   * Bulk-writes fetched monthly counts into the cache.
   * `fetchedAt` is stamped once for the whole batch.
   */
  private async writeMonthlyCountsCache(
    entries: Array<{yearMonth: string; count: number}>,
  ): Promise<void> {
    if (!this.db?.tag_monthly_counts || entries.length === 0) return;
    try {
      const now = Date.now();
      const basis = accountHistoryBasis();
      const records: MonthlyCountRecord[] = entries.map(e => ({
        tag: this.tagName,
        yearMonth: e.yearMonth,
        count: e.count,
        fetchedAt: now,
        basis,
      }));
      // No evictor: a cache of counts is not worth a user's synced posts.
      await bulkPutSafe(this.db.tag_monthly_counts, records, null);
    } catch (e) {
      log.warn('Failed to write monthly counts cache', {error: e});
    }
  }

  /**
   * Top-level flags for `tagNames` via the shared cache + batch pipeline in
   * core/top-level-tags. Public so `TagAnalyticsApp._fetchPostTags` can use
   * it for its copyright-candidate filter.
   */
  async getTopLevelFlags(tagNames: string[]): Promise<Map<string, boolean>> {
    return getTopLevelFlags(this.rateLimiter, this.db, tagNames);
  }

  /** Drops every cached monthly count for this tag (drift invalidation). */
  private async invalidateMonthlyCountsCache(): Promise<void> {
    if (!this.db?.tag_monthly_counts) return;
    try {
      await this.db.tag_monthly_counts
        .where('tag')
        .equals(this.tagName)
        .delete();
    } catch (e) {
      log.warn('Failed to invalidate monthly counts cache', {error: e});
    }
  }

  /**
   * Persists the "last full scan" timestamp for this tag.
   * Updates the existing tag_analytics record in place if present; otherwise
   * stashes into `_pendingLastFullScanAt` for the next `saveToCache` call.
   */
  private async persistFullScanMarker(ts: number): Promise<void> {
    if (!this.db?.tag_analytics) return;
    try {
      const existing = await this.db.tag_analytics.get(this.tagName);
      if (existing) {
        existing.lastFullScanAt = ts;
        await this.db.tag_analytics.put(existing);
      } else {
        this._pendingLastFullScanAt = ts;
      }
    } catch (e) {
      log.warn('Failed to persist full scan marker', {error: e});
    }
  }

  /**
   * Gets the retention period for tag analytics caches from localStorage.
   * @return {number} Number of days to keep cache (default: 7).
   */
  getRetentionDays(): number {
    try {
      const val = localStorage.getItem('danbooru_tag_analytics_retention');
      if (val) return parseInt(val, 10);
    } catch {
      // Fallback to default
    }
    return 7;
  }

  /**
   * Gets the sync threshold (new posts) for triggering partial sync.
   * @return {number} Number of new posts (default: 50).
   */
  getSyncThreshold(): number {
    return this.savedSyncThreshold() ?? 50;
  }

  /** The threshold the viewer set, or null. */
  private savedSyncThreshold(): number | null {
    try {
      const val = localStorage.getItem('danbooru_tag_analytics_sync_threshold');
      return val ? parseInt(val, 10) : null;
    } catch {
      return null;
    }
  }

  /**
   * New posts that make an open analyse again a report of `postCount`
   * posts: the viewer's threshold when set, else 50 or a thousandth of the
   * posts, whichever is more. 50 posts alone came in between any two visits
   * of a busy tag, each time an analysis of 69 requests for a difference no
   * chart shows. A report is made anew after 24 hours anyway.
   */
  reanalysisThreshold(postCount: number): number {
    return (
      this.savedSyncThreshold() ??
      Math.max(this.getSyncThreshold(), Math.ceil(postCount / 1000))
    );
  }

  /**
   * Sets the sync threshold.
   * @param {number} count The threshold.
   */
  setSyncThreshold(count: number): void {
    localStorage.setItem(
      'danbooru_tag_analytics_sync_threshold',
      count.toString(),
    );
  }
  /**
   * Sets the retention period for tag analytics caches in localStorage.
   * @param {number} days Number of days to keep cache.
   */
  setRetentionDays(days: number): void {
    if (typeof days === 'number' && days > 0) {
      localStorage.setItem('danbooru_tag_analytics_retention', String(days));
    }
  }

  /**
   * Wipes every per-tag cache entry for the tag this service was constructed
   * for — the tag_analytics record itself and all tag_monthly_counts rows.
   * Leaves the global `tag_implications_cache` alone (it's TTL-managed and
   * shared across tags; evicting it here would penalise unrelated lookups).
   *
   * Called by the "reset data" UI button. After this runs, the next
   * analytics request for the tag performs a full fresh sync — no auto
   * re-fetch inside this call (by design; matches UserAnalyticsApp's
   * reset UX where the user explicitly re-triggers the sync).
   */
  async resetTagCache(): Promise<void> {
    if (!this.db) return;
    if (this.db.tag_analytics) {
      await this.db.tag_analytics.delete(this.tagName);
    }
    await this.invalidateMonthlyCountsCache();
    // Reset session state so a later re-open within the same page load
    // doesn't carry stale scan markers or user name lookups.
    this._pendingLastFullScanAt = null;
    this.userNames = {};
  }

  /**
   * Deletes tag reports older than the retention period together with
   * their monthly count rows, and once a day sweeps what no report owns
   * (T-309). Through v9.11 only the reports went: their month rows and the
   * expired implication rows were never removed.
   */
  async cleanupOldCache(now = Date.now()): Promise<void> {
    if (!this.db?.tag_analytics || !this.db.tag_monthly_counts) return;
    const cutoff = now - this.getRetentionDays() * DAY_MS;

    try {
      await this.deleteExpiredReports(cutoff);
    } catch (e) {
      log.warn('Cleanup failed', {error: e});
    }

    if (!claimDailySweep(TAG_CACHE_SWEEP_KEY, now)) return;
    try {
      const monthRows = await this.sweepMonthlyCounts(cutoff);
      log.debug('Daily tag cache sweep', {monthRows});
    } catch (e) {
      log.warn('Monthly count sweep failed', {error: e});
    }
    await pruneImplicationCache(this.db, now);
  }

  /**
   * Expired reports and their tags' monthly count rows, in one transaction
   * so a failure cannot leave rows that no expired report points to any more.
   */
  private async deleteExpiredReports(cutoff: number): Promise<void> {
    const db = this.db!;
    await db.transaction(
      'rw',
      db.tag_analytics,
      db.tag_monthly_counts,
      async () => {
        const tags = await db.tag_analytics
          .where('updatedAt')
          .below(cutoff)
          .primaryKeys();
        if (tags.length === 0) return;
        await db.tag_analytics.bulkDelete(tags);
        const monthRows = await db.tag_monthly_counts
          .where('tag')
          .anyOf(tags)
          .delete();
        log.debug('Expired tag reports deleted', {
          reports: tags.length,
          monthRows,
        });
      },
    );
  }

  /**
   * Daily: drops monthly count rows of the browser's months (no `basis`,
   * never read since T-303) and rows no report owns. Rows of another time
   * zone's months stay, as another account on the browser reads them. A row
   * without a report but fetched inside the retention period is kept: a
   * first visit writes its months before it saves its report (maybe in
   * another tab), and a partial history caches its months without one.
   * Rows of reports deleted before T-309 are swept here. Scans the table,
   * which since T-303 holds only the split ranges of the largest tags.
   */
  private async sweepMonthlyCounts(cutoff: number): Promise<number> {
    const db = this.db!;
    const owned = new Set(await db.tag_analytics.toCollection().primaryKeys());
    return db.tag_monthly_counts
      .filter(r => !r.basis || (r.fetchedAt < cutoff && !owned.has(r.tag)))
      .delete();
  }

  /**
   * Fetches initialization statistics for a tag (First post, 100th post, Total count).
   * This defines the scope of data to fetch.
   *
   * @param {string} tagName - The tag to analyze.
   * @param {?Object} cachedData - Existing cached data to serve as a base for delta updates.
   * @param {boolean} absoluteOldest - If true, forces a scan from 2005-01-01 (ignoring cache/hints).
   * @param {?string} dateTerm - A `date:` term searched instead of the
   *     tag's creation date: the history's range of the posts older than
   *     the tag (`firstPostsDateTerm`).
   * @return {Promise<Object|null>} - Initial stats object or null on failure.
   */
  async fetchInitialStats(
    tagName: string,
    cachedData?: TagAnalyticsMeta | null,
    absoluteOldest?: boolean,
    dateTerm?: string | null,
  ): Promise<InitialStats | null> {
    // Get Tag Metadata first to know count and category
    const tagData = await this.fetchTagData(tagName); // Existing helper
    if (!tagData) return null;

    // [DELTA] Use Cached First 100 Data if available
    if (cachedData && cachedData.firstPost) {
      return {
        firstPost: cachedData.firstPost,
        hundredthPost: cachedData.hundredthPost,
        totalCount: tagData.post_count,
        startDate: new Date(cachedData.firstPost.created_at),
        timeToHundred: cachedData.timeToHundred,
        meta: tagData,
        initialPosts: null, // We don't have them in full if cached, but we don't need them for delta
      };
    }

    // From the tag's creation date, unless the history says older posts
    // carry it (renamed tag): then its range (`dateTerm`), or all of it.
    let dateFilter = `date:>=${tagData.created_at}`;
    if (dateTerm) {
      dateFilter = dateTerm;
    } else if (absoluteOldest) {
      dateFilter = 'date:>=2005-01-01';
    }

    let posts: DanbooruPost[] = [];
    let smallTagCounts: SmallTagCounts | undefined;
    try {
      if (tagData.post_count <= CONFIG.MAX_OPTIMIZED_POSTS) {
        const all = await this.fetchAllPosts(tagName, tagData.post_count);
        smallTagCounts = countSmallTag(all, Date.now());
        posts = all.map(withoutCountedTags);
      } else {
        posts = await this.fetchFirstPosts(`${tagName} ${dateFilter}`);
      }
    } catch (e) {
      log.warn('Fetch failed for initial stats gather', {error: e});
    }

    if (!posts || posts.length === 0) {
      return {
        totalCount: tagData.post_count,
        meta: tagData,
        updatedAt: Date.now(),
      };
    }

    const firstPost = posts[0];
    const hundredthPost = posts.length >= 100 ? posts[99] : null;

    const startDate = new Date(firstPost.created_at);
    let timeToHundred = null;

    if (hundredthPost) {
      const hundredthDate = new Date(hundredthPost.created_at);
      timeToHundred = hundredthDate.getTime() - startDate.getTime(); // ms
    }

    return {
      firstPost,
      hundredthPost,
      totalCount: tagData.post_count,
      startDate,
      timeToHundred,
      meta: tagData,
      initialPosts: posts, // Can be used for ranking if needed
      smallTagCounts,
    };
  }

  /** The first hundred posts of a search, oldest first (one request). */
  private async fetchFirstPosts(tags: string): Promise<DanbooruPost[]> {
    const params = new URLSearchParams({
      tags,
      limit: '100',
      page: 'a0', // After id 0: the oldest.
      only: FIRST_POSTS_FIELDS,
    });
    const resp = await this.rateLimiter.fetch(`/posts.json?${params}`);
    const posts = await resp.json();
    return Array.isArray(posts) ? posts.sort(byId) : [];
  }

  /**
   * Every post of a small tag, oldest first, its pages asked together
   * (they used to wait for one another). No date in the search: a renamed
   * tag has posts older than itself.
   */
  private async fetchAllPosts(
    tagName: string,
    postCount: number,
  ): Promise<DanbooruPost[]> {
    const pageOf = async (page: number): Promise<DanbooruPost[]> => {
      const params = new URLSearchParams({
        tags: tagName,
        limit: String(SMALL_TAG_PAGE),
        page: String(page),
        only: `${FIRST_POSTS_FIELDS},is_deleted,is_pending,is_flagged,is_banned,tag_string_general,tag_string_meta`,
      });
      const resp = await this.rateLimiter.fetch(`/posts.json?${params}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const posts = await resp.json();
      return Array.isArray(posts) ? posts : [];
    };
    const count = Math.max(1, Math.ceil(postCount / SMALL_TAG_PAGE));
    const pages = await Promise.all(
      Array.from({length: count}, (_, i) => pageOf(i + 1)),
    );
    // More posts than the tag's count says: the pages go on.
    while (
      pages[pages.length - 1].length >= SMALL_TAG_PAGE &&
      pages.length < SMALL_TAG_MAX_PAGES
    ) {
      pages.push(await pageOf(pages.length + 1));
    }
    // An upload between two pages moves a post onto both.
    const byPostId = new Map(pages.flat().map(p => [p.id, p]));
    return [...byPostId.values()].sort(byId);
  }

  /**
   * The status counts of a small tag: from its posts, but for `appealed`
   * (an appeal is not on the post), the one count left to ask.
   */
  async fetchSmallTagStatus(
    tagName: string,
    counts: SmallTagCounts,
  ): Promise<TagCountMap> {
    const appealed = await this.fetchCountWithRetry(
      `${tagName} status:appealed`,
    );
    return {...counts.status, appealed};
  }

  /**
   * One `/counts/posts.json`, or `null` when the count cannot be had
   * (T-308). Never 0 for "unknown": through v9.11 a failed count came back
   * as 0 and was drawn and cached as a real one.
   *
   * - A search over the viewer's tag limit is not sent (it would be a 422).
   * - A `null` from the server and any other 4xx are not retried: Danbooru
   *   caches the `null` for 5 minutes, and a 4xx would come again.
   * - A 429, 5xx, timeout or network failure is retried once. The retry
   *   waits in the rate limiter's queue, behind its pause after a 429.
   *
   * @param tagQuery Unencoded tag query string (e.g. `"foo has:commentary"`).
   */
  async fetchCountWithRetry(tagQuery: string): Promise<number | null> {
    if (!fitsViewerTagLimit(tagQuery)) {
      log.debug('Count over the viewer tag limit, not asked', {tagQuery});
      return null;
    }
    try {
      return await fetchRemoteCount(this.rateLimiter, tagQuery);
    } catch (first) {
      if (
        first instanceof CountUnavailableError ||
        classifySyncFetchError(first) === 'fatal'
      ) {
        log.warn('Count lost', {tagQuery, error: first});
        return null;
      }
    }
    try {
      return await fetchRemoteCount(this.rateLimiter, tagQuery);
    } catch (second) {
      log.warn('Count lost after a retry', {tagQuery, error: second});
      return null;
    }
  }

  /**
   * Commentary counts of a tag: `total` (has commentary), `translated` and
   * `requested`; the chart's Untagged is total − translated − requested. A
   * count that could not be had is `null` (T-308).
   *
   * The two breakdowns search three tags, over an anonymous viewer's two.
   * Without them `total` alone shows nothing, so for such a viewer none of
   * the three is asked and the pie shows locked.
   */
  async fetchCommentaryCounts(tagName: string): Promise<TagCountMap> {
    const queries = commentaryCountQueries(tagName);
    const keys = Object.keys(queries);
    if (lockedCountKeys(queries).size > 0) {
      return Object.fromEntries(keys.map(k => [k, null]));
    }
    const counts = await Promise.all(
      keys.map(k => this.fetchCountWithRetry(queries[k][0])),
    );
    return Object.fromEntries(keys.map((k, i) => [k, counts[i]]));
  }

  /**
   * Translation counts of a tag: `translated`, `requested` and `untagged`,
   * the last by the same inclusion–exclusion as the user side
   * (max(0, t − a − b − c + ab + ac)). A count that could not be had is
   * `null`, and so is `untagged` when any of its six terms is (T-308).
   *
   * Four of the six terms search three tags, over an anonymous viewer's
   * two; for such a viewer none of the six is asked and Untagged shows
   * locked, while Translated and Requested (two tags each) are counted.
   */
  async fetchTranslationCounts(tagName: string): Promise<TagCountMap> {
    const queries = translationCountQueries(tagName);
    const untaggedLocked = lockedCountKeys(queries).has('untagged');
    const [translated, requested, terms] = await Promise.all([
      this.fetchCountWithRetry(queries.translated[0]),
      this.fetchCountWithRetry(queries.requested[0]),
      untaggedLocked
        ? null
        : Promise.all(queries.untagged.map(q => this.fetchCountWithRetry(q))),
    ]);
    let untagged: number | null = null;
    if (terms && terms.every((n): n is number => n !== null)) {
      const [t, a, b, c, ab, ac] = terms;
      untagged = computeUntaggedTranslation({t, a, b, c, ab, ac});
    }
    return {translated, requested, untagged};
  }

  /**
   * Posts per value of one report group (`search[group]`) over the tag's
   * whole life (`from` to today). One request through the reports lane
   * instead of one count per value (T-306). Throws on any failure, so the
   * caller can fall back to the counts.
   */
  private async fetchReportGroups(
    tagName: string,
    group: 'rating' | 'is_deleted',
    from: string,
  ): Promise<Map<string, number>> {
    const params = new URLSearchParams({
      'search[tags]': tagName,
      'search[group]': group,
      'search[from]': from,
      'search[to]': defaultReportTo(),
    });
    const resp = await this.rateLimiter.fetch(
      `/reports/posts.json?${params.toString()}`,
      {headers: {Accept: 'application/json'}},
    );
    if (!resp.ok) throw new ReportStatusError(resp.status);
    return parseGroupReport(await resp.json(), group);
  }

  /**
   * Fetches post counts for each status (active, deleted, etc.).
   *
   * Deleted and active come from one `is_deleted` report (T-306): active is
   * Danbooru's own definition, not deleted, pending or flagged
   * (`Post.active`), and a post that is pending or flagged is never deleted
   * (deleting clears both) — so active = not deleted − pending − flagged.
   * Pending, flagged, appealed and banned stay counts. When the report
   * fails, deleted and active are counted as before, and so they are for a
   * logged-out viewer, who is not sent the report (it needs a login). A
   * count that could not be had is `null`, and so is active when pending
   * or flagged is (T-308).
   *
   * @param {string} tagName - The tag to analyze.
   * @return {Promise<Object>} - Map of status strings to counts.
   */
  async fetchStatusCounts(tagName: string): Promise<TagCountMap> {
    const deletedGroups = isAnonymousViewer()
      ? Promise.resolve(null)
      : this.fetchReportGroups(
          tagName,
          'is_deleted',
          MONTHLY_REPORT_FROM,
        ).catch((e: unknown) => {
          log.warn('Deleted report failed, counting statuses', {error: e});
          return null;
        });
    const counted = ['appealed', 'banned', 'flagged', 'pending'] as const;
    const [groups, ...counts] = await Promise.all([
      deletedGroups,
      ...counted.map(s => this.fetchCountWithRetry(`${tagName} status:${s}`)),
    ]);
    const [appealed, banned, flagged, pending] = counts;
    let deleted: number | null;
    let active: number | null;
    if (groups) {
      deleted = groups.get('true') ?? 0;
      active =
        pending === null || flagged === null
          ? null
          : Math.max(0, (groups.get('false') ?? 0) - pending - flagged);
    } else {
      // Only the two the report was for; the other four are in hand.
      [deleted, active] = await Promise.all([
        this.fetchCountWithRetry(`${tagName} status:deleted`),
        this.fetchCountWithRetry(`${tagName} status:active`),
      ]);
    }
    return {active, appealed, banned, deleted, flagged, pending};
  }

  /**
   * Fetches post counts for all ratings (g, s, q, e) for a tag, from one
   * `rating` report (T-306); counted one rating at a time if it fails, and
   * for a logged-out viewer, who is not sent the report (it needs a login).
   * @param {string} tagName The tag name.
   * @param {?string} startDate Optional start date (YYYY-MM-DD) to optimize query.
   * @return {Promise<!Object<string, number>>} Map of rating characters to counts.
   */
  async fetchRatingCounts(
    tagName: string,
    startDate: string | null = null,
  ): Promise<TagCountMap> {
    if (isAnonymousViewer()) return this.countRatings(tagName, startDate);
    try {
      const groups = await this.fetchReportGroups(
        tagName,
        'rating',
        startDate ?? MONTHLY_REPORT_FROM,
      );
      // A rating without posts has no row in the report.
      return Object.fromEntries(
        ['g', 's', 'q', 'e'].map(r => [r, groups.get(r) ?? 0]),
      );
    } catch (e) {
      log.warn('Rating report failed, counting each rating', {error: e});
    }
    return this.countRatings(tagName, startDate);
  }

  /**
   * {@link fetchRatingCounts} with one count per rating (the fallback). A
   * rating that could not be counted is `null` (T-308).
   */
  private async countRatings(
    tagName: string,
    startDate: string | null,
  ): Promise<TagCountMap> {
    const ratings = ['g', 's', 'q', 'e'];
    const counts = await Promise.all(
      ratings.map(rating => {
        let tagQuery = `${tagName} rating:${rating}`;
        if (startDate) {
          tagQuery += ` date:>=${startDate}`;
        }
        return this.fetchCountWithRetry(tagQuery);
      }),
    );
    return Object.fromEntries(ratings.map((r, i) => [r, counts[i]]));
  }

  /**
   * The copyright or character distribution of a tag, approximated from
   * `/related_tag.json` frequencies (× the tag's post count). No counts are
   * sent here: the exact values are fetched by {@link fetchExactRelatedCounts}
   * only when the user opens that pie's tab (T-307).
   */
  async fetchRelatedTagDistribution(
    tagName: string,
    categoryId: number,
    totalTagCount: number,
  ): Promise<Record<string, number> | null> {
    const catName = categoryId === 3 ? 'Copyright' : 'Character';

    // 1. Fetch Related Tags
    const relatedUrl = `/related_tag.json?commit=Search&search[category]=${categoryId}&search[order]=Frequency&search[query]=${encodeURIComponent(tagName)}`;

    try {
      const resp: DanbooruRelatedTagResponse = await this.rateLimiter
        .fetch(relatedUrl)
        .then((r: Response) => r.json());
      if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
        return null;

      const tags: DanbooruRelatedTag[] = resp.related_tags;

      // Limit to top 20 candidates for performance
      const candidates: DanbooruRelatedTag[] = tags.slice(0, 20);

      // 2. Filter Top-Level via a SINGLE batched implications lookup
      //    (previously 20 serial-rate-limited calls). Session + 180d
      //    persistent cache make this ~free after warmup.
      const flags = await this.getTopLevelFlags(
        candidates.map(c => c.tag.name),
      );
      const filtered = candidates.filter(
        item => flags.get(item.tag.name) === true,
      );

      // 3. Build approximate distribution from frequency × totalCount.
      //    No per-combination /counts/posts.json queries here.
      return distributionToCountMap(
        buildDistributionApprox(filtered, totalTagCount),
      );
    } catch (e) {
      log.warn(`Failed to fetch ${catName} distribution`, {error: e});
      return null;
    }
  }

  /**
   * Exact counts for a related-tag pie, one `/counts/posts.json` per slice
   * (`<tag> <related tag>`, up to 10). Run when the pie's tab is opened,
   * not with every analysis (T-307). A slice whose count fails keeps its
   * approximation and makes the result incomplete, so the caller can try
   * again later. The "others" slice is an estimate by nature and passes
   * through.
   */
  async fetchExactRelatedCounts(
    tagName: string,
    approx: Record<string, number>,
  ): Promise<{counts: Record<string, number>; complete: boolean}> {
    const counts: Record<string, number> = {...approx};
    let complete = true;
    await Promise.all(
      Object.keys(approx)
        .filter(key => key !== 'others')
        .map(async key => {
          // Retried once like the other counts; a lost one keeps its
          // approximation and leaves the pie unmarked, to be asked again.
          const exact = await this.fetchCountWithRetry(`${tagName} ${key}`);
          if (exact === null) complete = false;
          else counts[key] = exact;
        }),
    );
    return {counts, complete};
  }

  /**
   * Merges `patch` into this tag's cached report without touching its age,
   * so a later refinement (exact related counts, T-307) outlives the page.
   * Nothing is written when there is no current report (one whose history
   * counts the account's months, {@link hasAccountHistory}): a run that was
   * not saved, e.g. a partial history, stays unsaved.
   */
  async patchCachedReport(patch: Partial<TagAnalyticsMeta>): Promise<void> {
    if (!this.db?.tag_analytics) return;
    try {
      const record = await this.db.tag_analytics.get(this.tagName);
      if (!record || !hasAccountHistory(record.data)) return;
      await this.db.tag_analytics.put({
        ...record,
        data: {...record.data, ...patch},
      });
    } catch (e) {
      log.warn('Cache patch failed', {error: e});
    }
  }

  async fetchMilestonesDelta(
    tagName: string,
    currentTotal: number,
    cachedMilestones: MilestoneEntry[],
    fullHistory: HistoryEntry[],
  ): Promise<MilestoneEntry[]> {
    const allTargets = this.getMilestoneTargets(currentTotal);
    const existingTargets = new Set(cachedMilestones.map(m => m.milestone));
    const missingTargets = allTargets.filter(t => !existingTargets.has(t));

    if (missingTargets.length === 0) return [];

    return this.fetchMilestones(tagName, fullHistory, missingTargets);
  }

  mergeMilestones<T extends {milestone: number}>(
    oldMilestones: T[],
    newMilestones: T[] | null,
  ): T[] {
    if (!newMilestones || newMilestones.length === 0) return oldMilestones;
    // Sort by milestone number
    return [...oldMilestones, ...newMilestones].sort(
      (a, b) => a.milestone - b.milestone,
    );
  }

  async fetchLatestPost(tagName: string): Promise<DanbooruPost | null> {
    // Query for the single latest post
    const url = `/posts.json?tags=${encodeURIComponent(tagName)}&limit=1&only=id,created_at,media_asset[variants],uploader_id,rating,preview_file_url`;
    try {
      const posts = await this.rateLimiter
        .fetch(url)
        .then((r: Response) => r.json());
      return posts && posts.length > 0 ? posts[0] : null;
    } catch (e) {
      log.warn('Failed to fetch latest post', {error: e});
      return null;
    }
  }

  /**
   * The tag's most frequent artists, estimated from one `/related_tag.json`
   * (category 1, by frequency). `null` when Danbooru did not answer.
   */
  async fetchTopArtists(
    tagName: string,
    totalTagCount: number,
  ): Promise<Record<string, number> | null> {
    const url = `/related_tag.json?commit=Search&search[category]=1&search[order]=Frequency&search[query]=${encodeURIComponent(tagName)}`;
    try {
      const resp: DanbooruRelatedTagResponse = await this.rateLimiter
        .fetch(url)
        .then((r: Response) => r.json());
      if (!resp || !Array.isArray(resp.related_tags)) return null;
      return topArtistsApprox(
        resp.related_tags.filter(c => c.tag.name !== tagName),
        totalTagCount,
      );
    } catch (e) {
      log.warn('Failed to fetch top artists', {error: e});
      return null;
    }
  }

  /**
   * One post for the Popular Posts card ({@link popularPostQuery}), or
   * `null` when there is none. Throws when the request failed (a network
   * error, an HTTP error, a reply that is not a list), so that a failure
   * is not read as a tag without such a post.
   */
  async fetchPopularPost(
    tagName: string,
    mode: PopularPostMode,
    rating: PopularPostRating,
  ): Promise<DanbooruPost | null> {
    const tags = popularPostQuery(tagName, mode, rating);
    const url = `/posts.json?tags=${encodeURIComponent(tags)}&limit=1&only=id,created_at,media_asset[variants],rating,score,fav_count,preview_file_url,tag_string_artist,tag_string_copyright,tag_string_character`;
    try {
      const resp = await this.rateLimiter.fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const posts: unknown = await resp.json();
      if (!Array.isArray(posts)) throw new Error('The reply is not a list');
      return posts.length > 0 ? (posts[0] as DanbooruPost) : null;
    } catch (e) {
      log.warn('Failed to fetch a popular post', {error: e, mode});
      throw e;
    }
  }

  async fetchNewPostCount(tagName: string): Promise<number> {
    try {
      return await fetchRemoteCount(this.rateLimiter, `${tagName} age:..1d`);
    } catch (e) {
      log.warn('Failed to fetch new post count', {error: e});
      return 0;
    }
  }

  async fetchTrendingPost(
    tagName: string,
    isNSFW: boolean = false,
  ): Promise<DanbooruPost | null> {
    // Query for the most popular SFW (or NSFW) post in the last 3 days
    // age:..3d, order:score, rating:g (or is:nsfw)
    const ratingQuery = isNSFW ? 'is:nsfw' : 'is:sfw';
    const url = `/posts.json?tags=${encodeURIComponent(tagName)}+age:..3d+order:score+${ratingQuery}&limit=1&only=id,created_at,media_asset[variants],uploader_id,rating,score,preview_file_url`;
    try {
      const posts = await this.rateLimiter
        .fetch(url)
        .then((r: Response) => r.json());
      return posts && posts.length > 0 ? posts[0] : null;
    } catch (e) {
      log.warn('Failed to fetch trending post', {error: e});
      return null;
    }
  }

  // --- Helper Methods for Rankings ---

  calculateLocalStats(
    posts: Array<Pick<DanbooruPost, 'rating' | 'uploader_id' | 'approver_id'>>,
  ): LocalStats {
    const ratingCounts: Record<string, number> = {g: 0, s: 0, q: 0, e: 0};
    const uploaders: Record<string, number> = {};
    const approvers: Record<string, number> = {};

    posts.forEach(p => {
      // Rating
      if (ratingCounts[p.rating] !== undefined) ratingCounts[p.rating]++;

      // Uploader
      if (p.uploader_id) {
        uploaders[p.uploader_id] = (uploaders[p.uploader_id] || 0) + 1;
      }

      // Approver
      if (p.approver_id) {
        approvers[p.approver_id] = (approvers[p.approver_id] || 0) + 1;
      }
    });

    // Sort Rankings
    const sortMap = (map: Record<string, number>) =>
      Object.entries(map)
        .sort((a, b) => (b[1] as number) - (a[1] as number)) // Descending count
        .slice(0, 100) // Top 100
        .map(([id, count], index) => ({id, count, rank: index + 1}));

    return {
      ratingCounts,
      uploaderRanking: sortMap(uploaders),
      approverRanking: sortMap(approvers),
    };
  }

  /**
   * Top 10 uploaders or approvers of `tagName` between two dates, from
   * `/reports/posts.json` (`search[group]`, `search[group_limit]=10`;
   * `from` / `to` are `YYYY-MM-DD`, both included). The reply is a JSON
   * array of rows, one per user.
   *
   * Throws on a failed request, an HTTP error or a reply that is not an
   * array. It used to read the error body as the ranking and come back
   * empty, which then replaced the cached ranking (N-04).
   */
  async fetchReportRanking(
    tagName: string,
    group: 'uploader' | 'approver',
    from: string,
    to: string,
  ): Promise<ReportEntry[]> {
    const params = new URLSearchParams({
      'search[tags]': tagName,
      'search[group]': group,
      'search[mode]': 'table',
      'search[group_limit]': '10',
      commit: 'Search',
    });

    if (from) params.append('search[from]', from);
    if (to) params.append('search[to]', to);

    const url = `/reports/posts.json?${params.toString()}`;
    const resp = await this.rateLimiter.fetch(url, {
      headers: {Accept: 'application/json'},
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data: unknown = await resp.json();
    if (!Array.isArray(data)) throw new Error('Report reply is not a list');
    return data as ReportEntry[];
  }

  // -----------------------------------

  /**
   * The tag's monthly history (months of the account's time zone) from
   * Danbooru's reports, in up to three layers (PLAN.md 4.2, T-302):
   *
   * 1. One report for the whole range, 2005 to today. Most tags end here,
   *    with no monthly count cache involved.
   * 2. A report the server could not finish in time (5xx) is asked for
   *    again in halves, down to {@link REPORT_HISTORY_MIN_SPLIT_MONTHS}
   *    months and {@link REPORT_HISTORY_MAX_REQUESTS} requests in all. The
   *    finished months are then cached (`tag_monthly_counts`), and the
   *    next run starts after the cached months it can still trust
   *    (`isMonthlyCountValid`), so a heavy tag only asks for its recent
   *    part.
   * 3. When the reports cannot give the history (still timing out, an
   *    error reply, an unreadable body), one count per month from
   *    `startDate`, through {@link fetchMonthlyCounts}. A lost month there
   *    makes the result `partial`.
   *
   * A logged-out viewer gets nothing (`locked`, no request): reports need a
   * login, and one count per month of a tag this large is minutes of
   * requests.
   *
   * @param opts `startDate` (the tag's first post) bounds layer 3;
   *     `totalCount` feeds its drift guard.
   */
  async fetchMonthlyHistory(
    tagName: string,
    opts: {startDate?: Date | string; totalCount?: number} = {},
  ): Promise<MonthlyHistory> {
    if (isAnonymousViewer()) {
      log.debug('Logged out, monthly history not asked', {tag: tagName});
      return {history: [], layer: 0, partial: false, locked: true};
    }
    const now = new Date();
    const cached = await this.readCachedMonthPrefix(now);
    const state = {requests: 0, split: false, failed: false};
    try {
      const fetched = await this.fetchReportRange(
        tagName,
        cached.nextFrom,
        defaultReportTo(now),
        state,
      );
      if (state.split) await this.cacheClosedMonths(fetched, now);
      return {
        history: trimMonthlyCounts(
          mergeMonthlyCounts([cached.counts, fetched]),
          now,
        ),
        layer: state.split || cached.counts.size > 0 ? 2 : 1,
        partial: false,
        locked: false,
      };
    } catch (e) {
      log.warn('Monthly report failed, counting month by month', {
        tag: tagName,
        requests: state.requests,
        error: e,
      });
    }

    const counted = await this.fetchMonthlyCounts(
      tagName,
      opts.startDate ?? MONTHLY_REPORT_FROM,
      {isFullScan: true, totalCount: opts.totalCount},
    );
    return {
      history: [...counted],
      layer: 3,
      partial: !!counted.partial,
      locked: false,
    };
  }

  /**
   * The monthly report for `[from, to]`, halved and asked again while the
   * server times out (layer 2). Throws when a piece cannot be split any
   * further, the request budget is spent, or the reply is not a timeout;
   * the other pieces then send nothing more (`failed`).
   */
  private async fetchReportRange(
    tagName: string,
    from: string,
    to: string,
    state: {requests: number; split: boolean; failed: boolean},
  ): Promise<MonthlyCounts> {
    if (state.failed) throw new Error('Monthly report already failed');
    state.requests++;
    try {
      return await this.fetchMonthlyReport(tagName, from, to);
    } catch (e) {
      const split = isReportTimeout(e)
        ? splitReportRange(from, to, REPORT_HISTORY_MIN_SPLIT_MONTHS)
        : null;
      if (
        state.failed ||
        !split ||
        state.requests + 2 > REPORT_HISTORY_MAX_REQUESTS
      ) {
        state.failed = true;
        throw e;
      }
      state.split = true;
      log.debug('Monthly report timed out, splitting', {from, split, to});
      const halves = await Promise.all([
        this.fetchReportRange(tagName, from, split.firstTo, state),
        this.fetchReportRange(tagName, split.secondFrom, to, state),
      ]);
      return mergeMonthlyCounts(halves);
    }
  }

  /**
   * One monthly report. A 429 is asked again once: the reports lane of the
   * shared limiter holds the retry until Danbooru's bucket allows it.
   */
  private async fetchMonthlyReport(
    tagName: string,
    from: string,
    to: string,
  ): Promise<MonthlyCounts> {
    const url = buildMonthlyReportUrl(tagName, {from, to});
    const init = {headers: {Accept: 'application/json'}};
    let resp = await this.rateLimiter.fetch(url, init);
    if (resp.status === 429) resp = await this.rateLimiter.fetch(url, init);
    if (!resp.ok) throw new ReportStatusError(resp.status);
    return parseMonthlyReport(await resp.json());
  }

  /**
   * The cached months this tag's history can start from: the longest run
   * from {@link MONTHLY_REPORT_FROM} with every month still valid, and the
   * date to ask the report from after it. Only a layer-2 run writes such a
   * run (it caches from 2005 on); otherwise the cache gives nothing here
   * and the report starts in 2005.
   */
  private async readCachedMonthPrefix(
    now: Date,
  ): Promise<{counts: MonthlyCounts; nextFrom: string}> {
    const today = zonedDayString(now);
    const months = monthKeysBetween(MONTHLY_REPORT_FROM, today);
    const records = await this.readMonthlyCountsCache(months);
    const counts: MonthlyCounts = new Map();
    for (const month of months) {
      const r = records.get(month);
      if (!r || !isMonthlyCountValid(month, r.fetchedAt, now.getTime())) {
        return {counts, nextFrom: `${month}-01`};
      }
      counts.set(month, r.count);
    }
    // Unreachable in practice: the current month is never valid.
    return {counts, nextFrom: today};
  }

  /**
   * Caches the months of a split report that will not change any more
   * (two or more months back), leading empty months included, so the next
   * run can start after them.
   */
  private async cacheClosedMonths(
    counts: MonthlyCounts,
    now: Date,
  ): Promise<void> {
    const closed = [...counts]
      .filter(([month]) => computeMonthsDistance(month, now) >= 2)
      .map(([yearMonth, count]) => ({yearMonth, count}));
    await this.writeMonthlyCountsCache(closed);
  }

  /**
   * Fetches monthly post counts for the tag since the start date, one
   * count per month of the account's time zone. Layer 3 of {@link fetchMonthlyHistory}; months
   * whose count is lost read as 0 and mark the result `partial`.
   *
   * Cache-aware path: when the `tag_monthly_counts` table has entries for
   * months outside the Delta sync window (current + previous month), those
   * counts are reused subject to distance-based TTL. Freshly fetched months
   * are written back to the cache. On a full-range call, a 2% drift guard
   * compares cached sum to `opts.totalCount`; a 90-day forced rescan bypasses
   * cache entirely to recover from slow erosion the drift guard misses.
   *
   * @param tagName The tag name.
   * @param startDate The date to start fetching from.
   * @param opts Optional caching hints. `isFullScan` should be true only when
   *   the call covers the full historical range (enables forced-rescan and
   *   drift guard). `totalCount` enables the drift guard. `skipCache` forces
   *   a fresh network fetch for every month.
   */
  // T-26 baseline: complexity 31. Per-month distance-based TTL × cache hit
  // class × drift guard × fetch retry, all interleaved.
  // eslint-disable-next-line complexity
  async fetchMonthlyCounts(
    tagName: string,
    startDate: Date | string,
    opts: {
      totalCount?: number;
      isFullScan?: boolean;
      skipCache?: boolean;
    } = {},
  ): Promise<MonthlyCountsData> {
    // Months of the account's time zone, like the reports (layers 1-2) and
    // the small-tag path. Bare dates: Danbooru reads them as midnights in
    // that zone, and `a...b` excludes `b`.
    const now = new Date();
    const nowMs = now.getTime();
    // A `YYYY-MM-DD` string is a date already; an instant is placed in the
    // account's zone.
    const firstMonth =
      (typeof startDate === 'string' && DATE_ONLY.test(startDate)
        ? `${startDate.slice(0, 7)}-01`
        : accountMonthStartOf(
            startDate instanceof Date ? startDate.getTime() : startDate,
          )) ?? MONTHLY_REPORT_FROM;
    const currentMonth = `${zonedDayString(now).slice(0, 7)}-01`;

    // Example full range: 2005 to 2026 = 21 years * 12 = 252 requests.
    // The cache layer below lets revisits reuse most of that work.
    type Task = {dateStr: string; yearMonth: string; queryDate: string};
    const tasks: Task[] = [];
    for (
      let dateStr = firstMonth;
      dateStr <= currentMonth;
      dateStr = nextMonthStart(dateStr)
    ) {
      // The current month ends now: posts added during the fetch stay out.
      const rangeEnd =
        dateStr === currentMonth ? now.toISOString() : nextMonthStart(dateStr);
      tasks.push({
        dateStr,
        yearMonth: dateStr.slice(0, 7),
        queryDate: `${dateStr}...${rangeEnd}`,
      });
    }

    // -------------------------------------------------------------------
    // Cache layer
    // -------------------------------------------------------------------
    const cacheEnabled =
      !opts.skipCache && this.db?.tag_monthly_counts !== undefined;

    // 90-day forced rescan — only meaningful on a full-range call. First
    // visits (lastScan === 0) also take this path so we always mark the
    // scan timestamp after a successful first fetch.
    let forcedFullScan = false;
    if (cacheEnabled && opts.isFullScan) {
      const lastScan = await this.getLastFullScanAt();
      if (lastScan === 0 || nowMs - lastScan > MONTHLY_CACHE_FULL_RESCAN_MS) {
        forcedFullScan = true;
        log.debug('Monthly cache: forced full rescan', {
          tag: tagName,
          lastScan,
          ageDays:
            lastScan === 0
              ? null
              : Math.round((nowMs - lastScan) / CACHE_DAY_MS),
        });
      }
    }

    // Read cache (unless forced-rescan / cache disabled)
    let cached = new Map<string, MonthlyCountRecord>();
    if (cacheEnabled && !forcedFullScan) {
      cached = await this.readMonthlyCountsCache(tasks.map(t => t.yearMonth));

      // Drift guard — only runs on full-range call with near-complete cache.
      // Compares cached sum to remote totalCount; > 2% drift invalidates.
      if (
        opts.isFullScan &&
        opts.totalCount !== undefined &&
        opts.totalCount > 0 &&
        tasks.length > 0 &&
        cached.size / tasks.length > 0.95
      ) {
        let cachedSum = 0;
        cached.forEach(r => {
          cachedSum += r.count;
        });
        const drift = Math.abs(cachedSum - opts.totalCount) / opts.totalCount;
        if (drift > MONTHLY_CACHE_DRIFT_THRESHOLD) {
          log.warn('Monthly cache drift detected, invalidating', {
            tag: tagName,
            cachedSum,
            totalCount: opts.totalCount,
            drift,
          });
          await this.invalidateMonthlyCountsCache();
          cached = new Map();
          forcedFullScan = true;
        }
      }
    }

    // Split tasks into cache-hit and needs-fetch
    const cachedResults: HistoryEntry[] = [];
    const fetchTasks: Task[] = [];
    for (const task of tasks) {
      const entry = forcedFullScan ? undefined : cached.get(task.yearMonth);
      if (
        entry &&
        isMonthlyCountValid(task.yearMonth, entry.fetchedAt, nowMs)
      ) {
        cachedResults.push({
          date: task.dateStr,
          count: entry.count,
          cumulative: 0,
        });
      } else {
        fetchTasks.push(task);
      }
    }

    // -------------------------------------------------------------------
    // Network fetch for missing/expired months
    // -------------------------------------------------------------------
    const fetchedResults = await Promise.all(
      fetchTasks.map(task =>
        fetchRemoteCount(
          this.rateLimiter,
          `${tagName} status:any date:${task.queryDate}`,
        )
          .then(count => ({
            date: task.dateStr,
            yearMonth: task.yearMonth,
            count,
            ok: true as const,
          }))
          .catch((e: unknown) => {
            log.warn(`Failed month ${task.dateStr}`, {error: e});
            return {
              date: task.dateStr,
              yearMonth: task.yearMonth,
              count: 0,
              ok: false as const,
            };
          }),
      ),
    );

    // -------------------------------------------------------------------
    // Write fetched results back to cache (only successful fetches)
    // -------------------------------------------------------------------
    if (cacheEnabled) {
      const toWrite = fetchedResults
        .filter(r => r.ok)
        .map(r => ({yearMonth: r.yearMonth, count: r.count}));
      if (toWrite.length > 0) {
        await this.writeMonthlyCountsCache(toWrite);
      }
    }

    // -------------------------------------------------------------------
    // Persist last-full-scan marker when this was a forced full scan AND
    // every task actually went to the network successfully. Partial failures
    // mean we can't vouch for the cache's completeness, so we skip the mark.
    // -------------------------------------------------------------------
    if (
      cacheEnabled &&
      forcedFullScan &&
      fetchTasks.length === tasks.length &&
      fetchedResults.every(r => r.ok)
    ) {
      await this.persistFullScanMarker(nowMs);
    }

    // -------------------------------------------------------------------
    // Combine cached + fetched, sort chronologically, compute cumulative
    // -------------------------------------------------------------------
    const combined: HistoryEntry[] = [
      ...cachedResults,
      ...fetchedResults.map(r => ({
        date: r.date,
        count: r.count,
        cumulative: 0,
      })),
    ];
    combined.sort((a, b) => a.date.localeCompare(b.date));

    let cumulative = 0;
    for (const item of combined) {
      cumulative += item.count;
      item.cumulative = cumulative;
    }

    const monthlyData: MonthlyCountsData = combined;
    // A lost month reads as 0 above; the caller must not cache this history.
    if (fetchedResults.some(r => !r.ok)) monthlyData.partial = true;
    return monthlyData;
  }

  /**
   * Reads the last full-scan timestamp from the tag_analytics record.
   * Returns 0 if the record does not exist or the field is absent.
   */
  private async getLastFullScanAt(): Promise<number> {
    if (!this.db?.tag_analytics) return 0;
    try {
      const record = await this.db.tag_analytics.get(this.tagName);
      return record?.lastFullScanAt ?? 0;
    } catch (e) {
      log.warn('Failed to read lastFullScanAt', {error: e});
      return 0;
    }
  }

  /**
   * Finds the milestone posts (the 1st, 100th, 1000th, … post of the tag)
   * from the monthly history: each target's month from the running total,
   * then the post at its place in that month ({@link milestoneLookup}).
   * Three lookups at a time; the shared rate limiter paces them.
   *
   * @param tagName The tag name.
   * @param monthlyData The history, oldest month first.
   * @param targets The milestone targets (e.g., [1, 100, 1000]).
   * @return The milestones found; a target whose post could not be fetched
   *     is left out.
   */
  async fetchMilestones(
    tagName: string,
    monthlyData: HistoryEntry[],
    targets: number[],
  ): Promise<MilestoneEntry[]> {
    if (!monthlyData || monthlyData.length === 0) return [];

    const lookups = [...targets]
      .sort((a, b) => a - b)
      .map(target => milestoneLookup(tagName, monthlyData, target))
      .filter((l): l is MilestoneLookup => l !== null);

    const found: Array<MilestoneEntry | null> = new Array(lookups.length);
    let next = 0;
    const worker = async () => {
      while (next < lookups.length) {
        const i = next++;
        found[i] = await this.fetchMilestonePost(lookups[i]);
      }
    };
    await Promise.all(
      Array.from(
        {length: Math.min(MILESTONE_CONCURRENCY, lookups.length)},
        worker,
      ),
    );
    const milestones = found.filter((m): m is MilestoneEntry => m !== null);

    // Batch Fetch Uploaders for Milestones
    await this.backfillUploaderNames(milestones);

    return milestones;
  }

  /** One milestone post, or null when it could not be fetched. */
  private async fetchMilestonePost(
    lookup: MilestoneLookup,
  ): Promise<MilestoneEntry | null> {
    const params = new URLSearchParams({
      tags: lookup.query,
      limit: String(lookup.limit),
      page: String(lookup.page),
      only: 'id,created_at,uploader_id,uploader_name,media_asset[variants],rating,preview_file_url',
    });
    try {
      const resp = await this.rateLimiter.fetch(
        `/posts.json?${params.toString()}`,
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const posts: unknown = await resp.json();
      const post = Array.isArray(posts)
        ? (posts[lookup.index] as DanbooruPost | undefined)
        : undefined;
      if (!post) {
        log.warn(`Milestone ${lookup.milestone} post not found`, {
          index: lookup.index,
          page: lookup.page,
          postsLen: Array.isArray(posts) ? posts.length : 0,
        });
        return null;
      }
      return {milestone: lookup.milestone, post} as MilestoneEntry;
    } catch (e) {
      log.warn(`Failed milestone ${lookup.milestone}`, {error: e});
      return null;
    }
  }

  /**
   * Backfills uploader and approver names for a list of items (posts or milestones).
   * @param {!Array<Object>} items The items to process.
   * @return {Promise<!Array<Object>>} The items with names attached.
   */
  async backfillUploaderNames(
    items: Array<DanbooruPost | MilestoneEntry>,
  ): Promise<Array<DanbooruPost | MilestoneEntry>> {
    const userIds = new Set<number | string>();
    items.forEach(item => {
      const p = ('post' in item ? item.post : item) as DanbooruPost; // Handle both raw post and { milestone, post } wrapper
      if (p.uploader_id) userIds.add(p.uploader_id);
      if (p.approver_id) userIds.add(p.approver_id);
    });

    if (userIds.size > 0) {
      const userMap = await this.fetchUserMap(
        Array.from(userIds) as (string | number)[],
      );

      // Store in instance map for rankings
      userMap.forEach((uObj, id) => {
        this.userNames[id] = uObj;
      });

      // Backfill names & levels
      items.forEach(item => {
        const p = ('post' in item ? item.post : item) as DanbooruPost;
        const uId = String(p.uploader_id);
        if (p.uploader_id && userMap.has(uId)) {
          const u = userMap.get(uId)!;
          p.uploader_name = u.name;
          p.uploader_level = u.level;
        }
        const aId = String(p.approver_id);
        if (p.approver_id && userMap.has(aId)) {
          const a = userMap.get(aId)!;
          p.approver_name = a.name;
          p.approver_level = a.level;
        }
      });
    }
    return items;
  }

  /**
   * Fetches a map of user IDs to user objects (name, level).
   * Batches requests to avoid rate limits.
   * @param {!Array<string|number>} userIds List of user IDs.
   * @return {Promise<!Map<string, {name: string, level: string}>>} Map of ID to user info.
   */
  async fetchUserMap(
    userIds: (string | number)[],
  ): Promise<Map<string, UserEntry>> {
    const userMap = new Map<string, UserEntry>();
    if (!userIds || userIds.length === 0) return userMap;

    const uniqueIds = Array.from(new Set(userIds));
    const batchSize = 20;
    const userBatches = [];

    for (let i = 0; i < uniqueIds.length; i += batchSize) {
      userBatches.push(uniqueIds.slice(i, i + batchSize));
    }

    const userPromises = userBatches.map(batch => {
      const params = new URLSearchParams({
        'search[id]': batch.join(','),
        only: 'id,name,level_string',
      });
      const url = `/users.json?${params.toString()}`;
      return this.rateLimiter
        .fetch(url)
        .then((r: Response) => r.json())
        .then((users: DanbooruUser[]) => {
          if (Array.isArray(users)) {
            users.forEach((u: DanbooruUser) =>
              userMap.set(String(u.id), {name: u.name, level: u.level_string}),
            );
          }
        })
        .catch((e: unknown) =>
          log.warn('Failed to fetch user batch', {error: e}),
        );
    });

    await Promise.all(userPromises);
    return userMap;
  }

  /**
   * The users of a report's names. A report writes a name with spaces for
   * its underscores (`User#pretty_name`), so the names are asked with
   * underscores, a hundred a request (`search[name_comma]`, exact, case
   * included). One it does not find (a name with two underscores in a row,
   * which the report writes as one space, or a request that failed) is
   * asked alone, `search[name]`, which ignores the case. Through v9.13 each
   * name was a request: 30 to 40 for a first analysis, half its time.
   * @param {!Array<string>} userNames List of user names.
   * @return {Promise<!Map<string, {id: number, name: string, level: string}>>} Map of name to user info.
   */
  async fetchUserMapByNames(
    userNames: string[],
  ): Promise<Map<string, UserEntryWithId>> {
    const userMap = new Map<string, UserEntryWithId>(); // Key: Name, Value: { id, name, level }
    const names = [...new Set(userNames ?? [])];
    const keep = (asked: string, u: DanbooruUser): void => {
      const entry = {id: u.id, name: u.name, level: u.level_string};
      userMap.set(asked, entry);
      userMap.set(u.name, entry);
    };

    const batches: string[][] = [];
    for (let i = 0; i < names.length; i += USER_NAMES_PER_REQUEST) {
      batches.push(names.slice(i, i + USER_NAMES_PER_REQUEST));
    }
    await Promise.all(
      batches.map(async batch => {
        const users = await this.searchUsers({
          'search[name_comma]': batch.map(accountName).join(','),
          limit: String(USER_NAMES_PER_REQUEST),
        });
        const byName = new Map(users.map(u => [u.name, u]));
        for (const name of batch) {
          const user = byName.get(accountName(name));
          if (user) keep(name, user);
        }
      }),
    );

    await Promise.all(
      names
        .filter(name => !userMap.has(name))
        .map(async name => {
          const [user] = await this.searchUsers({'search[name]': name});
          if (user) keep(name, user);
          else log.warn(`User not found by name: "${name}"`);
        }),
    );
    return userMap;
  }

  /** One `/users.json` search; empty when it failed. */
  private async searchUsers(
    search: Record<string, string>,
  ): Promise<DanbooruUser[]> {
    const params = new URLSearchParams({
      ...search,
      only: 'id,name,level_string',
    });
    try {
      const resp = await this.rateLimiter.fetch(`/users.json?${params}`);
      const users = await resp.json();
      return Array.isArray(users) ? users : [];
    } catch (e: unknown) {
      log.warn('Failed to fetch users', {search, error: e});
      return [];
    }
  }

  /**
   * Resolves uploader/approver names for the first 100 stats structure.
   * @param {!Object} stats The stats object containing rankings.
   * @return {Promise<!Object>} The updated stats object.
   */
  async resolveFirst100Names(stats: LocalStats): Promise<LocalStats> {
    const ids = new Set<string>();
    if (stats.uploaderRanking)
      stats.uploaderRanking.forEach((u: UserRanking) => ids.add(String(u.id)));
    if (stats.approverRanking)
      stats.approverRanking.forEach((u: UserRanking) => ids.add(String(u.id)));

    const userMap = await this.fetchUserMap(Array.from(ids));

    if (stats.uploaderRanking) {
      stats.uploaderRanking.forEach((u: UserRanking) => {
        const uid = String(u.id);
        if (userMap.has(uid)) {
          const uObj = userMap.get(uid)!;
          u.name = uObj.name;
          u.level = uObj.level;
        }
      });
    }
    if (stats.approverRanking) {
      stats.approverRanking.forEach((u: UserRanking) => {
        const uid = String(u.id);
        if (userMap.has(uid)) {
          const uObj = userMap.get(uid)!;
          u.name = uObj.name;
          u.level = uObj.level;
        }
      });
    }
    return stats;
  }

  /**
   * Calculates history data locally from an array of posts.
   * Useful for small tags where we have all posts.
   * @param {!Array<Object>} posts The list of posts.
   * @return {!Array<{date: string, count: number, cumulative: number}>} Calculated history.
   */
  calculateHistoryFromPosts(
    posts: Array<Pick<DanbooruPost, 'created_at'>> | null,
  ): HistoryEntry[] {
    if (!posts || posts.length === 0) return [];

    // Sort by date asc
    const sorted = [...posts].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );

    // Months of the account's time zone, as the reports count them.
    const counts: Record<string, number> = {}; // "YYYY-MM-01" -> count
    let firstMonth: string | null = null;
    sorted.forEach(p => {
      const month = accountMonthStartOf(p.created_at);
      if (!month) return;
      firstMonth ??= month;
      counts[month] = (counts[month] || 0) + 1;
    });
    if (!firstMonth) return [];

    const currentMonth = `${zonedDayString(new Date()).slice(0, 7)}-01`;
    const history: HistoryEntry[] = [];
    let cumulative = 0;
    for (
      let month: string = firstMonth;
      month <= currentMonth;
      month = nextMonthStart(month)
    ) {
      const count = counts[month] || 0;
      cumulative += count;
      history.push({date: month, count, cumulative});
    }
    return history;
  }

  /**
   * Generates a list of target numbers for milestones (e.g., 1, 100, 1000).
   * @param {number} total The total number of posts.
   * @return {!Array<number>} Sorted list of milestone targets.
   */
  getMilestoneTargets(total: number): number[] {
    const milestones = new Set([1]);
    if (total >= 100) milestones.add(100);
    if (total >= 1000) milestones.add(1000);
    if (total >= 10000) milestones.add(10000);
    if (total >= 100000) milestones.add(100000);
    if (total >= 1000000) milestones.add(1000000);

    const step = this.getMilestoneStep(total);

    for (let i = step; i <= total; i += step) {
      milestones.add(i);
    }

    const res = Array.from(milestones).sort((a, b) => a - b);

    return res;
  }

  /**
   * Returns the milestone step interval used for a given total. Mirrors the
   * thresholds in `getMilestoneTargets`. Pure helper, kept separate so the
   * "next milestone" placeholder card can compute the upcoming target without
   * regenerating the whole sequence.
   */
  getMilestoneStep(total: number): number {
    if (total < 2500) return 100;
    if (total < 5000) return 250;
    if (total < 10000) return 500;
    if (total < 25000) return 1000;
    if (total < 50000) return 2500;
    if (total < 100000) return 5000;
    if (total < 250000) return 10000;
    if (total < 500000) return 25000;
    if (total < 1000000) return 50000;
    if (total < 2500000) return 100000;
    if (total < 5000000) return 250000;
    return 500000;
  }

  /**
   * Computes the next (un-reached) milestone target above `total`. Returns
   * a value strictly greater than `total`, picked from the union of base
   * milestones (1, 100, 1000, ...) and the step sequence.
   */
  getNextMilestoneTarget(total: number): number {
    if (total < 1) return 1;
    if (total < 100) return 100;
    if (total < 1000) {
      // Step is 100 in this range; next multiple of 100 above total
      return Math.floor(total / 100) * 100 + 100;
    }
    const step = this.getMilestoneStep(total);
    const nextStep = Math.floor(total / step) * step + step;

    // Also consider the next "round base" milestone (10k / 100k / 1M) so we
    // don't skip past a notable number just because it isn't a step boundary.
    const bases = [10000, 100000, 1000000, 10000000];
    let next = nextStep;
    for (const b of bases) {
      if (b > total && b < next) next = b;
    }
    return next;
  }

  async fetchRankingsAndResolve(
    tagName: string,
    dateStr1Y: string,
    dateStrTomorrow: string,
    measure: <T>(label: string, promise: Promise<T>) => Promise<T>,
  ): Promise<RankingResult> {
    // 1. Fetch all rankings in parallel (the reports lane paces them). A
    // failed report is listed in `failed`, never passed off as empty; so
    // is every report for a logged-out viewer, who is not sent them
    // (reports need a login).
    const failed: RankingSlot[] = [];
    const loggedOut = isAnonymousViewer();
    const report = (
      slot: RankingSlot,
      label: string,
      group: 'uploader' | 'approver',
      from: string,
    ): Promise<ReportEntry[]> => {
      if (loggedOut) {
        failed.push(slot);
        return Promise.resolve([]);
      }
      return measure(
        label,
        this.fetchReportRanking(tagName, group, from, dateStrTomorrow),
      ).catch((e: unknown) => {
        log.warn(`Ranking fetch failed (${slot})`, {error: e});
        failed.push(slot);
        return [];
      });
    };
    const [uAll, aAll, uYear, aYear] = await Promise.all([
      report('uploaderAll', 'Ranking (Uploader All)', 'uploader', '2005-01-01'),
      report('approverAll', 'Ranking (Approver All)', 'approver', '2005-01-01'),
      report('uploaderYear', 'Ranking (Uploader Year)', 'uploader', dateStr1Y),
      report('approverYear', 'Ranking (Approver Year)', 'approver', dateStr1Y),
    ]);

    // 2. Resolve Users Immediately
    // --- Collect All User IDs & Names for Batch Backfill ---
    const uRankingIds = new Set<string>();
    const uRankingNames = new Set<string>();
    const getKey = (r: ReportEntry) =>
      r.name || r.uploader || r.approver || r.user;
    const normalize = (n: string) => (n ? n.replace(/ /g, '_') : '');

    [uAll, uYear, aAll, aYear].forEach(report => {
      if (Array.isArray(report))
        report.forEach(r => {
          if (r.id) uRankingIds.add(String(r.id));
          else {
            const n = normalize(getKey(r) ?? '');
            if (n && n !== 'Unknown') uRankingNames.add(n);
          }
        });
    });

    // Fetch User Metadata (ID)
    if (uRankingIds.size > 0) {
      const userMap = await this.fetchUserMap(Array.from(uRankingIds));
      userMap.forEach((uObj, id) => {
        this.userNames[id] = uObj;
      });
    }

    // Fetch User Metadata (Name)
    if (uRankingNames.size > 0) {
      const nameMap = await this.fetchUserMapByNames(Array.from(uRankingNames));
      nameMap.forEach((uObj, name) => {
        this.userNames[name] = uObj; // Map Name -> Object
        if (uObj.id) this.userNames[String(uObj.id)] = uObj; // Map ID -> Object
      });
    }

    // Process Report Data to Rankings
    const processReport = (report: ReportEntry[]): UserRanking[] => {
      if (Array.isArray(report)) {
        return report.map((r: ReportEntry) => {
          const rawKey = getKey(r) || 'Unknown';
          const nName = normalize(rawKey);
          // Lookup by ID first, then by Name
          const u =
            (r.id ? this.userNames[String(r.id)] : null) ||
            this.userNames[nName];

          const level = u ? u.level : null;
          const finalName = u ? u.name : rawKey;
          const count = r.posts || r.count || r.post_count || 0;
          return {id: r.id ?? u?.id ?? 0, name: finalName, level, count};
        });
      }
      return [];
    };

    const result: RankingResult = {
      uploaderAll: processReport(uAll),
      approverAll: processReport(aAll),
      uploaderYear: processReport(uYear),
      approverYear: processReport(aYear),
    };
    if (failed.length > 0) {
      result.failed = RANKING_SLOTS.filter(s => failed.includes(s));
    }
    return result;
  }

  async fetchTagData(tagName: string): Promise<DanbooruTag | null> {
    const cached = this._tagDataMemo.get(tagName);
    if (cached && Date.now() - cached.ts < this._tagDataTTL) {
      return cached.value;
    }
    try {
      // use name_matches to find the exact tag
      const url = `/tags.json?search[name_matches]=${encodeURIComponent(tagName)}`;
      const resp = await this.rateLimiter
        .fetch(url)
        .then((r: Response) => r.json());

      let result: DanbooruTag | null = null;
      if (Array.isArray(resp) && resp.length > 0) {
        // Find exact match to be safe
        const exact = resp.find(t => t.name === tagName);
        result = exact || resp[0];
      }
      this._tagDataMemo.set(tagName, {value: result, ts: Date.now()});
      return result;
    } catch (e) {
      log.error('Tag fetch error', {error: e});
      return null;
    }
  }

  /**
   * Extracts the tag name from the current URL.
   * Supports Wiki pages and Artist pages.
   * @return {?string} The tag name or null if not found.
   */
  getTagNameFromUrl() {
    const path = window.location.pathname;
    // Format: /wiki_pages/TAG_NAME
    const match = path.match(/\/wiki_pages\/([^/]+)/);
    if (match) {
      return decodeURIComponent(match[1]);
    }
    return null;
  }
}
