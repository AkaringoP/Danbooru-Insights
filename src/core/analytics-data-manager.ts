import {CountUnavailableError, DataManager} from './data-manager';
import {
  afterCatchUpPage,
  startCatchUp,
  type CatchUpCursor,
  type CatchUpStep,
} from './change-catch-up';
import {
  createLocalDistributionCounter,
  type LocalDistributions,
} from './local-distributions';
import {
  LOCAL_PIES_FIELDS_VERSION,
  POST_FIELDS_VERSION,
  SOURCE_FIELDS_VERSION,
  SYNC_POST_FIELDS,
  TAG_FLAGS_FIELDS_VERSION,
  toPostRecord,
} from './post-record';
import {
  UNKNOWN_SOURCE,
  siteSearchTerms,
  tallySources,
  withUnknownSources,
} from './source-sites';
import {isSolo, shownPicture} from './character-picture';
import {bestPostFor, createBestPostPicker, type BestPosts} from './best-posts';
import {fitsViewerTagLimit, isAnonymousViewer} from './search-terms';
import {defaultReportTo} from './monthly-report';
import {loadTagRankCard, type TagRankCardData} from './tag-uploader-rank';
import {
  createBackgroundPicker,
  loadProfileCard,
  PROFILE_CARD_RULE,
  type CardCandidate,
  type ProfileCardData,
  type ProfileCardOptions,
} from './profile-card';
import {accountIanaZone} from './account-time-zone';
import {
  patchSyncMeta,
  readSyncMeta,
  responseServerTime,
  viewerTimeZone,
  lastUsedAt,
  type SyncMetaPatch,
} from './sync-meta';
import {zonedDateString} from './account-time-zone';
import {artistBreadth} from './glance-habits';
import type {ApiItem} from './data-manager';
import type {Database} from './database';
import type {RateLimitedFetch} from './rate-limiter';
import {perfLogger} from './perf-logger';
import {createLogger} from './logger';
import {
  bulkPutSafe,
  deleteUserData,
  evictOldestNonCurrentUser,
  requestPersistence,
  writeSafe,
} from './quota-manager';
import {syncLockHeld, withSyncLock} from './sync-lock';
import {getCountCacheTtlMs} from './settings';
import {
  applyGeneralTagCloudFilter,
  getGlobalTopGeneralTags,
  getGlobalTotalPosts,
  LIFT_THRESHOLD,
  USER_COUNT_FLOOR,
  type TagCloudFilterEntry,
} from './global-tag-stats';
import {applySubTagBreakdown, fetchSubTagsForParents} from './sub-tag-resolver';
import {
  charPoolSize,
  copyPoolSize,
  NOT_AN_ARTIST,
  selectTopKByCount,
} from './related-tag-rerank';
import {
  buildFavCopyItems,
  favCopyPoolIncomplete,
  type FavCopyPool,
} from './fav-copyright';
import {
  buildMintagVersionsUrl,
  buildPostVersionsUrl,
  buildPreviewPostUrls,
  buildUploaderTagCounts,
  classifyCommentType,
  classifyUploadType,
  filterUploadCoupledCommentary,
  isAbandonedByGap,
  mergeRecentActivity,
  toPostPreview,
} from './dashboard-preview';
import type {CommentarySegment, UploadMeta} from './dashboard-preview';
import {
  WINDOW_SIZE,
  buildRecentWindowUrl,
  danbooruPostToWindowPoint,
} from './profile-summary';
import {CONFIG, DAY_MS} from '../config';

const log = createLogger('Analytics');
const workerLog = createLogger('Analytics:Worker');

/**
 * How long `getTotalPostCount` reuses an in-flight/just-resolved lookup.
 * Sized to span one report click's fan-out (pre-check → sync → header →
 * distributions), not to act as a cache — see getTotalPostCount.
 */
const TOTAL_COUNT_MEMO_MS = 30_000;

/** The Artist pie's smallest candidate pool (`getArtistDistribution`). */
const ARTIST_MIN_POOL = 15;
/** Sites the Source pie names; the rest join Others. */
const SOURCE_PIE_SITES = 10;
/** Hears a pie's counts: how many are done, of how many. */
type CountProgress = (done: number, total: number) => void;

/**
 * A tick per count done, reported to `onProgress` (0 of `total` at once,
 * so a wait shows 0% before the first count returns).
 */
function countTicker(
  total: number,
  onProgress: CountProgress | undefined,
): () => void {
  let done = 0;
  onProgress?.(0, total);
  return () => onProgress?.(++done, total);
}

/** piestats keys of the Fav_Copy pie and the pool it was built from. */
const FAV_COPY_KEY = 'fav_copyright_dist';
const FAV_COPY_POOL_KEY = 'fav_copyright_pool';

/**
 * Identity used to match a distribution row across refreshes. Which field
 * carries the tag depends on the distribution: character/copyright/breasts
 * fill `tagName`, the hair ones fill `originalTag`, and the rest only have a
 * display `name`. Empty string means "no usable identity".
 */
function distributionItemKey(item: DistributionItem): string {
  return item.tagName || item.originalTag || item.name || '';
}
import {getBestThumbnailUrl, ordinal} from '../utils';
import {getTopLevelFlags, pruneImplicationCache} from './top-level-tags';
import {
  bestPostByYear,
  buildTasteKind,
  createYearTagCounter,
  tasteCandidates,
  type TasteTimeline,
  type YearTagCounts,
} from './taste-timeline';
import {
  buildSignatureKind,
  copyrightsOfCharacter,
  leadTag,
  pickSignaturePictures,
  createSignatureScan,
  signatureCandidates,
  signatureCounts,
  SIGNATURE_KINDS,
  type SignatureData,
  type SignatureTag,
  type SignatureRows,
} from './signature-tags';
import {
  buildUploaderType,
  uploaderTypeSample,
  type UploaderType,
} from './uploader-type';
import {
  classifySyncFetchError,
  SYNC_PAGE_MAX_ATTEMPTS,
  syncRetryDelayMs,
} from './fetch-retry';
import type {
  TargetUser,
  DistributionItem,
  ProfileSummaryInput,
  SyncMetaRecord,
  SyncProgress,
  ScatterDataPoint,
  TagCloudItem,
  CreatedTagItem,
  UserStatsRecord,
  PostRecord,
  DanbooruPost,
  DanbooruRelatedTag,
  DanbooruUserFeedback,
  PostPreview,
  ActivityType,
  ActivitySegment,
  ActivityDistribution,
  SourceTally,
  SyncOutcome,
  WindowPoint,
} from '../types';

/**
 * One activity-feed descriptor for
 * {@link AnalyticsDataManager.getActivityDistribution}: the endpoint and the
 * user search param, plus an optional extra search clause (e.g. `is_new`).
 */
interface ActivityDescriptor {
  type: ActivityType;
  endpoint: string;
  param: string;
  extra?: string;
}

/** Danbooru's four ratings, as a post's `rating` writes them. */
export type PostRating = 'g' | 's' | 'q' | 'e';
const POST_RATINGS: readonly PostRating[] = ['g', 's', 'q', 'e'];

/** One post for each rating: the Popular Posts card's three choices. */
export interface PostsByRating {
  g: DanbooruPost | null;
  s: DanbooruPost | null;
  q: DanbooruPost | null;
  e: DanbooruPost | null;
  /** Some request failed: a `null` may be a post that was not got. */
  failed?: boolean;
}

/** Summary statistics for a user's upload history. */
export interface SummaryStats {
  maxUploads: number;
  maxDate: string;
  firstUploadDate: Date | null;
  lastUploadDate: Date | null;
  count1Year: number;
  maxUploads1Year: number;
  maxDate1Year: string;
  maxStreak: number;
  maxStreakStart: string | null;
  maxStreakEnd: string | null;
  activeDays: number;
}

/** A milestone post entry. */
export interface MilestoneEntry {
  type: string;
  post: PostRecord;
  milestone: number;
}

/** Monthly upload count entry. */
export interface MonthlyStatEntry {
  date: string;
  count: number;
  label: string;
  /** The month's uploads by rating (a row of another rating is in none). */
  ratings: {g: number; s: number; q: number; e: number};
}

/** A user promotion event parsed from feedbacks. */
export interface PromotionEvent {
  date: Date;
  role: string;
  rawBody: string;
}

/** A user level change event parsed from mod_actions. */
export interface LevelChangeEvent {
  date: Date;
  fromLevel: string;
  toLevel: string;
  isPromotion: boolean;
}

/** A lightweight milestone entry for the timeline (date only, no thumbnail). */
export interface TimelineMilestone {
  index: number;
  date: Date;
}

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

// ============================================================
// Backfill failure tracking (Task 4 — backfill error recovery)
// ============================================================

/**
 * Persisted failure state for `backfillPostMetadata`. Stored in localStorage
 * under {@link backfillFailureStorageKey} so the cooldown survives page
 * reloads — without persistence, every dashboard open would retry a
 * persistently-failing backfill, hammering the API in an infinite loop.
 */
export interface BackfillFailureState {
  /** Unix ms of the most recent failed attempt. */
  lastAttemptAt: number;
  /** Number of consecutive failures since the last success. */
  failureCount: number;
}

/** After this many consecutive failures, the user enters cooldown. */
export const BACKFILL_FAILURE_THRESHOLD = 3;

/** Cooldown duration. After this, one retry is allowed. */
export const BACKFILL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** localStorage key for a user's persisted failure state. */
export function backfillFailureStorageKey(uploaderId: number): string {
  return `di_backfill_failure_${uploaderId}`;
}

/**
 * Pure cooldown decision. Returns true if the user has hit the failure
 * threshold AND the last attempt is still within the cooldown window.
 *
 * Exported as a standalone function (not a class method) so unit tests can
 * exercise the threshold/cooldown logic without instantiating the full
 * AnalyticsDataManager (Dexie + RateLimiter).
 */
export function isBackfillInCooldown(
  state: BackfillFailureState | null,
  now: number = Date.now(),
): boolean {
  if (!state) return false;
  return (
    state.failureCount >= BACKFILL_FAILURE_THRESHOLD &&
    now - state.lastAttemptAt < BACKFILL_COOLDOWN_MS
  );
}

/**
 * Pure increment. Returns the next failure state after recording one more
 * failure. Does not touch localStorage.
 */
export function recordFailure(
  prev: BackfillFailureState | null,
  now: number = Date.now(),
): BackfillFailureState {
  return {
    lastAttemptAt: now,
    failureCount: (prev?.failureCount ?? 0) + 1,
  };
}

/**
 * Whether an HTTP status code should count as a hard failure for cooldown
 * purposes. 429 is excluded because the rate-limiter already triggers a
 * global backoff for it — counting 429 as a failure would double-penalize
 * the user (rate-limiter cooldown + our cooldown), and the rate-limiter
 * cooldown is the right place to handle it.
 */
export function shouldCountHttpAsFailure(status: number): boolean {
  return status !== 429;
}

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
 * How long one scan's local distributions serve a dashboard load's pies
 * (T-406): the five callers run together, and a sync or backfill drops it.
 */
const LOCAL_DISTRIBUTIONS_MEMO_MS = 10_000;

/**
 * How long one scan of a user's rows serves the dashboard (T-501). An open
 * reads it for the summary, the scatter, the monthly chart and the local
 * pies within seconds; the limit bounds how long a write from elsewhere
 * (another tab's sync) could go unseen, and how long the memory is held.
 */
const ROW_SNAPSHOT_MEMO_MS = 60_000;

/** Piestats key of the post counts Signature Characters asked for. */
const SIGNATURE_SIZES_KEY = 'signature_sizes';
/** The same for Uploader Type, a key of its own: the two load together. */
const UPLOADER_TYPE_SIZES_KEY = 'uploader_type_sizes';
/** How long those post counts stand: a tag's size moves slowly. */
const SIGNATURE_SIZES_TTL_MS = 24 * 60 * 60 * 1000;
/** Tag names per `/tags.json` request (a URL of about 2 kB). */
const SIGNATURE_SIZE_BATCH = 80;

/** What the dashboard needs from one pass over a user's rows (T-501). */
interface RowSnapshot {
  /** One scatter point per row with a `created_at`, in the index's order. */
  points: ScatterDataPoint[];
  /**
   * Each point's `created_at` date part as stored (`YYYY-MM-DD`, in the
   * viewer's time zone at the sync), the summary's and monthly chart's key.
   */
  days: string[];
  /** Every row counted for the local pies; used only when they qualify. */
  local: LocalDistributions;
  /** The taste timeline's counts; used only when the local pies qualify. */
  years: YearTagCounts;
  /** The profile card's picture candidates; used only when they qualify. */
  candidates: CardCandidate[];
  /** The pies' pictures; used only when the rows can count the pie. */
  best: BestPosts;
  /** Each row's tags for Signature Characters; used only when the pies qualify. */
  signature: SignatureRows;
  /**
   * Posts per stored source host among those of the last 365 days (at the
   * scan), At a glance's "lately"; used only when the sources qualify.
   */
  recentSourceHosts: Map<string, number>;
}

/**
 * Which of the rows' best posts picture a pie's slices, by piestats key; the
 * Character pie's are picked apart ({@link CHARACTER_KEY}).
 */
const PICTURE_KINDS: Readonly<Record<string, keyof BestPosts | undefined>> = {
  copyright_dist: 'copyrights',
  artist_dist: 'artists',
  breasts_dist: 'flags',
  hair_length_dist: 'flags',
  hair_color_dist: 'flags',
};

const CHARACTER_KEY = 'character_dist';

/** Whether a saved slice's thumbnail is kept for the pie counted anew. */
function keepsThumb(prev: DistributionItem, aloneOnly: boolean): boolean {
  const byRule = prev.thumbRule === CHARACTER_PICTURE_RULE;
  return !!prev.thumb && !!prev.thumbPost && (byRule || !aloneOnly);
}

function copyThumb(item: DistributionItem, prev: DistributionItem): void {
  item.thumb = prev.thumb;
  item.thumbPost = prev.thumbPost;
  if (prev.thumbTerms) item.thumbTerms = prev.thumbTerms;
  if (prev.thumbRule) item.thumbRule = prev.thumbRule;
  if (prev.thumbAt) item.thumbAt = prev.thumbAt;
}

function dropThumb(item: DistributionItem): void {
  item.thumb = '';
  delete item.thumbPost;
  delete item.thumbTerms;
  delete item.thumbRule;
  delete item.thumbAt;
}

/**
 * A thumbnail picked from the synced rows is picked again after this long:
 * a better scored upload since, or a vote, changes which post it should be,
 * and the whole pie's lookup is one request. One found by a search per
 * slice (a pie the rows cannot count, Fav_Copy) is kept as it is.
 */
const THUMB_REPICK_MS = DAY_MS;

/** Whether a kept thumbnail is due to be picked again, at `now`. */
function thumbIsOld(item: DistributionItem, now: number): boolean {
  return !!item.thumb && now - (item.thumbAt ?? 0) > THUMB_REPICK_MS;
}

/**
 * Which rule picked a character slice's thumbnail, kept with it
 * (`DistributionItem.thumbRule`): one kept under another number is picked
 * again. Raise it when the rule changes. 1: the character alone, the fewest
 * character tags first, by the scores Danbooru answers with.
 */
const CHARACTER_PICTURE_RULE = 1;

/** Rows per read of a scan ({@link AnalyticsDataManager} `eachRowBatch`). */
const ROW_BATCH = 1000;

/** Gathers a {@link RowSnapshot} from a user's rows, given one at a time. */
function createRowScan(): {
  add: (row: PostRecord) => void;
  size: () => number;
  result: () => RowSnapshot;
} {
  let size = 0;
  const points: ScatterDataPoint[] = [];
  const days: string[] = [];
  const counter = createLocalDistributionCounter();
  const years = createYearTagCounter();
  const picker = createBackgroundPicker();
  const best = createBestPostPicker();
  const signature = createSignatureScan();
  const recentSourceHosts = new Map<string, number>();
  const yearAgo = Date.now() - 365 * 86_400_000;
  const add = (row: PostRecord): void => {
    size++;
    counter.add(row);
    years.add(row);
    picker.add(row);
    best.add(row);
    signature.add(row);
    if (!row.created_at) return;
    // Timestamps plot faster than date strings.
    const at = new Date(row.created_at).getTime();
    points.push({
      id: row.id,
      d: at,
      s: row.score || 0,
      t: row.tag_count_general || 0,
      r: row.rating,
      dn: row.down_score,
      del: row.is_deleted,
      ban: row.is_banned,
    });
    days.push(row.created_at.split('T')[0]);
    if (at >= yearAgo) {
      // A row without a stored source is a source not known, as the
      // lifetime tally counts it (`withUnknownSources`).
      const host = typeof row.src === 'string' ? row.src : UNKNOWN_SOURCE;
      recentSourceHosts.set(host, (recentSourceHosts.get(host) ?? 0) + 1);
    }
  };
  return {
    add,
    size: () => size,
    result: () => ({
      points,
      days,
      local: counter.result(),
      years: years.result(),
      candidates: picker.result(),
      best: best.result(),
      signature: signature.result(),
      recentSourceHosts,
    }),
  };
}

/** What was read from the users' rows lately, by user. */
interface RowMemos {
  snapshots: Map<number, {at: number; value: Promise<RowSnapshot>}>;
  distributions: Map<
    number,
    {at: number; value: Promise<LocalDistributions | null>}
  >;
}

const rowMemos = new WeakMap<object, RowMemos>();

/**
 * The page's one set of {@link RowMemos} for a database, shared by its
 * managers (the app's and one per dashboard open): a dashboard closed and
 * opened again reads the rows it already has, and whoever changes the rows
 * drops them for all.
 */
function rowMemosOf(db: object | null | undefined): RowMemos {
  const known = db && rowMemos.get(db);
  if (known) return known;
  const memos: RowMemos = {snapshots: new Map(), distributions: new Map()};
  if (db) rowMemos.set(db, memos);
  return memos;
}

/**
 * Uploads per day key, all time and since `oneYearAgo`, with the first and
 * last upload — the summary's pass over a {@link RowSnapshot}.
 */
function tallyUploadDays(
  points: ScatterDataPoint[],
  days: string[],
  oneYearAgo: Date,
): {
  historyAll: Record<string, number>;
  history1Year: Record<string, number>;
  first: Date | null;
  last: Date | null;
  count1Year: number;
} {
  const historyAll: Record<string, number> = {};
  const history1Year: Record<string, number> = {};
  const since = oneYearAgo.getTime();
  let first = Infinity;
  let last = -Infinity;
  let count1Year = 0;
  for (let i = 0; i < points.length; i++) {
    const day = days[i];
    historyAll[day] = (historyAll[day] || 0) + 1;
    const at = points[i].d;
    if (at < first) first = at;
    if (at > last) last = at;
    if (at >= since) {
      history1Year[day] = (history1Year[day] || 0) + 1;
      count1Year++;
    }
  }
  return {
    historyAll,
    history1Year,
    first: Number.isFinite(first) ? new Date(first) : null,
    last: Number.isFinite(last) ? new Date(last) : null,
    count1Year,
  };
}

/** The day with the most uploads; on a tie, the first one met. */
function busiestDay(history: Record<string, number>): {
  count: number;
  date: string;
} {
  let count = 0;
  let date = 'N/A';
  for (const [day, n] of Object.entries(history)) {
    if (n > count) {
      count = n;
      date = day;
    }
  }
  return {count, date};
}

/** The longest run of consecutive days among sorted `YYYY-MM-DD` keys. */
function longestStreak(sortedDates: string[]): {
  length: number;
  start: string | null;
  end: string | null;
} {
  let best = {
    length: 0,
    start: null as string | null,
    end: null as string | null,
  };
  let current = 0;
  let currentStart: string | null = null;
  let previous: Date | null = null;
  for (const dateStr of sortedDates) {
    const d = new Date(dateStr);
    d.setHours(0, 0, 0, 0);
    if (!previous) {
      current = 1;
      currentStart = dateStr;
    } else {
      const diffDays = Math.round(
        (d.getTime() - previous.getTime()) / (1000 * 60 * 60 * 24),
      );
      if (diffDays === 1) {
        current++;
      } else if (diffDays > 1) {
        current = 1;
        currentStart = dateStr;
      }
    }
    if (current > best.length) {
      best = {length: current, start: currentStart, end: dateStr};
    }
    previous = d;
  }
  return best;
}

/** Tags checked per top-level lookup on the local tag pies (T-406). */
const LOCAL_TOP_LEVEL_BATCH = 50;

/**
 * The most tags the local tag pies check for ten top-level ones: a few
 * lookups (cached 180 days), not one per tag of a dispersed account.
 */
const LOCAL_TOP_LEVEL_SCAN_LIMIT = 200;

/** The date of the user's last complete sync on this browser, or null. */
function lastSyncStamp(uploaderId: number): string | null {
  return localStorage.getItem(`danbooru_grass_last_sync_${uploaderId}`);
}

/** Whether a sync of the user completed after `at` (ms). */
function syncedSince(uploaderId: number, at: number): boolean {
  const stamp = lastSyncStamp(uploaderId);
  return stamp !== null && Date.parse(stamp) > at;
}

/** Posts per `order:change` page of the change catch-up (T-407). */
const CATCH_UP_PAGE_LIMIT = 200;

/**
 * The watermark a change catch-up starts from, or null when it should not
 * run now (T-407): rows below fields version 2 or without a watermark, a
 * sync under way or failed, a walk already past the page limit, or one
 * completed within `ttlMs`.
 */
export function catchUpWatermark(
  meta: SyncMetaRecord | undefined,
  now: number,
  ttlMs: number,
): number | null {
  if (!meta || meta.changeWatermark === undefined) return null;
  if ((meta.fieldsVersion ?? 0) < LOCAL_PIES_FIELDS_VERSION) return null;
  if (meta.syncStartedAt !== undefined || meta.needsFullSync) return null;
  // A time ahead of the clock (it was set back since) does not hold it.
  if (
    meta.caughtUpAt !== undefined &&
    meta.caughtUpAt <= now &&
    now - meta.caughtUpAt < ttlMs
  ) {
    return null;
  }
  return meta.changeWatermark;
}

/** A patch for a row that must still be there: a reset meanwhile keeps it
 *  gone. */
function onRecord(
  patch: SyncMetaPatch,
): (current: SyncMetaRecord | undefined) => SyncMetaPatch | null {
  return current => (current ? patch : null);
}

/**
 * What a resume that completed an interrupted first sync puts on record:
 * the fields version, watermark and zone that sync noted when it began
 * (`pendingSync`), as long as this run writes the same version in the same
 * zone. Nothing when there was no such sync.
 */
function finishedSyncPatch(current: SyncMetaRecord | undefined): SyncMetaPatch {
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

/** Id ranges a fields backfill walks in parallel (T-403). */
const BACKFILL_RANGES = 3;

/**
 * Splits sorted ids into up to `parts` contiguous ranges of about the same
 * number of ids, as `{after, to}`: a range holds the ids in (after, to].
 * The first starts just below the smallest id.
 */
export function splitIdRanges(
  sortedIds: number[],
  parts: number,
): Array<{after: number; to: number}> {
  const n = sortedIds.length;
  if (n === 0) return [];
  const k = Math.max(1, Math.min(parts, n));
  const ranges: Array<{after: number; to: number}> = [];
  let after = sortedIds[0] - 1;
  for (let i = 1; i <= k; i++) {
    const to = sortedIds[Math.ceil((n * i) / k) - 1];
    if (to > after) {
      ranges.push({after, to});
      after = to;
    }
  }
  return ranges;
}

/**
 * A fields backfill that stopped before its end (an HTTP error, a 429, a
 * network failure): its progress is saved and a later run goes on from it.
 */
export class BackfillStoppedError extends Error {
  constructor() {
    super('The update of the stored posts stopped before its end');
    this.name = 'BackfillStoppedError';
  }
}

/** A backfill under way in this tab, and who hears its progress. */
interface BackfillRunEntry {
  promise: Promise<void>;
  run?: BackfillRun;
  listeners: Set<(current: number, total: number) => void>;
  /** The latest progress report, for a caller that joins later. */
  last?: [current: number, total: number];
}

/** One run of the fields backfill, shared by its parallel ranges. */
interface BackfillRun {
  /** Server time of the first response (the watermark), once known. */
  from: number | undefined;
  /** The viewer's time zone at the start: the zone of what it writes. */
  zone: string | undefined;
  /** The plan, with each range's progress; saved after every page. */
  ranges: Array<{after: number; to: number}>;
  failed: boolean;
  /** The run has counted toward the cooldown (once per run, see below). */
  failureRecorded: boolean;
  done: number;
  total: number;
  /** The plan is in `sync_meta`; from then on it must be there. */
  planned: boolean;
  /**
   * Nothing left to do for this run: the user was reset, or a sync from
   * the start wrote every row at this version, and the plan went with it.
   */
  over: boolean;
}

/**
 * Parallel page fetches in the full sync. With about 1 s of server time per
 * 200-post page and 400 ms between a worker's pages, 5 workers send about
 * 3.5 requests per second on average: this count, not the limiter's cap,
 * sets a lone sync's pace. The cap (`CONFIG.RATE_LIMITER.rps`, 4.5) only
 * trims the moments when pages come back faster, and those bursts are what
 * Cloudflare's rule in front of Danbooru refuses (about 50 requests per
 * 10 s, T-213).
 *
 * It was briefly 4 (T-211, about 2.9 req/s), when the 429s were read as a
 * two-minute budget; that reading was ruled out and the cap took over the
 * job (measured 2026-11-13: 4 workers at a 4.5 cap, no 429 in three full
 * syncs of a 46k-upload account, 100–131 s each).
 */
export const SYNC_WORKERS = 5;

/**
 * Numbered pages the full sync asks for before it re-anchors the search on
 * `id:>` the last post it has. Danbooru answers 410 past the viewer's page
 * limit (`User.page_limit`: 1000 below Gold, 5000 from Gold), which at 200
 * posts a page used to end a Member's sync of a larger account at 200,000
 * posts. 1000 fits every level.
 */
export const SYNC_SEGMENT_PAGES = 1000;

/** Posts per full-sync page: Danbooru's largest `limit`. */
const SYNC_PAGE_LIMIT = 200;

/**
 * Pages the full sync's reorder buffer may hold before the workers stop
 * claiming new ones (T-504). Pages commit in order, so one page stuck in
 * its retries let the others pile up behind it without bound; this caps
 * that at 5,000 posts in memory, and the requests sent meanwhile.
 */
export const SYNC_BUFFER_MAX_PAGES = 25;

/** How often a worker held by a full buffer looks again (T-504). */
const SYNC_BUFFER_POLL_MS = 250;

/**
 * `YYYY-MM-DD` of the day before `joinDate` (UTC), or null without a valid
 * date: the lower bound of the first-post lookup (T-508). A day's margin
 * covers the viewer's time zone, in which Danbooru reads a bare date.
 */
function dayBeforeJoin(joinDate: Date | undefined): string | null {
  const t = joinDate?.getTime();
  if (t === undefined || Number.isNaN(t)) return null;
  return new Date(t - 86_400_000).toISOString().slice(0, 10);
}

/**
 * Resolves once the reorder buffer has room for another page — true — or
 * false when the run ends meanwhile (T-504).
 */
async function waitForBufferRoom(
  buffer: Map<number, unknown>,
  running: () => boolean,
): Promise<boolean> {
  while (buffer.size >= SYNC_BUFFER_MAX_PAGES) {
    if (!running()) return false;
    await new Promise(r => setTimeout(r, SYNC_BUFFER_POLL_MS));
  }
  return running();
}

/** Count lookups for one stats run; remembers whether any were lost. */
interface CountBatch {
  lookup(query: string): Promise<number>;
  /** True once a count failed transiently even after its retry. */
  readonly failed: boolean;
}

/** A `/tags.json` row as Created Tags reads it. */
interface TagStatusRow {
  name: string;
  post_count?: number;
  is_deprecated?: boolean;
}

/**
 * AnalyticsDataManager: Handles heavy data fetching for full history.
 */
export class AnalyticsDataManager extends DataManager {
  /**
   * Narrows the inherited `db: any` field on DataManager. The base class
   * declares `db: any` (will be tightened in sub-task 7.6); this declare
   * statement gives AnalyticsDataManager methods proper Dexie types
   * without changing runtime behavior.
   */
  declare db: Database;

  static isGlobalSyncing: boolean = false;
  static syncProgress: SyncProgress = {current: 0, total: 0, message: ''};
  static onProgressCallback:
    | ((current: number, total: number, message?: string) => void)
    | null = null;

  /**
   * Short-lived per-user memo for {@link getTotalPostCount}. Instance-scoped:
   * the callers that pile up within one interaction share a manager, and
   * keeping it off the class avoids leaking a count between page contexts.
   */
  private totalCountMemo = new Map<
    string,
    {at: number; promise: Promise<number>}
  >();

  /** One scan's local distributions per user ({@link getLocalDistributions}). */
  private localDistributionsMemo: RowMemos['distributions'];

  /**
   * Thumbnails a counts-only call left for later ({@link attachThumbs}), and
   * those of the Artist pie counted by {@link prepareLocalPieTabs}.
   */
  private deferredThumbs = new Map<
    string,
    {items: DistributionItem[]; persist: boolean}
  >();

  /** One scan of a user's rows per dashboard open ({@link getRowSnapshot}). */
  private rowSnapshotMemo: RowMemos['snapshots'];

  /**
   * @param {Database} db The Dexie database instance.
   * @param {RateLimitedFetch} rateLimiter The tab's shared rate limiter.
   */
  constructor(db: Database, rateLimiter: RateLimitedFetch) {
    super(db, rateLimiter);
    const memos = rowMemosOf(db);
    this.localDistributionsMemo = memos.distributions;
    this.rowSnapshotMemo = memos.snapshots;
  }

  /**
   * Cache prelude shared by every distribution-stat fetcher. Skips the cache
   * read when forceRefresh is true or there is no uploaderId to key on.
   *
   * `maxAgeMs` (v9.6) lets count-driven distributions opt in to a TTL —
   * piestats records older than that age return null so the caller
   * refetches. Pass nothing to preserve the legacy "trust until reset"
   * behaviour for non-count caches (top posts, milestones, etc.).
   */
  private async tryGetCachedStats<T>(
    cacheKey: string,
    uploaderId: number | null,
    forceRefresh: boolean,
    maxAgeMs?: number,
  ): Promise<T | null> {
    if (forceRefresh || !uploaderId) return null;
    const cached = await this.getStats(cacheKey, uploaderId, maxAgeMs);
    return (cached as T | null) ?? null;
  }

  /**
   * Cache a freshly fetched stat only when every request behind it
   * succeeded. When some failed (typically a 429 during the post-sync
   * burst), the result holds zeros / nulls that mean "unknown", not "none";
   * saving it would serve the failure as fresh data for the whole cache
   * TTL — a rating pie with Explicit at 0, a Recent Popular widget saying
   * "No posts found". Instead the previous cached value is returned when
   * there is one (else the partial result), nothing is written, and the
   * next open retries.
   */
  private async cacheUnlessPartial<T>(
    cacheKey: string,
    uploaderId: number,
    result: T,
    failed: boolean,
  ): Promise<T> {
    if (!uploaderId) return result;
    if (!failed) {
      await this.saveStats(cacheKey, uploaderId, result);
      return result;
    }
    log.warn('Partial fetch not cached', {cacheKey});
    const previous = (await this.getStats(cacheKey, uploaderId)) as T | null;
    if (previous === null) this.failedLoads.add(cacheKey);
    return previous ?? result;
  }

  /**
   * The statistics (by cache key) whose last run failed with nothing saved
   * to show instead. Their loaders answer with an empty list, which alone
   * reads as "there is none"; a later run that saves clears the mark.
   */
  private readonly failedLoads = new Set<string>();

  /** Whether an empty `cacheKey` result means "could not load", not "none". */
  loadFailed(cacheKey: string): boolean {
    return this.failedLoads.has(cacheKey);
  }

  /** Saves a statistic: a run that got this far did not fail. */
  override async saveStats(
    key: string,
    userId: string | number,
    data: unknown,
  ): Promise<void> {
    this.failedLoads.delete(key);
    await super.saveStats(key, userId, data);
  }

  /** An empty result of a run that failed ({@link loadFailed}). */
  private failedLoad(cacheKey: string): never[] {
    this.failedLoads.add(cacheKey);
    return [];
  }

  /**
   * Count fetcher for one stats run. A transient failure (429, 5xx,
   * timeout, network) is retried once: after a 429 the retry queues behind
   * the rate limiter's pause and slow start, so it lands after the burst
   * that caused it. A count still lost after that flips `failed`, and the
   * caller passes it to `cacheUnlessPartial` — a ranking built on a 0 that
   * means "unknown" (a top character dropped from the pie) must not be cached.
   *
   * Deterministic 4xx failures (e.g. 422 for a search over the viewer's tag
   * limit) are not retried and do not count as lost: refetching cannot
   * change them, and refusing to cache would re-run them on every open.
   *
   * A `null` count ({@link CountUnavailableError}) is lost but not retried:
   * the server caches that `null` for 5 minutes, so the retry would only
   * spend a count-lane point to read it back.
   */
  private countBatch(): CountBatch {
    let failed = false;
    const fetchCount = async (query: string): Promise<number> => {
      try {
        return await this.fetchRemoteCount(query);
      } catch (first: unknown) {
        if (first instanceof CountUnavailableError) {
          failed = true;
          throw first;
        }
        if (classifySyncFetchError(first) === 'fatal') throw first;
        try {
          return await this.fetchRemoteCount(query);
        } catch (second: unknown) {
          if (
            second instanceof CountUnavailableError ||
            classifySyncFetchError(second) !== 'fatal'
          ) {
            failed = true;
          }
          throw second;
        }
      }
    };
    return {
      lookup: fetchCount,
      get failed() {
        return failed;
      },
    };
  }

  /**
   * Fetches a thumbnail URL with built-in retry logic for handling rate limits.
   * Implements exponential backoff on 429 status codes.
   * @param {string} tags The tag string to search for.
   * @param {number=} retries Number of allowed retries (default: 3).
   * @param {number=} delay Initial delay in ms before retry (default: 2000).
   * @return The post and its preview URL, or null if not found or failed.
   */
  async fetchThumbnailWithRetry(
    tags: string,
    retries: number = 3,
    delay: number = 2000,
  ): Promise<{id: number; url: string} | null> {
    // The pie tooltip shows it at 80×80: the 180×180 preview is enough, so
    // no `media_asset[variants]` here (T-506).
    const url = `/posts.json?tags=${encodeURIComponent(tags)}&limit=1&only=id,preview_file_url`;
    const [post] = await this.fetchThumbnailPosts(url, retries, delay);
    const picture = post ? getBestThumbnailUrl(post) : '';
    return picture ? {id: post.id, url: picture} : null;
  }

  /**
   * A thumbnail lookup's posts, asked up to `retries` times. Empty when it
   * failed: a picture is missing, nothing more.
   */
  private async fetchThumbnailPosts(
    url: string,
    retries = 3,
    delay = 2000,
  ): Promise<DanbooruPost[]> {
    for (let i = 0; i < retries; i++) {
      try {
        const resp = await this.rateLimiter.fetch(url);
        if (resp.status === 429) {
          await new Promise(r => setTimeout(r, delay + Math.random() * 2000));
          delay *= 2;
          continue;
        }
        if (resp.status === 422) return []; // Unprocessable query — no point retrying
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        return Array.isArray(data) ? data : [];
      } catch (e: unknown) {
        if (i === retries - 1) {
          log.warn(`Failed thumb fetch after ${retries} tries`, {
            url,
            error: e,
          });
          return [];
        }
        await new Promise(r => setTimeout(r, delay));
      }
    }
    return [];
  }

  /**
   * Retrieves synchronization statistics for a specific user from the local database.
   * @param {!Object} userInfo The user's information object.
   * @return {Promise<{count: number, lastSync: ?string}>} Object containing post count and last sync date.
   */
  async getSyncStats(
    userInfo: TargetUser,
  ): Promise<{count: number; lastSync: string | null}> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return {count: 0, lastSync: null};

    // Walks the [uploader_id+created_at] compound index (DB v11) from the
    // newest post backwards and stops at the first hit — so the latest entry
    // for this specific user is resolved in O(log n) instead of scanning the
    // full posts table (which also previously risked returning another
    // user's latest created_at).
    const [count, lastEntry] = await Promise.all([
      this.rowCount(uploaderId),
      this.db.posts
        .where('[uploader_id+created_at]')
        .between([uploaderId, ''], [uploaderId, '\uffff'])
        .last(),
    ]);

    return {
      count,
      lastSync: lastEntry ? lastEntry.created_at : null,
    };
  }

  /**
   * Calculates summary statistics including max uploads, streaks, and active days.
   * Iterates through all synced posts for the user to determine the most active day and longest upload streak.
   * @param {!Object} userInfo The user's information object.
   * @return {Promise<{maxUploads: number, maxDate: string, firstUploadDate: ?Date, lastUploadDate: ?Date, count1Year: number, maxUploads1Year: number, maxDate1Year: string, maxStreak: number, maxStreakStart: ?string, maxStreakEnd: ?string, activeDays: number}>} Summary stats.
   */
  async getSummaryStats(userInfo: TargetUser): Promise<SummaryStats> {
    const empty = () =>
      ({
        maxUploads: 0,
        maxDate: 'N/A',
        firstUploadDate: null,
        lastUploadDate: null,
      }) as SummaryStats;
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return empty();

    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

    // From the open's one scan of the rows (T-501), in the same row order.
    const {points, days} = await this.getRowSnapshot(uploaderId);
    if (points.length === 0) return empty();

    const tally = tallyUploadDays(points, days, oneYearAgo);
    const sortedDates = Object.keys(tally.historyAll).sort();
    const all = busiestDay(tally.historyAll);
    const lastYear = busiestDay(tally.history1Year);
    const streak = longestStreak(sortedDates);

    return {
      maxUploads: all.count,
      maxDate: all.date,
      firstUploadDate: tally.first,
      lastUploadDate: tally.last,
      count1Year: tally.count1Year,
      maxUploads1Year: lastYear.count,
      maxDate1Year: lastYear.date,
      maxStreak: streak.length,
      maxStreakStart: streak.start,
      maxStreakEnd: streak.end,
      activeDays: sortedDates.length,
    };
  }

  /**
   * Builds the milestone target sequence (numeric values only) for a given
   * total post count and step mode. Used by both `getMilestones` (to look up
   * cached posts at those target positions) and `getNextMilestone` (to find
   * the smallest target above the current total). Pure / no DB access.
   */
  // T-26 baseline: complexity 24. Step modes auto/repdigit/N + spacing
  // tables + total-magnitude branches. Stable, well-tested.
  // eslint-disable-next-line complexity
  buildMilestoneTargets(
    total: number,
    customStep: 'auto' | 'repdigit' | number,
  ): number[] {
    const targets: number[] = [];

    if (customStep === 'repdigit') {
      // Repdigit milestones: 111, 222, ..., 999, 1111, ..., 9999, 11111, ...
      targets.push(1);
      if (total >= 11) targets.push(11);
      for (let digits = 3; digits <= 6; digits++) {
        for (let d = 1; d <= 9; d++) {
          const num = parseInt(String(d).repeat(digits));
          if (num <= total) targets.push(num);
        }
      }
    } else if (customStep !== 'auto' && typeof customStep === 'number') {
      const step = customStep as number;
      targets.push(1);
      for (let i = step; i <= total; i += step) {
        targets.push(i);
      }
    } else {
      // Case 1: Small (< 1,500) -> 1, 100, 200...
      if (total < 1500) {
        targets.push(1);
        for (let i = 100; i <= total; i += 100) {
          targets.push(i);
        }
      }
      // Case 2: Medium (1,500 ~ 10,000) -> 1, 100, 500, 1000, 1500, 2000...
      else if (total <= 10000) {
        targets.push(1);
        if (total >= 100) targets.push(100);
        for (let i = 500; i <= total; i += 500) {
          targets.push(i);
        }
      }
      // Case 4: Huge (> 100,000) -> 1, 100, 1000, 5000, 10000, ... (Step 5000)
      else if (total > 100000) {
        targets.push(1);
        if (total >= 100) targets.push(100);
        if (total >= 1000) targets.push(1000);
        for (let i = 5000; i <= total; i += 5000) {
          targets.push(i);
        }
      }
      // Case 3: Very Large (> 50,000) -> 1, 100, 1000, 2500, 5000, ... (Step 2500)
      else if (total > 50000) {
        targets.push(1);
        if (total >= 100) targets.push(100);
        if (total >= 1000) targets.push(1000);
        for (let i = 2500; i <= total; i += 2500) {
          targets.push(i);
        }
      }
      // Case 2: Large (> 10,000) -> 1, 100, 1000, 2000...
      else {
        targets.push(1);
        if (total >= 100) targets.push(100);
        for (let i = 1000; i <= total; i += 1000) {
          targets.push(i);
        }
      }
    }

    return [...new Set(targets)].sort((a, b) => a - b);
  }

  /**
   * Computes the next (un-reached) milestone target above `total`. Used by
   * the placeholder card at the end of the milestones grid. Returns null if
   * the mode genuinely has no next value (it shouldn't, but kept defensive).
   */
  // T-26 baseline: complexity 16. Mirrors buildMilestoneTargets' branching
  // for the "what comes after `total`" question.
  // eslint-disable-next-line complexity
  getNextMilestone(
    total: number,
    customStep: 'auto' | 'repdigit' | number,
  ): number | null {
    if (customStep === 'repdigit') {
      // Repdigits below 11: 1 → 11 → 111 → 222 → ... → 999 → 1111 → ...
      if (total < 1) return 1;
      if (total < 11) return 11;
      for (let digits = 3; digits <= 7; digits++) {
        for (let d = 1; d <= 9; d++) {
          const num = parseInt(String(d).repeat(digits));
          if (num > total) return num;
        }
      }
      return null;
    }

    if (customStep !== 'auto' && typeof customStep === 'number') {
      const step = customStep;
      if (total < 1) return 1;
      // Next multiple of step strictly greater than total
      return Math.floor(total / step) * step + step;
    }

    // Auto mode — pick the step the same way buildMilestoneTargets would
    // for the *next* count and find the smallest milestone > total.
    if (total < 1) return 1;
    if (total < 100) return 100;
    let step: number;
    if (total < 1500) step = 100;
    else if (total <= 10000) step = 500;
    else if (total <= 50000) step = 1000;
    else if (total <= 100000) step = 2500;
    else step = 5000;
    return Math.floor(total / step) * step + step;
  }

  /**
   * Fetches milestone rows' thumbnails (`media_asset[variants]` and the
   * preview), 100 ids a request, and stores them on the rows — `variants`
   * an empty list for an id Danbooru answered without them or not at all,
   * so the row is not asked again (T-506). A failed request stores nothing.
   */
  private async lookUpMilestoneThumbnails(
    ids: number[],
    rows: PostRecord[],
  ): Promise<void> {
    const chunkSize = 100;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const url = `${this.baseUrl}/posts.json?tags=id:${chunk.join(',')}&limit=${chunkSize}&only=id,media_asset[variants],rating,preview_file_url`;
      const res = await this.rateLimiter.fetch(url);
      if (!res.ok) continue;
      const fetched: DanbooruPost[] = await res.json();
      const byId = new Map(fetched.map(p => [p.id, p]));
      for (const id of chunk) {
        const local = rows.find(r => r.id === id);
        if (!local) continue;
        const item = byId.get(id);
        const patch: Partial<PostRecord> = {
          variants: item?.media_asset?.variants ?? [],
          preview_file_url: item?.preview_file_url,
          rating: item?.rating ?? local.rating,
        };
        Object.assign(local, patch);
        this.db.posts
          .update(id, patch)
          .catch((e: unknown) =>
            log.error('Failed to update post in DB', {postId: id, error: e}),
          );
      }
    }
  }

  /**
   * Retrieves milestone posts (e.g., 1st, 100th, 1000th) based on local sequence.
   * Automatically adjusts step size based on total post count if 'auto' is selected.
   * @param {!Object} userInfo The user's information object.
   * @param {boolean=} isNsfwEnabled Whether to fetch thumbnails for all posts regardless of rating.
   * @param {(string|number)=} customStep Step interval ('auto', 'repdigit' or a number).
   * @param {boolean=} forceRefresh Whether to bypass the milestone cache.
   * @return {Promise<!Array<MilestoneEntry>>} List of milestone posts.
   */
  async getMilestones(
    userInfo: TargetUser,
    isNsfwEnabled: boolean = false,
    customStep: 'auto' | 'repdigit' | number = 'auto',
    forceRefresh: boolean = false,
  ): Promise<MilestoneEntry[]> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return [];

    const total = await this.rowCount(uploaderId);
    if (total === 0) return [];

    // Cache key includes step and nsfw flag — thumbnails for NSFW posts are
    // only fetched when the flag is on, so results differ per combination.
    //
    // Count-stamped: the milestone list is a pure function of (post count,
    // step, nsfw), so a changed post count invalidates it. A sidecar
    // `__count` key records the count the entries were computed for; on read
    // a mismatch (or a missing/legacy stamp) forces a recompute. This is
    // required because the widget's default 'auto' step is never warmed by a
    // sync (refreshCriticalStats/SWR only warm step=1000) and getStats has no TTL —
    // without the stamp the 'auto' list froze at the first-render count while
    // the widget's live totalPosts/nextTarget kept advancing, corrupting the
    // progress bar. The entries payload stays a plain MilestoneEntry[] so the
    // milestones_1000 SWR direct-read (history-chart stars) is unaffected.
    //
    // Known edge (intentional): the stamp is the count alone, so a re-sync that
    // deletes one older post and adds one (count unchanged, `no` positions
    // shifted) reads as a hit and serves a slightly stale milestone post. It
    // is rare and self-heals on the next count change; a {count, maxId} stamp
    // would close it but adds a query to every cache-hit path — not worth it.
    const cacheKey = `milestones_${customStep}_${isNsfwEnabled ? '1' : '0'}`;
    const stampKey = `${cacheKey}__count`;
    if (!forceRefresh) {
      const [cached, stamp] = await Promise.all([
        this.getStats(cacheKey, uploaderId),
        this.getStats(stampKey, uploaderId) as Promise<number | null>,
      ]);
      if (cached && stamp === total) return cached as MilestoneEntry[];
    }

    const targets = this.buildMilestoneTargets(total, customStep);

    // Use compound index [uploader_id+no] to fetch only this user's posts at the target positions
    const matches: PostRecord[] = await this.db.posts
      .where('[uploader_id+no]')
      .anyOf(targets.map((no: number) => [uploaderId, no]))
      .toArray();

    // Thumbnails are shown for Safe(s) / General(g) posts, or all when NSFW is
    // on, in the larger sizes (G-3) only a lookup brings: the sync stores no
    // thumbnail (T-506). A row is looked up once — its `variants` keeps the
    // answer, an empty list when Danbooru gave none (a banned post for a
    // viewer below Approver) — until a sync or a catch-up rewrites it.
    // Before, the test was "no thumbnail URL", and earlier still "no
    // `variants`" read from a field Danbooru never sends, which sent a
    // lookup on every recompute (one drew an edge 429 after a full sync).
    const missingIds = matches
      .filter(p => isNsfwEnabled || p.rating === 's' || p.rating === 'g')
      .filter(p => p.variants === undefined)
      .map(p => p.id);
    if (missingIds.length > 0) {
      try {
        await this.lookUpMilestoneThumbnails(missingIds, matches);
      } catch (e: unknown) {
        log.warn('Failed to fetch missing milestone thumbnails', {error: e});
      }
    }

    // Map back to result structure
    // Create lookup
    const map = new Map(matches.map(p => [p.no, p]));

    const results: MilestoneEntry[] = [];

    targets.forEach(t => {
      // Just push specific targets
      const p = map.get(t);
      if (p) {
        results.push({type: ordinal(t), post: p, milestone: t});
      }
    });

    // Let's sort strictly by milestone ASC.
    results.sort((a, b) => a.milestone - b.milestone);

    // Persist entries + the count they were computed for (sidecar stamp).
    await Promise.all([
      this.saveStats(cacheKey, uploaderId, results),
      this.saveStats(stampKey, uploaderId, total),
    ]);
    return results;
  }

  /**
   * Aggregates post counts by month from the local IndexedDB.
   * Handles linear timeline generation by filling gaps with 0-count months.
   * @param {!Object} userInfo The user's information object.
   * @param {?Date=} minDate Optional start date to ensure the timeline begins at a specific point.
   * @return {Promise<!Array<{date: string, count: number, label: string}>>} Array of monthly stats.
   */
  async getMonthlyStats(
    userInfo: TargetUser,
    minDate: Date | null = null,
  ): Promise<MonthlyStatEntry[]> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return [];

    const counts: Record<string, number> = {}; // "2023-01": 5
    const ratings = new Map<string, MonthlyStatEntry['ratings']>();

    // From the open's one scan of the rows (T-501): a day key's first seven
    // characters are `created_at`'s ("YYYY-MM"); `days[i]` is `points[i]`'s.
    const {days, points} = await this.getRowSnapshot(uploaderId);
    days.forEach((day, i) => {
      const month = day.substring(0, 7);
      counts[month] = (counts[month] || 0) + 1;
      const r = points[i]?.r;
      if (r !== 'g' && r !== 's' && r !== 'q' && r !== 'e') return;
      const split = ratings.get(month) ?? {g: 0, s: 0, q: 0, e: 0};
      split[r]++;
      ratings.set(month, split);
    });

    // Convert to array and Fill Gaps for Linear timeline
    let results: MonthlyStatEntry[] = [];
    const keys = Object.keys(counts).sort();

    if (keys.length > 0) {
      let startKey = keys[0];
      const endKey = keys[keys.length - 1];

      // Extend start date if minDate is provided and earlier
      if (minDate) {
        const mY = minDate.getFullYear();
        const mM = minDate.getMonth() + 1;
        const mKey = `${mY}-${String(mM).padStart(2, '0')}`;
        if (mKey < startKey) startKey = mKey;
      }

      let [y, m] = startKey.split('-').map(Number);
      const [endY, endM] = endKey.split('-').map(Number);

      // Loop until we pass endYear/endMonth
      while (y < endY || (y === endY && m <= endM)) {
        const k = `${y}-${String(m).padStart(2, '0')}`;
        results.push({
          date: k,
          count: counts[k] || 0,
          label: k,
          ratings: ratings.get(k) ?? {g: 0, s: 0, q: 0, e: 0},
        });

        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }
    } else {
      // No data
      results = [];
    }

    return results;
  }

  /**
   * Fetches post counts for each status (active, deleted, etc.).
   * @param {!Object} userInfo The user's information object.
   * @param {?string|Date} startDate Optional start date to optimize query range.
   * @return {Promise<!Array<{name: string, count: number, label: string}>>} Status distribution.
   */
  async getStatusDistribution(
    userInfo: TargetUser,
    startDate: string | Date | null = null,
    forceRefresh: boolean = false,
  ): Promise<{name: string; count: number; label: string}[]> {
    if (!userInfo.name) return [];

    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'status_dist';

    const cached = await this.tryGetCachedStats<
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
    const local = await this.getLocalDistributions(uploaderId);
    if (local) {
      const counts = this.countBatch();
      let appealed = 0;
      try {
        appealed = await counts.lookup(
          `user:${normalizedName} status:appealed`,
        );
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
      return this.cacheUnlessPartial(
        cacheKey,
        uploaderId,
        result,
        counts.failed,
      );
    }

    const counts = this.countBatch();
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
    return this.cacheUnlessPartial(cacheKey, uploaderId, result, counts.failed);
  }

  /**
   * Fetches rating distribution report from Danbooru's /counts/posts.json endpoint.
   * Uses parallel requests for each rating to ensure accuracy (including 'general').
   * @param {!Object} userInfo The user's information object.
   * @param {?string|Date} startDate Optional start date to optimize query range.
   * @return {Promise<!Array<{rating: string, count: number, label: string}>>} Rating distribution array.
   */
  async getRatingDistribution(
    userInfo: TargetUser,
    startDate: string | Date | null = null,
    forceRefresh: boolean = false,
  ): Promise<{rating: string; count: number; label: string}[]> {
    if (!userInfo.name) return [];

    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'rating_dist';

    const cached = await this.tryGetCachedStats<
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
    const local = await this.getLocalDistributions(uploaderId);
    if (local) {
      const result = ratings.map(rating => ({
        rating,
        count: local.rating[rating] ?? 0,
        label: labelMap[rating],
      }));
      return this.cacheUnlessPartial(cacheKey, uploaderId, result, false);
    }

    const counts = this.countBatch();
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
      return this.cacheUnlessPartial(
        cacheKey,
        uploaderId,
        results,
        counts.failed,
      );
    } catch (e: unknown) {
      log.error('Failed to fetch rating distribution', {error: e});
      return this.failedLoad(cacheKey);
    }
  }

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
  async getTagCloudData(
    userInfo: TargetUser,
    categoryId: number,
    forceRefresh: boolean = false,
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

    const cached = await this.tryGetCachedStats<TagCloudItem[]>(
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
      const resp = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
        return this.failedLoad(cacheKey);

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
          getGlobalTotalPosts(this.rateLimiter),
          getGlobalTopGeneralTags(this.rateLimiter),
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

      if (uploaderId) await this.saveStats(cacheKey, uploaderId, items);
      return items;
    } catch (e: unknown) {
      log.debug('Failed to fetch tag cloud data', {error: e});
      return this.failedLoad(cacheKey);
    }
  }

  /**
   * Parses NNTBot forum post body to extract "New General Tags" created by a target user.
   * Exported as static for testability.
   *
   * DText format:
   *   [td][[tag name]] "»":[/posts?tags=...] [/td]
   *   [td]"Username":[/users/12345][/td]
   *
   * @param body The DText body of a forum post.
   * @param targetUser The username to filter by (case-insensitive).
   * @param reportDate The date of the report (YYYY-MM-DD).
   * @return Array of {tagName, reportDate} for tags created by the target user.
   */
  static parseNewGeneralTags(
    body: string,
    targetUser: string,
    reportDate: string,
  ): {tagName: string; reportDate: string}[] {
    const results: {tagName: string; reportDate: string}[] = [];
    const userLower = targetUser.toLowerCase();

    // Find "New General Tags" section
    const sectionStart = body.indexOf('New General Tags');
    if (sectionStart === -1) return results;

    // Find next section header (h4. or h5.) to limit scope
    const afterSection = body.slice(sectionStart);
    const nextSectionMatch = afterSection.slice(20).search(/\bh[45]\.\s/);
    const sectionBody =
      nextSectionMatch >= 0
        ? afterSection.slice(0, nextSectionMatch + 20)
        : afterSection;

    // Extract rows: look for [td][[tag_name]]...[/td] followed by [td]"Username":...
    // Match pairs of consecutive [tr]...[/tr] blocks
    const rowRegex = /\[td\]\[\[(.+?)\]\].*?\[\/td\]\s*\[td\](.*?)\[\/td\]/g;
    let match;
    while ((match = rowRegex.exec(sectionBody)) !== null) {
      const tagDisplay = match[1]; // e.g. "gyaru v" or "mite (idolmaster)"
      const updaterCell = match[2]; // e.g. "AkaringoP":[/users/701499]

      // Check if target user is in the updater cell (case-insensitive)
      if (updaterCell.toLowerCase().includes(userLower)) {
        // Convert display name to raw tag name (spaces → underscores)
        const tagName = tagDisplay.trim().replace(/ /g, '_');
        results.push({tagName, reportDate});
      }
    }

    return results;
  }

  /**
   * Fetches tags created by a user from NNTBot forum reports.
   * Automatically searches previous usernames via user_name_change_requests API.
   * Results are enriched with current tag status and alias info.
   *
   * @param userInfo The target user.
   * @param onProgress Optional progress callback for UI updates.
   * @return Created tag items sorted by post count descending. Rejects when
   *     Danbooru did not return the reports or the tags.
   */
  // T-26 baseline: complexity 33. Multi-stage pipeline (page fetch ×
  // implication batching × tag-status enrichment × NSFW filter × cache
  // merge). Decomposition candidate.
  // eslint-disable-next-line complexity
  async getCreatedTags(
    userInfo: TargetUser,
    onProgress?: (message: string) => void,
  ): Promise<CreatedTagItem[]> {
    if (!userInfo.name) return [];

    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'created_tags';

    // Check cache (count-driven: refetch when the TTL elapses so per-tag
    // counts surfaced in this widget don't lag behind Danbooru).
    if (uploaderId) {
      const cached = await this.getStats(
        cacheKey,
        uploaderId,
        getCountCacheTtlMs(),
      );
      if (cached) return cached as CreatedTagItem[];
    }

    const report = onProgress || (() => {});
    // An error reply is not a list: thrown, so that the widget says it
    // failed instead of "no created tags", and nothing is cached.
    const fetchList = async <T>(url: string): Promise<T[]> => {
      const r = await this.rateLimiter.fetch(url);
      if (r.ok === false) throw new Error(`HTTP ${r.status}`);
      const list: unknown = await r.json();
      if (!Array.isArray(list)) throw new Error('The reply is not a list');
      return list as T[];
    };

    try {
      // Step 0: Collect all usernames (current + previous)
      const userNames: string[] = [userInfo.name];
      if (uploaderId) {
        report('Checking previous usernames...');
        try {
          const ncUrl = `/user_name_change_requests.json?search[user_id]=${uploaderId}&limit=500`;
          const ncResp = await this.rateLimiter
            .fetch(ncUrl)
            .then(r => r.json());
          if (Array.isArray(ncResp)) {
            for (const nc of ncResp) {
              if (nc.original_name && !userNames.includes(nc.original_name)) {
                userNames.push(nc.original_name);
              }
            }
          }
        } catch {
          /* proceed with current name only */
        }
      }

      // Step 1: Fetch forum posts for each username
      const rawTags: {tagName: string; reportDate: string}[] = [];
      const seenTags = new Set<string>();

      for (let ni = 0; ni < userNames.length; ni++) {
        const name = userNames[ni];
        report(
          `Searching reports for ${name}... (${ni + 1}/${userNames.length})`,
        );

        const searchQuery = `tag report ${name}`;
        const url = `/forum_posts.json?search[body_matches]=${encodeURIComponent(searchQuery)}&limit=500`;
        const posts = await fetchList<{body?: string; created_at?: string}>(
          url,
        );

        for (const post of posts) {
          const body: string = post.body || '';
          const dateMatch = body.match(/Daily Report \((\d{4}-\d{2}-\d{2})\)/);
          const reportDate = dateMatch
            ? dateMatch[1]
            : (post.created_at || '').slice(0, 10);

          const parsed = AnalyticsDataManager.parseNewGeneralTags(
            body,
            name,
            reportDate,
          );
          for (const tag of parsed) {
            if (!seenTags.has(tag.tagName)) {
              seenTags.add(tag.tagName);
              rawTags.push(tag);
            }
          }
        }
      }

      if (rawTags.length === 0) return [];

      report(`Found ${rawTags.length} tags. Fetching current status...`);

      // Step 2: Batch fetch current tag status
      const tagNames = rawTags.map(t => t.tagName);
      const tagStatusMap = new Map<
        string,
        {postCount: number; isDeprecated: boolean}
      >();

      for (let i = 0; i < tagNames.length; i += 100) {
        const batch = tagNames.slice(i, i + 100);
        report(
          `Fetching tag status... (${Math.min(i + 100, tagNames.length)}/${tagNames.length})`,
        );
        const tagsUrl = `/tags.json?search[name_comma]=${encodeURIComponent(batch.join(','))}&only=name,post_count,is_deprecated&limit=500`;
        for (const t of await fetchList<TagStatusRow>(tagsUrl)) {
          tagStatusMap.set(t.name, {
            postCount: t.post_count || 0,
            isDeprecated: t.is_deprecated || false,
          });
        }
      }

      // Step 3: Check aliases (only for post_count=0 tags — aliased tags have posts moved)
      const emptyTagNames = tagNames.filter(name => {
        const status = tagStatusMap.get(name);
        return !status || status.postCount === 0;
      });

      report(`Checking aliases for ${emptyTagNames.length} empty tags...`);
      const aliasMap = new Map<string, string>();
      let aliasChecked = 0;

      await this.mapConcurrent(emptyTagNames, 5, async (name: string) => {
        try {
          const aliasUrl = `/tag_aliases.json?search[antecedent_name]=${encodeURIComponent(name)}&search[status]=active&limit=1`;
          const aliasResp = await this.rateLimiter
            .fetch(aliasUrl)
            .then(r => r.json());
          if (Array.isArray(aliasResp) && aliasResp.length > 0) {
            aliasMap.set(name, aliasResp[0].consequent_name);
          }
        } catch {
          /* skip */
        }
        aliasChecked++;
        if (aliasChecked % 10 === 0 || aliasChecked === emptyTagNames.length) {
          report(
            `Checking aliases... (${aliasChecked}/${emptyTagNames.length})`,
          );
        }
        return null;
      });

      // Step 4: Fetch post counts for aliased tags (consequent tag's count)
      const aliasedNames = Array.from(aliasMap.values());
      const aliasPostCounts = new Map<string, number>();
      if (aliasedNames.length > 0) {
        report('Fetching aliased tag counts...');
        for (let i = 0; i < aliasedNames.length; i += 100) {
          const batch = aliasedNames.slice(i, i + 100);
          const tagsUrl = `/tags.json?search[name_comma]=${encodeURIComponent(batch.join(','))}&only=name,post_count&limit=500`;
          for (const t of await fetchList<TagStatusRow>(tagsUrl)) {
            aliasPostCounts.set(t.name, t.post_count || 0);
          }
        }
      }

      report('Finalizing...');

      // Step 5: Assemble results
      const items: CreatedTagItem[] = rawTags.map(raw => {
        const status = tagStatusMap.get(raw.tagName);
        const alias = aliasMap.get(raw.tagName) || null;
        // For aliased tags, show the consequent tag's post count
        const postCount = alias
          ? (aliasPostCounts.get(alias) ?? 0)
          : (status?.postCount ?? 0);
        return {
          tagName: raw.tagName,
          displayName: raw.tagName.replace(/_/g, ' '),
          postCount,
          isDeprecated: status?.isDeprecated ?? false,
          aliasedTo: alias,
          reportDate: raw.reportDate,
        };
      });

      // Sort by post count descending
      items.sort((a, b) => b.postCount - a.postCount);

      if (uploaderId) await this.saveStats(cacheKey, uploaderId, items);
      return items;
    } catch (e: unknown) {
      log.warn('Failed to fetch created tags', {error: e});
      throw e;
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
  async getCharacterDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    withThumbs = true,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus) reportSubStatus('Fetching Character Distribution...');
    const uploaderId = parseInt(userInfo.id || '0'); // Need ID for cache key
    const cacheKey = 'character_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
      cacheKey,
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (cached) return cached;

    const local = await this.getLocalDistributions(uploaderId);
    if (local) {
      return this.localTagDistribution(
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
      const resp = await this.rateLimiter.fetch(url).then(r => r.json());

      if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
        return this.failedLoad(cacheKey);

      const tags: DanbooruRelatedTag[] = resp.related_tags;

      // Dynamic candidate pool by total post count. Large dispersed users
      // (Fate/Hololive-class) need a wider net than the legacy fixed 10
      // because `/related_tag.json` frequency is estimated from at most
      // 5,000 md5-ordered posts — true top-10 character tags can land
      // outside the 11+ window. See [related-tag-rerank.ts].
      const N = await this.getTotalPostCount(userInfo);
      const {filtered: filteredCap, raw: rawCap} = charPoolSize(N);

      // Frequency-ordered raw candidates (pre-filter), 1.5× margin so
      // variant-heavy fandoms still yield `filteredCap` survivors.
      const rawCandidates: DanbooruRelatedTag[] = tags.slice(0, rawCap);

      // Top-level filter (filterTopLevelCandidates), shared with copy/fav.
      // Variants like `abigail_williams_(first_ascension)_(fate)`
      // collapse into the base tag's sub-tag breakdown instead of
      // competing for a top-10 slot.
      const filteredCandidates = (
        await this.filterTopLevelCandidates(rawCandidates)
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
          this.mapConcurrent(preItems, 6, async obj => {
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

      await this.attachSubTagBreakdowns(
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
      await this.carryOverThumbs(cacheKey, uploaderId, top10);
      const shown = await this.cacheUnlessPartial(
        cacheKey,
        uploaderId,
        top10,
        counts.failed,
      );

      // Lazy Load Thumbnails
      await this.attachThumbs(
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
      return this.failedLoad(cacheKey);
    }
  }

  /**
   * Fetches Copyright distribution from related_tag.json.
   * Filters out sub-copyrights by checking tag_implications.
   * @param {Object} userInfo The user's info object.
   * @param {boolean} [forceRefresh=false] Whether to bypass cache.
   * @return {Promise<Array<{name: string, count: number, frequency: number, isOther: boolean}>>}
   */
  async getCopyrightDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    withThumbs = true,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus) reportSubStatus('Fetching Copyright Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'copyright_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
      cacheKey,
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (cached) return cached;

    const local = await this.getLocalDistributions(uploaderId);
    if (local) {
      return this.localTagDistribution(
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
      const resp = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
        return this.failedLoad(cacheKey);

      const tags: DanbooruRelatedTag[] = resp.related_tags;

      // Dynamic candidate pool — see getCharacterDistribution for the
      // rationale. Copy/fav caps lower (40) than character (80) because
      // copyright/franchise tags consolidate harder than character tags.
      const N = await this.getTotalPostCount(userInfo);
      const {filtered: filteredCap, raw: rawCap} = copyPoolSize(N);

      const rawCandidates: DanbooruRelatedTag[] = tags.slice(0, rawCap);

      const filteredCandidates = (
        await this.filterTopLevelCandidates(rawCandidates)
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
          this.mapConcurrent(preItems, 6, async obj => {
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

      await this.attachSubTagBreakdowns(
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
      await this.carryOverThumbs(cacheKey, uploaderId, top10);
      const shown = await this.cacheUnlessPartial(
        cacheKey,
        uploaderId,
        top10,
        counts.failed,
      );

      // Lazy Load
      await this.attachThumbs(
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
      return this.failedLoad(cacheKey);
    }
  }

  /**
   * Helper for concurrent processing with limit.
   * @param {Array} items Items to process.
   * @param {number} concurrency Max concurrent tasks.
   * @param {Function} fn Async function to run on each item.
   * @param {number} [delayMs=250] Delay between iterations per worker.
   * @return {Promise<Array>} Results array.
   */
  async mapConcurrent<T, R>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<R>,
    delayMs: number = 50,
  ): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let index = 0;
    const next = async () => {
      while (index < items.length) {
        const i = index++;
        results[i] = await fn(items[i]);
        // Minimal stagger delay — RateLimitedFetch handles actual rate limiting
        if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs));
      }
    };
    await Promise.all(Array.from({length: concurrency}, next));
    return results;
  }

  /**
   * The user's distributions counted from the local rows, or null when the
   * rows may not stand for Danbooru's counts (T-406). All of:
   *  - `sync_meta.fieldsVersion` ≥ 2: every row holds the tag fields;
   *  - no sync under way or left failed (`syncStartedAt` unset), and a
   *    completed sync on record;
   *  - the rows' numbering is intact (T-404) and there is at least one.
   * Otherwise the pies keep counting with `/counts/posts.json`.
   *
   * The counts come from the open's one scan of the rows (T-501), shared
   * with the summary, the scatter and the monthly chart; the result serves
   * the status, rating, character and copyright pies and the user stats
   * for {@link LOCAL_DISTRIBUTIONS_MEMO_MS} and is dropped whenever the
   * user's rows change (sync, backfill, catch-up, reset).
   */
  async getLocalDistributions(
    uploaderId: number,
  ): Promise<LocalDistributions | null> {
    if (!uploaderId) return null;
    const hit = this.localDistributionsMemo.get(uploaderId);
    if (hit && Date.now() - hit.at < LOCAL_DISTRIBUTIONS_MEMO_MS) {
      return hit.value;
    }
    const value = this.countLocalDistributions(uploaderId).catch(
      (e: unknown) => {
        log.warn('Local distributions failed, counting remotely', {error: e});
        return null;
      },
    );
    this.localDistributionsMemo.set(uploaderId, {at: Date.now(), value});
    return value;
  }

  private async countLocalDistributions(
    uploaderId: number,
  ): Promise<LocalDistributions | null> {
    const meta = await readSyncMeta(this.db, uploaderId);
    let notUsed: string | null = null;
    // Version 2 is enough here: a user the backfill is taking to a later
    // version keeps these pies local meanwhile.
    if ((meta?.fieldsVersion ?? 0) < LOCAL_PIES_FIELDS_VERSION) {
      notUsed = 'fields version below 2';
    } else if (meta?.syncStartedAt !== undefined) {
      notUsed = 'a sync is under way or failed';
    } else if (meta?.needsFullSync) {
      notUsed = 'changes past the catch-up limit';
    } else if (
      !localStorage.getItem(`danbooru_grass_last_sync_${uploaderId}`)
    ) {
      notUsed = 'no completed sync';
    } else if (!(await this.rowNumberingIntact(uploaderId))) {
      notUsed = 'row numbering has a gap';
    }
    if (notUsed) {
      log.debug('Pies count remotely', {uploaderId, reason: notUsed});
      return null;
    }
    // Counted in the open's one scan of the rows (T-501).
    const {local} = await this.getRowSnapshot(uploaderId);
    return local.rows > 0 ? local : null;
  }

  /**
   * The local counts when they can serve the secondary pies too (T-703):
   * {@link getLocalDistributions}' conditions, and every row holding the
   * current tag flags — `sync_meta.fieldsVersion` at
   * {@link TAG_FLAGS_FIELDS_VERSION}, and no row without them. Otherwise
   * those pies count remotely (during the fields backfill, for one).
   */
  private async getLocalTagCounts(
    uploaderId: number,
  ): Promise<LocalDistributions | null> {
    const local = await this.getLocalDistributions(uploaderId);
    if (!local) return null;
    const meta = await readSyncMeta(this.db, uploaderId);
    if (
      (meta?.fieldsVersion ?? 0) < TAG_FLAGS_FIELDS_VERSION ||
      local.flaggedRows !== local.rows
    ) {
      log.debug('Secondary pies count remotely', {
        uploaderId,
        reason: 'tag flags not on every row (fields version below 3)',
      });
      return null;
    }
    return local;
  }

  /**
   * The local counts when they can serve the Source pie and the Artist pie
   * too: {@link getLocalDistributions}' conditions, and the rows written
   * with the source's host and the artist tags (`sync_meta.fieldsVersion` at
   * {@link SOURCE_FIELDS_VERSION}). Below it the Source pie waits for the
   * fields backfill and the Artist pie counts remotely.
   *
   * At that version a row can still lack them: the backfill rewrites only
   * the posts Danbooru returns, so a row whose post is gone from its search
   * (expunged, no longer this uploader's) keeps its old shape, and a copy
   * of the script from before v10 open in another tab writes rows without
   * them. Nothing would ever add them (the backfill runs once per version),
   * so such rows are counted as a source that is not a known site (Others)
   * and without an artist, rather than holding both pies back for good.
   */
  async getLocalSourceCounts(
    uploaderId: number,
  ): Promise<LocalDistributions | null> {
    const local = await this.getLocalDistributions(uploaderId);
    if (!local) return null;
    const meta = await readSyncMeta(this.db, uploaderId);
    if ((meta?.fieldsVersion ?? 0) < SOURCE_FIELDS_VERSION) {
      log.debug('Source and artist pies not local', {
        uploaderId,
        reason: 'fields version below 4',
      });
      return null;
    }
    const unsourced = local.rows - local.sourcedRows;
    if (unsourced <= 0) return local;
    log.debug('Rows without a stored source counted as Others', {
      uploaderId,
      unsourced,
      rows: local.rows,
    });
    return {
      ...local,
      sourcedRows: local.rows,
      sourceHosts: withUnknownSources(local.sourceHosts, unsourced),
    };
  }

  /**
   * Sets every slice's count from the local tag counts (T-703) when the rows
   * can stand for them; true when it did, and the caller then sends none of
   * its counts. Shapes, cache keys and thumbnails stay as on the counted path.
   */
  private async fillFromLocalTags<T extends {count: number}>(
    uploaderId: number,
    slices: T[],
    countOf: (slice: T, local: LocalDistributions) => number,
  ): Promise<boolean> {
    const local = await this.getLocalTagCounts(uploaderId);
    if (!local) return false;
    for (const slice of slices) slice.count = countOf(slice, local);
    return true;
  }

  /**
   * Drops what was read from the user's rows — the scan (T-501) and the
   * local pies — after they changed: a sync, a backfill, a catch-up that
   * changed rows, a reset.
   */
  private forgetLocalRows(uploaderId: number): void {
    this.localDistributionsMemo.delete(uploaderId);
    this.rowSnapshotMemo.delete(uploaderId);
    this.forgetRowCount(uploaderId);
  }

  /**
   * The character or copyright pie from local counts (T-406): the same
   * shape and cache key as the counted path, without `/related_tag.json`
   * or one count per candidate. Tags are ranked by their exact local count;
   * the top-level check (implication cache, {@link getTopLevelFlags}) walks
   * that order in batches until ten survive, and the sub-tag breakdown
   * reads the local counts too.
   */
  private async localTagDistribution(
    kind: 'character' | 'copyright',
    userInfo: TargetUser,
    local: LocalDistributions,
    reportSubStatus: ((msg: string) => void) | null,
    withThumbs: boolean,
  ): Promise<DistributionItem[]> {
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = kind === 'character' ? 'character_dist' : 'copyright_dist';
    const counts = kind === 'character' ? local.characters : local.copyrights;
    const ranked = [...counts].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );

    const top10: DistributionItem[] = [];
    for (
      let i = 0;
      i < ranked.length && i < LOCAL_TOP_LEVEL_SCAN_LIMIT && top10.length < 10;
      i += LOCAL_TOP_LEVEL_BATCH
    ) {
      const batch = ranked.slice(i, i + LOCAL_TOP_LEVEL_BATCH);
      const flags = await getTopLevelFlags(
        this.rateLimiter,
        this.db,
        batch.map(([tag]) => tag),
      );
      for (const [tag, count] of batch) {
        if (top10.length >= 10) break;
        if (flags.get(tag) === false) continue;
        top10.push({
          name: tag.replace(/_/g, ' '),
          tagName: tag,
          count,
          frequency: count / local.rows,
          thumb: null,
          isOther: false,
        });
      }
    }

    await this.attachSubTagBreakdownsFrom(
      top10,
      new Set(counts.keys()),
      async sub => counts.get(sub) ?? 0,
    );

    // Others = the user's posts − Σ top 10; see getCharacterDistribution.
    const sum = top10.reduce((acc, item) => acc + item.count, 0);
    const others = Math.max(0, local.rows - sum);
    if (others > 0) {
      top10.push({
        name: 'Others',
        tagName: '',
        count: others,
        frequency: 0,
        thumb: '',
        isOther: true,
      });
    }

    await this.carryOverThumbs(
      cacheKey,
      uploaderId,
      top10,
      kind === 'character',
    );
    const shown = await this.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      top10,
      false,
    );
    await this.attachThumbs(
      cacheKey,
      uploaderId,
      shown,
      userInfo,
      reportSubStatus,
      true,
      withThumbs,
    );
    return shown;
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
  private async attachSubTagBreakdowns(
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
    await this.attachSubTagBreakdownsFrom(top10, userTagNames, sub =>
      counts.lookup(`${countQueryPrefix} ${sub}`),
    );
  }

  /**
   * {@link attachSubTagBreakdowns} given the tags the user has and how to
   * count one: `/counts/posts.json` there, the local rows' counts on the
   * local path (T-406).
   */
  private async attachSubTagBreakdownsFrom(
    top10: DistributionItem[],
    userTagNames: Set<string>,
    subCount: (sub: string) => Promise<number>,
  ): Promise<void> {
    const topLevelNames = top10
      .map(t => t.tagName)
      .filter((n): n is string => typeof n === 'string' && n.length > 0);
    if (topLevelNames.length === 0) return;

    const subsByParent = await fetchSubTagsForParents(
      this.rateLimiter,
      this.db,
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
    await this.mapConcurrent([...subsToFetch], 5, async sub => {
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
  async getFavCopyrightDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    onCountProgress?: CountProgress,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    const uploaderId = parseInt(userInfo.id || '0');
    const normalizedName = userInfo.name.replace(/ /g, '_');

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
      FAV_COPY_KEY,
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (cached) {
      const pool = await this.tryGetCachedStats<FavCopyPool>(
        FAV_COPY_POOL_KEY,
        uploaderId,
        false,
        getCountCacheTtlMs(),
      );
      if (!pool || !favCopyPoolIncomplete(pool)) return cached;
      return this.finishFavCopy(
        pool,
        userInfo,
        reportSubStatus,
        onCountProgress,
      );
    }

    // limit=1000: see comment in getCharacterDistribution.
    const url = `/related_tag.json?commit=Search&search[category]=3&search[order]=Frequency&search[query]=ordfav:${encodeURIComponent(normalizedName)}&limit=1000`;

    try {
      const resp = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
        return this.failedLoad(FAV_COPY_KEY);

      const tags: DanbooruRelatedTag[] = resp.related_tags;

      // Dynamic candidate pool — same shape as getCopyrightDistribution.
      // N is the fav-owner's *upload* count; the fav-count itself isn't
      // strictly the right scale, but it's the only one we already have
      // cached and it's monotone-correlated with fav breadth in practice.
      const N = await this.getTotalPostCount(userInfo);
      const {filtered: filteredCap, raw: rawCap} = copyPoolSize(N);

      // Implication data is a property of the tag name alone, so the fav tab
      // shares the same cached lookup as the user-scoped tabs.
      const filteredCandidates = (
        await this.filterTopLevelCandidates(tags.slice(0, rawCap))
      ).slice(0, filteredCap);

      const pool: FavCopyPool = {
        total: null,
        candidates: filteredCandidates.map(item => ({
          tagName: item.tag.name,
          frequency: item.frequency,
          count: null,
        })),
      };
      return await this.finishFavCopy(
        pool,
        userInfo,
        reportSubStatus,
        onCountProgress,
      );
    } catch (e: unknown) {
      log.warn('Failed to fetch fav copyright distribution', {error: e});
      return this.failedLoad(FAV_COPY_KEY);
    }
  }

  /**
   * Counts what `pool` still lacks, builds the pie, caches pie and pool
   * (unless nothing at all came back) and adds the thumbnails.
   */
  private async finishFavCopy(
    pool: FavCopyPool,
    userInfo: TargetUser,
    reportSubStatus: ((msg: string) => void) | null,
    onCountProgress?: CountProgress,
  ): Promise<DistributionItem[]> {
    const uploaderId = parseInt(userInfo.id || '0');
    await this.countFavCopyPool(
      pool,
      userInfo,
      reportSubStatus,
      onCountProgress,
    );
    const items = buildFavCopyItems(pool);
    const learntNothing =
      pool.total === null && pool.candidates.every(c => c.count === null);

    // Reuse unchanged thumbs before this write replaces the cache (L-2).
    await this.carryOverThumbs(FAV_COPY_KEY, uploaderId, items);
    if (uploaderId && !learntNothing) {
      await this.saveStats(FAV_COPY_POOL_KEY, uploaderId, pool);
    }
    const shown = await this.cacheUnlessPartial(
      FAV_COPY_KEY,
      uploaderId,
      items,
      learntNothing,
    );
    await this.enrichThumbnails(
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
  private async countFavCopyPool(
    pool: FavCopyPool,
    userInfo: TargetUser,
    reportSubStatus: ((msg: string) => void) | null,
    onCountProgress?: CountProgress,
  ): Promise<void> {
    const prefix = `fav:${(userInfo.name ?? '').replace(/ /g, '_')}`;
    const counts = this.countBatch();
    const missing = pool.candidates.filter(c => c.count === null);
    const progress = countTicker(
      missing.length + (pool.total === null ? 1 : 0),
      onCountProgress,
    );
    await this.mapConcurrent(missing, 6, async c => {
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

  /**
   * The At a glance tag card of `tag` (v10): the tag's uploader ranking
   * (one report, `group_limit=200`; none for a logged-out viewer) and its
   * post count (`/tags.json`), cached for the page within the count TTL.
   * The user's own posts of the tag come from the report, else from
   * `knownUserPosts` (the local rows), else from one `user:<name> <tag>`
   * count (2 terms).
   */
  getTagRankCard(
    userName: string,
    tag: string,
    knownUserPosts: number | null = null,
  ): Promise<TagRankCardData> {
    return loadTagRankCard(
      tag,
      userName,
      {
        fetchJson: async url => {
          const resp = await this.rateLimiter.fetch(url, {
            headers: {Accept: 'application/json'},
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        },
        countUserPosts: () =>
          this.fetchRemoteCount(`user:${userName.replace(/ /g, '_')} ${tag}`),
      },
      {
        anonymous: isAnonymousViewer(),
        knownUserPosts,
        to: defaultReportTo(),
        ttlMs: getCountCacheTtlMs(),
      },
    );
  }

  /**
   * The preview popover's profile card (v10 stage 4, `core/profile-card.ts`):
   * from the synced rows when they qualify for the local pies (one request,
   * the picture's), else from two reports for a logged-in viewer, else
   * from four counts with no monthly line. The top character and copyright
   * are the pies' when cached. Kept in piestats `profile_card` for the count
   * TTL; a card with a lost part is not kept.
   * @param total The user's uploads (the profile's count).
   */
  async getProfileCard(
    userInfo: TargetUser,
    total: number,
    forceRefresh = false,
  ): Promise<ProfileCardData> {
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'profile_card';
    const cached = await this.keptProfileCard(uploaderId, forceRefresh);
    if (cached) return cached;

    const local =
      uploaderId && (await this.getLocalDistributions(uploaderId))
        ? await this.getRowSnapshot(uploaderId)
        : null;
    const known = await this.cachedTopTags(uploaderId);
    // Undefined: its post counts were lost, so the card is not kept.
    const signature = local
      ? await this.signatureCharacter(uploaderId, local.signature)
      : null;
    const counts = this.countBatch();
    const card = await loadProfileCard(
      userInfo.name.replace(/ /g, '_'),
      total,
      {
        fetchJson: async url => {
          const resp = await this.rateLimiter.fetch(url, {
            headers: {Accept: 'application/json'},
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        },
        count: tags => counts.lookup(tags),
        topLevel: names => getTopLevelFlags(this.rateLimiter, this.db, names),
        formsOf: async tag => (await this.formsOf([tag])).get(tag),
      },
      {
        local: local
          ? {
              local: local.local,
              days: local.days,
              best: local.candidates,
              copyrightsOf: tag => copyrightsOfCharacter(local.signature, tag),
              picturesOf: async tag =>
                pickSignaturePictures(
                  local.signature,
                  'character',
                  tag,
                  (await this.formsOf([tag])).get(tag),
                  {live: true},
                ),
            }
          : null,
        known,
        signature: signature ?? null,
        anonymous: isAnonymousViewer(),
        to: defaultReportTo(),
        now: new Date(),
        zone: accountIanaZone(),
      },
    );
    if (card.partial || signature === undefined) {
      log.warn('Profile card partial, not cached', {user: userInfo.name});
    } else if (uploaderId) {
      await this.saveStats(cacheKey, uploaderId, card);
    }
    return card;
  }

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
  async getArtistDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    onCountProgress?: CountProgress,
    onEstimate?: (items: DistributionItem[]) => void,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'artist_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
      cacheKey,
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (cached) return cached;

    const local = await this.getLocalSourceCounts(uploaderId);
    if (local) {
      const items = await this.localArtistDistribution(userInfo, local);
      this.followWithThumbnails(cacheKey, uploaderId, items, userInfo, true);
      return items;
    }

    const normalizedName = userInfo.name.replace(/ /g, '_');
    // limit=1000: see comment in getCharacterDistribution.
    const url = `/related_tag.json?commit=Search&search[category]=1&search[order]=Frequency&search[query]=user:${encodeURIComponent(normalizedName)}&limit=1000`;

    try {
      const resp = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!resp || !resp.related_tags || !Array.isArray(resp.related_tags))
        return this.failedLoad(cacheKey);

      const tags: DanbooruRelatedTag[] = resp.related_tags;
      const N = await this.getTotalPostCount(userInfo);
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
      await this.mapConcurrent(candidates, 6, async obj => {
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
      await this.carryOverThumbs(cacheKey, uploaderId, items);
      const shown = await this.cacheUnlessPartial(
        cacheKey,
        uploaderId,
        items,
        counts.failed,
      );

      this.followWithThumbnails(
        cacheKey,
        uploaderId,
        shown,
        userInfo,
        !counts.failed,
      );

      return shown;
    } catch (e: unknown) {
      log.warn('Failed to fetch artist distribution', {error: e});
      return this.failedLoad(cacheKey);
    }
  }

  /**
   * The Artist pie from the local rows (fields version 4): artists ranked
   * by their exact count, the remote path's left-out names skipped
   * (`NOT_AN_ARTIST`), the top ten, Others = the uploads − their sum
   * (clamped at 0: a co-credited post counts in two slices). Cached with the
   * thumbnails known so far; the caller sees to the missing ones.
   */
  private async localArtistDistribution(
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
    await this.carryOverThumbs(cacheKey, uploaderId, items);
    return this.cacheUnlessPartial(cacheKey, uploaderId, items, false);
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
  async prepareLocalPieTabs(userInfo: TargetUser): Promise<{
    artist: DistributionItem[];
    source: DistributionItem[];
    artistIsNew: boolean;
  } | null> {
    const uploaderId = parseInt(userInfo.id || '0');
    try {
      const local = await this.getLocalSourceCounts(uploaderId);
      if (!local) return null;
      const artistIsNew =
        (await this.getStats('artist_dist', uploaderId)) === null;
      const artist = await this.localArtistDistribution(userInfo, local);
      this.deferredThumbs.set('artist_dist', {items: artist, persist: true});
      return {
        artist,
        source: await this.localSourceDistribution(uploaderId, local),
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
  async getSourceDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    // The heavy distributions' signature; nothing here is slow to report.
    _reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    const uploaderId = parseInt(userInfo.id || '0');
    if (!uploaderId) return [];
    const cacheKey = 'source_dist';
    const cached = await this.tryGetCachedStats<DistributionItem[]>(
      cacheKey,
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (cached) return cached;
    const local = await this.getLocalSourceCounts(uploaderId);
    return local ? this.localSourceDistribution(uploaderId, local) : [];
  }

  /** The Source pie from the local rows, cached. */
  private async localSourceDistribution(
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
    return this.cacheUnlessPartial('source_dist', uploaderId, items, false);
  }

  /**
   * Fetches top posts per rating (G/S/Q/E) in parallel using API.
   * Cached in piestats; refreshCriticalStats() passes forceRefresh=true so the
   * cache is populated on every sync and dashboard reads are free.
   * @param {!Object} userInfo The user's info object.
   * @param {boolean} forceRefresh Bypass cache and re-fetch.
   * @return {!Promise<{g: ?Object, s: ?Object, q: ?Object, e: ?Object}>} Top post per rating.
   */
  async getTopPostsByType(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
  ): Promise<PostsByRating> {
    if (!userInfo.name) return {g: null, s: null, q: null, e: null};

    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'top_posts_by_type';

    const cached = await this.tryGetCachedStats<{
      g: DanbooruPost | null;
      s: DanbooruPost | null;
      q: DanbooruPost | null;
      e: DanbooruPost | null;
    }>(cacheKey, uploaderId, forceRefresh);
    if (cached) return cached;

    // Helper for fetching 1 top post. An empty result is a real "none";
    // a non-OK reply or a throw marks the run failed (see cacheUnlessPartial).
    let failed = false;
    const fetchTop = async (
      ratingTag: string,
      extraQuery: string = '',
    ): Promise<DanbooruPost | null> => {
      try {
        // Use tags=... order:score rating:x status:active limit=1
        // status:active excludes banned/deleted posts that would render as a
        // blank thumbnail cell.
        const normalizedName = userInfo.name.replace(/ /g, '_');
        const query = `user:${normalizedName} order:score rating:${ratingTag} status:active ${extraQuery}`;
        const url = `/posts.json?tags=${encodeURIComponent(query)}&limit=1&only=id,preview_file_url,file_url,media_asset[variants],rating,score,fav_count,created_at,tag_string_artist,tag_string_copyright,tag_string_character`;
        const r = await this.rateLimiter.fetch(url);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const resp = await r.json();
        if (Array.isArray(resp) && resp.length > 0) {
          return resp[0];
        }
      } catch (e: unknown) {
        log.warn('Failed to fetch top post for rating', {ratingTag, error: e});
        failed = true;
      }
      return null;
    };

    const [g, s, q, e] = await Promise.all([
      fetchTop('g'),
      fetchTop('s'),
      fetchTop('q'),
      fetchTop('e'),
    ]);

    return this.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      failed ? {g, s, q, e, failed} : {g, s, q, e},
      failed,
    );
  }

  /**
   * The best scored upload of the last 7 days for each rating (G/S/Q/E), in
   * parallel: `user:X order:score rating:<r> age:<1w status:active`, two
   * counted terms, so a logged-out viewer gets it too. Cached in piestats;
   * refreshCriticalStats() passes forceRefresh=true so the cache is filled
   * on every sync and dashboard reads are free.
   */
  async getRecentPopularPosts(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
  ): Promise<PostsByRating> {
    if (!userInfo.name) return {g: null, s: null, q: null, e: null};

    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'recent_popular_posts';

    const cached = await this.tryGetCachedStats<Partial<PostsByRating>>(
      cacheKey,
      uploaderId,
      forceRefresh,
    );
    // One saved before v10.2 holds an SFW and an NSFW post: asked again.
    if (cached && 'g' in cached) return cached as PostsByRating;

    let failed = false; // see cacheUnlessPartial
    const fetchTop = async (
      rating: PostRating,
    ): Promise<DanbooruPost | null> => {
      try {
        const normalizedName = userInfo.name.replace(/ /g, '_');
        // status:active excludes banned/deleted posts that would render as a
        // blank thumbnail cell.
        const query = `user:${normalizedName} order:score rating:${rating} age:<1w status:active`;
        const url = `/posts.json?tags=${encodeURIComponent(query)}&limit=1&only=id,preview_file_url,file_url,media_asset[variants],rating,score,fav_count,created_at,tag_string_artist,tag_string_copyright,tag_string_character`;
        const r = await this.rateLimiter.fetch(url);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const resp = await r.json();
        if (Array.isArray(resp) && resp.length > 0) {
          return resp[0];
        }
      } catch (e: unknown) {
        log.warn('Failed to fetch recent top post', {rating, error: e});
        failed = true;
      }
      return null;
    };

    const [g, s, q, e] = await Promise.all(POST_RATINGS.map(fetchTop));

    return this.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      failed ? {g, s, q, e, failed} : {g, s, q, e},
      failed,
    );
  }

  /**
   * Fetches a user's most-recent uploads for the preview popover grid as
   * lightweight PostPreview view-models. Real-time: no DB storage, no cache.
   * Two parallel requests — recent posts (`status:any` so deleted/pending/
   * flagged are included) and the user's appealed post ids (`status:appealed`
   * has no per-post API flag, so it is resolved separately).
   * @param {!TargetUser} userInfo The user to fetch for.
   * @param {number} limit Max posts to return (default 20).
   * @return {!Promise<!Array<PostPreview>>} Newest-first previews; [] on error.
   */
  async getRecentPostsPreview(
    userInfo: TargetUser,
    limit = 20,
  ): Promise<PostPreview[]> {
    if (!userInfo.name) return [];
    const normalizedName = userInfo.name.replace(/ /g, '_');
    const {postsUrl, appealedUrl} = buildPreviewPostUrls(normalizedName, limit);
    // Mintag (uploader tag-laziness) needs the upload versions' added_tags;
    // id-based, so skip it when the numeric id is missing — the grid still
    // renders, those posts just stay unflagged (fail-open).
    const versionsUrl = userInfo.id
      ? buildMintagVersionsUrl(userInfo.id, limit)
      : null;

    try {
      const [posts, appealed, versions] = await Promise.all([
        this.rateLimiter.fetch(postsUrl).then(r => r.json()),
        this.rateLimiter
          .fetch(appealedUrl)
          .then(r => r.json())
          .catch(() => []),
        versionsUrl
          ? this.rateLimiter
              .fetch(versionsUrl)
              .then(r => r.json())
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      if (!Array.isArray(posts)) return [];
      const appealedIds = new Set<number>(
        (Array.isArray(appealed) ? appealed : []).map(
          (p: DanbooruPost) => p.id,
        ),
      );
      const tagCounts = buildUploaderTagCounts(
        Array.isArray(versions) ? versions : [],
      );
      return posts.map((p: DanbooruPost) => ({
        ...toPostPreview(p, appealedIds),
        uploaderTagCount: tagCounts.get(p.id),
      }));
    } catch (e: unknown) {
      log.warn('Failed to fetch recent posts preview', {
        user: userInfo.name,
        error: e,
      });
      return [];
    }
  }

  /**
   * The user's most recent uploads as {@link WindowPoint}s for the "At a
   * glance" pane — one `/posts.json` request, cached in piestats under
   * `recent_window` with the count-cache TTL. A failed or empty fetch returns
   * `[]` and is not cached; the caller falls back to the local window.
   * @param {!TargetUser} userInfo The user to fetch for.
   * @param {number} limit How many recent uploads (default 200).
   * @param {boolean} forceRefresh Bypass the cache (SWR revalidate).
   * @return {!Promise<!Array<!WindowPoint>>} Newest-first points.
   */
  async getRecentUploadWindow(
    userInfo: TargetUser,
    limit = WINDOW_SIZE,
    forceRefresh = false,
  ): Promise<WindowPoint[]> {
    if (!userInfo.name) return [];
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'recent_window';
    const cached = await this.tryGetCachedStats<WindowPoint[]>(
      cacheKey,
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (cached) return cached;

    const normalizedName = userInfo.name.replace(/ /g, '_');
    try {
      const posts = await this.rateLimiter
        .fetch(buildRecentWindowUrl(normalizedName, limit))
        .then(r => r.json());
      if (!Array.isArray(posts) || !posts.length) return [];
      const points = posts.map((p: DanbooruPost) =>
        danbooruPostToWindowPoint(p),
      );
      if (uploaderId) await this.saveStats(cacheKey, uploaderId, points);
      return points;
    } catch (e: unknown) {
      log.warn('Failed to fetch recent upload window', {
        user: userInfo.name,
        error: e,
      });
      return [];
    }
  }

  /**
   * Of the given (mintagged) post ids, returns those that look "abandoned":
   * their v2 landed at least {@link ABANDONED_GAP_MS} after v1, i.e. the
   * upload sat under-tagged before someone else stepped in (vs. the
   * competitive-tagging race, where v2 follows v1 almost immediately).
   *
   * One {@link buildPostVersionsUrl} request per id, run with
   * {@link mapConcurrent}; per-post failures degrade to "not abandoned"
   * (fail-open). Called as a background pass after the grid renders, so the
   * red escalation pops in without blocking section A.
   * @param {!Array<number>} postIds Mintagged post ids to inspect.
   * @return {!Promise<!Set<number>>} The subset whose v1→v2 gap is abandoned.
   */
  async getAbandonedPostIds(postIds: number[]): Promise<Set<number>> {
    if (!postIds.length) return new Set();
    const flags = await this.mapConcurrent(
      postIds,
      6,
      async (postId: number) => {
        try {
          const rows = await this.rateLimiter
            .fetch(buildPostVersionsUrl(postId))
            .then(r => r.json());
          return Array.isArray(rows) && isAbandonedByGap(rows) ? postId : null;
        } catch (e: unknown) {
          log.warn('Abandoned-gap lookup failed', {postId, error: e});
          return null;
        }
      },
    );
    return new Set(flags.filter((id): id is number => id !== null));
  }

  /**
   * Fetches the user's most-recent activity across 11 feed types (post upload
   * + tag edit + note/wiki/artist/commentary/pool version edits +
   * forum/approval/comment/appeal) for the preview popover's distribution
   * strip. Each type is one `limit&only=ts` request, run with
   * {@link mapConcurrent}; the merged feed keeps the most-recent `limit`
   * segments. Real-time: no DB storage, no cache (the ui popover applies its
   * own 60s cache + in-flight dedupe).
   *
   * Requires the numeric `userInfo.id` — every search param here is id-based
   * (`updater_id`/`creator_id`/`user_id`); returns an empty distribution if
   * it is missing. Per-type failures degrade gracefully to no segments.
   *
   * Commentary is filtered: a post uploaded *with* commentary auto-creates a
   * v1 ArtistCommentaryVersion in the same transaction, which would
   * double-count the upload as commentary work. Those upload-coupled v1s are
   * dropped via {@link filterUploadCoupledCommentary} after looking up the
   * relevant posts' upload times.
   * @param {!TargetUser} userInfo The user to fetch for.
   * @param {number} limit Max segments in the merged feed (default 100).
   * @return {!Promise<!ActivityDistribution>} Merged feed + per-type counts.
   */
  async getActivityDistribution(
    userInfo: TargetUser,
    limit = 100,
  ): Promise<ActivityDistribution> {
    const userId = userInfo.id;
    if (!userId) return mergeRecentActivity([], limit);

    // post_versions is split by `is_new`: the version created at upload
    // (`upload`) vs. later tag/metadata edits (`edit`). Two requests, since
    // `search[is_new]` filters server-side (per the post_versions search UI).
    const v = (type: ActivityType, endpoint: string, extra?: string) => ({
      type,
      endpoint,
      param: 'updater_id',
      extra,
    });
    const descriptors: ActivityDescriptor[] = [
      v('upload', '/post_versions.json', 'search[is_new]=true'),
      v('edit', '/post_versions.json', 'search[is_new]=false'),
      v('note', '/note_versions.json'),
      v('wiki', '/wiki_page_versions.json'),
      v('artist', '/artist_versions.json'),
      v('commentary', '/artist_commentary_versions.json'),
      v('pool', '/pool_versions.json'),
      {type: 'forum', endpoint: '/forum_posts.json', param: 'creator_id'},
      {type: 'approval', endpoint: '/post_approvals.json', param: 'user_id'},
      {type: 'comment', endpoint: '/comments.json', param: 'creator_id'},
      {type: 'appeal', endpoint: '/post_appeals.json', param: 'creator_id'},
    ];

    const perType = await this.mapConcurrent(descriptors, 6, async d => {
      if (d.type === 'upload')
        return this.fetchUploadActivity(d, userId, limit);
      if (d.type === 'commentary') {
        return this.fetchCommentaryActivity(d, userId, limit);
      }
      if (d.type === 'comment') {
        return this.fetchCommentActivity(d, userId, limit);
      }
      return this.fetchActivityType(d, userId, limit);
    });
    return mergeRecentActivity(perType, limit);
  }

  /**
   * Upload activity (post_versions, is_new=true) → segments retyped to
   * `suspicious` when the post is deleted, flagged, carries a suspicious tag
   * (`SUSPICIOUS_UPLOAD_TAGS`) or is heavily downvoted (one
   * batch {@link fetchPostBadnessMeta} lookup over the segments' post ids).
   * See {@link classifyUploadType}. Suspicious segments keep their `postId`
   * so the legend can link straight to the flagged posts.
   */
  private async fetchUploadActivity(
    d: ActivityDescriptor,
    userId: string,
    limit: number,
  ): Promise<ActivitySegment[]> {
    try {
      const url =
        `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
        `${d.extra ? `&${d.extra}` : ''}&limit=${limit}` +
        '&only=id,post_id,updated_at,created_at';
      const rows = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!Array.isArray(rows)) return [];
      const segs = rows.map(
        (r: {post_id?: number; updated_at?: string; created_at?: string}) => ({
          postId: r.post_id ?? -1,
          ts: Date.parse(r.updated_at ?? r.created_at ?? ''),
        }),
      );
      const meta = await this.fetchPostBadnessMeta(segs.map(s => s.postId));
      return segs.map(s => {
        const type = classifyUploadType(meta.get(s.postId));
        // upload → gallery #post_<postId>; suspicious carries postId for the
        // id: list (its anchor is derived from suspiciousPostIds instead).
        return type === 'suspicious'
          ? {type, ts: s.ts, postId: s.postId}
          : {type, ts: s.ts, anchorId: s.postId};
      });
    } catch (e: unknown) {
      log.warn('Activity feed fetch failed', {type: 'upload', error: e});
      return [];
    }
  }

  /**
   * Comment activity → segments retyped to `suspicious` when the comment is
   * heavily downvoted (see {@link classifyCommentType}). Fetches `score` and
   * `post_id` alongside the timestamp; a suspicious comment keeps the id of
   * the post it sits on so the legend's link can surface that post.
   */
  private async fetchCommentActivity(
    d: ActivityDescriptor,
    userId: string,
    limit: number,
  ): Promise<ActivitySegment[]> {
    try {
      const url =
        `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
        `&limit=${limit}&only=id,post_id,score,created_at`;
      const rows = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!Array.isArray(rows)) return [];
      return rows.map(
        (r: {
          id?: number;
          post_id?: number;
          score?: number;
          created_at?: string;
        }) => {
          const type = classifyCommentType(r.score);
          const ts = Date.parse(r.created_at ?? '');
          // suspicious → postId for the id: list (gallery anchor); a normal
          // comment → anchorId = comment id for `#comment_<id>` on /comments.
          return type === 'suspicious' && r.post_id
            ? {type, ts, postId: r.post_id}
            : {type, ts, anchorId: r.id};
        },
      );
    } catch (e: unknown) {
      log.warn('Activity feed fetch failed', {type: 'comment', error: e});
      return [];
    }
  }

  /**
   * Maps post ids → {@link UploadMeta} (deleted/flagged/score/tags) in one
   * `status:any` batch query so deleted uploads still resolve.
   * `tag_string_meta` rides along so the suspicious-tag check needs no second
   * request (all `SUSPICIOUS_UPLOAD_TAGS` are Meta-category). Capped at the
   * `/posts.json` limit (200); misses leave a segment unflagged (fail-open).
   */
  private async fetchPostBadnessMeta(
    postIds: number[],
  ): Promise<Map<number, UploadMeta>> {
    const unique = [...new Set(postIds.filter(id => id > 0))].slice(0, 200);
    const map = new Map<number, UploadMeta>();
    if (unique.length === 0) return map;
    try {
      const query = `id:${unique.join(',')} status:any`;
      const url =
        `/posts.json?tags=${encodeURIComponent(query)}` +
        `&limit=${unique.length}` +
        '&only=id,is_deleted,is_flagged,score,tag_string_meta';
      const rows = await this.rateLimiter.fetch(url).then(r => r.json());
      if (Array.isArray(rows)) {
        for (const p of rows as Array<{
          id?: number;
          is_deleted?: boolean;
          is_flagged?: boolean;
          score?: number;
          tag_string_meta?: string;
        }>) {
          if (p.id !== undefined) {
            map.set(p.id, {
              isDeleted: !!p.is_deleted,
              isFlagged: !!p.is_flagged,
              score: p.score,
              metaTags: p.tag_string_meta,
            });
          }
        }
      }
    } catch (e: unknown) {
      log.warn('Post badness lookup failed', {count: unique.length, error: e});
    }
    return map;
  }

  /**
   * Fetches one activity feed type as `{type, ts}` segments. `ts` prefers
   * `updated_at` (merge-window edits land on the latest touch) and falls back
   * to `created_at`. `extra` appends an extra search clause (e.g.
   * `search[is_new]=false`). Returns `[]` on any failure so one dead endpoint
   * never sinks the whole strip.
   */
  private async fetchActivityType(
    d: ActivityDescriptor,
    userId: string,
    limit: number,
  ): Promise<ActivitySegment[]> {
    try {
      const url =
        `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
        `${d.extra ? `&${d.extra}` : ''}&limit=${limit}` +
        '&only=id,updated_at,created_at';
      const rows = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!Array.isArray(rows)) return [];
      return rows.map(
        (r: {id?: number; updated_at?: string; created_at?: string}) => ({
          type: d.type,
          ts: Date.parse(r.updated_at ?? r.created_at ?? ''),
          anchorId: r.id, // native record id → `#<prefix>_<id>` scroll target
        }),
      );
    } catch (e: unknown) {
      log.warn('Activity feed fetch failed', {type: d.type, error: e});
      return [];
    }
  }

  /**
   * Like {@link fetchActivityType} but for commentary: keeps each segment's
   * `post_id`, looks up those posts' upload times, and drops the
   * upload-coupled v1 commentary versions (see
   * {@link filterUploadCoupledCommentary}).
   */
  private async fetchCommentaryActivity(
    d: ActivityDescriptor,
    userId: string,
    limit: number,
  ): Promise<ActivitySegment[]> {
    try {
      const url =
        `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
        `&limit=${limit}&only=id,post_id,updated_at,created_at`;
      const rows = await this.rateLimiter.fetch(url).then(r => r.json());
      if (!Array.isArray(rows)) return [];
      const segments: CommentarySegment[] = rows.map(
        (r: {
          id?: number;
          post_id?: number;
          updated_at?: string;
          created_at?: string;
        }) => ({
          type: 'commentary',
          postId: r.post_id ?? -1,
          ts: Date.parse(r.updated_at ?? r.created_at ?? ''),
          anchorId: r.id, // commentary version id → #artist_commentary_version_<id>
        }),
      );
      const uploadTimes = await this.fetchPostUploadTimes(
        segments.map(s => s.postId),
      );
      return filterUploadCoupledCommentary(segments, uploadTimes);
    } catch (e: unknown) {
      log.warn('Activity feed fetch failed', {type: 'commentary', error: e});
      return [];
    }
  }

  /**
   * Maps post ids → upload time (epoch ms, from `created_at`) in one
   * `status:any` batch query (`id:` comma list so deleted uploads still
   * resolve). Used to detect upload-coupled commentary. Capped at the
   * `/posts.json` limit (200); any commentary beyond that is simply kept
   * (fail-open). Returns an empty map on no ids or failure.
   */
  private async fetchPostUploadTimes(
    postIds: number[],
  ): Promise<Map<number, number>> {
    const unique = [...new Set(postIds.filter(id => id > 0))].slice(0, 200);
    const map = new Map<number, number>();
    if (unique.length === 0) return map;
    try {
      const query = `id:${unique.join(',')} status:any`;
      const url =
        `/posts.json?tags=${encodeURIComponent(query)}` +
        `&limit=${unique.length}&only=id,created_at`;
      const rows = await this.rateLimiter.fetch(url).then(r => r.json());
      if (Array.isArray(rows)) {
        for (const p of rows as Array<{id?: number; created_at?: string}>) {
          const ts = Date.parse(p.created_at ?? '');
          if (p.id !== undefined && Number.isFinite(ts)) map.set(p.id, ts);
        }
      }
    } catch (e: unknown) {
      log.warn('Post upload-time lookup failed', {
        count: unique.length,
        error: e,
      });
    }
    return map;
  }

  /**
   * A random upload for each rating asked (all four unless `ratings` names
   * some: 🔄 asks for the one being shown), in parallel.
   */
  async getRandomPosts(
    userInfo: TargetUser,
    ratings: readonly PostRating[] = POST_RATINGS,
  ): Promise<Partial<PostsByRating>> {
    if (!userInfo.name) return {};
    let failed = false;

    const fetchRandom = async (
      rating: PostRating,
    ): Promise<DanbooruPost | null> => {
      try {
        const normalizedName = userInfo.name.replace(/ /g, '_');
        // status:active excludes banned/deleted posts — without it, random
        // could land on a banned post and render an empty card (user report).
        const query = `user:${normalizedName} rating:${rating} status:active`;
        const url = `/posts/random.json?tags=${encodeURIComponent(query)}&only=id,preview_file_url,file_url,media_asset[variants],rating,score,fav_count,created_at,tag_string_artist,tag_string_copyright,tag_string_character`;
        const r = await this.rateLimiter.fetch(url);
        // No post matches: Danbooru's answer for "none", not a failure.
        if (r.status === 404) return null;
        if (r.ok === false) throw new Error(`HTTP ${r.status}`);
        const resp = await r.json();
        if (resp && resp.id) {
          return resp;
        }
      } catch (e: unknown) {
        log.warn('Failed to fetch random post', {rating, error: e});
        failed = true;
      }
      return null;
    };

    const posts: Partial<PostsByRating> = {};
    await Promise.all(
      ratings.map(async rating => {
        posts[rating] = await fetchRandom(rating);
      }),
    );
    if (failed) posts.failed = true;
    return posts;
  }

  /**
   * Fetches data for Scatter Plot.
   * Returns minimal object array to save memory/time.
   * @param {Object} userInfo The user's info object.
   * @return {Promise<Array<{id: number, d: number, s: number, t: number, r: string}>>}
   */
  async getScatterData(userInfo: TargetUser): Promise<ScatterDataPoint[]> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return [];
    // A copy of the open's one scan (T-501): the scatter replaces its own
    // array in place after a backfill (replaceArrayContents).
    return (await this.getRowSnapshot(uploaderId)).points.slice();
  }

  /**
   * At a glance's lifetime habits (v10), from the open's one scan of the
   * rows: each upload's day as stored (the weekday and season lean), and
   * how many copyright and character tags the rows carry — null when the
   * rows cannot stand for the pies (the local pies' conditions).
   */
  async getGlanceHabits(userInfo: TargetUser): Promise<{
    days: string[];
    breadth: ProfileSummaryInput['breadth'] | null;
    sources: {life: SourceTally; lately: SourceTally} | null;
  }> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return {days: [], breadth: null, sources: null};
    const [{days, recentSourceHosts}, local, sourced] = await Promise.all([
      this.getRowSnapshot(uploaderId),
      this.getLocalDistributions(uploaderId),
      this.getLocalSourceCounts(uploaderId),
    ]);
    return {
      days,
      breadth: local
        ? {
            copyrights: local.copyrights.size,
            characters: local.characters.size,
            ...(sourced ? artistBreadth(sourced.artists) : {}),
          }
        : null,
      sources: sourced
        ? {
            life: tallySources(sourced.sourceHosts),
            lately: tallySources(recentSourceHosts),
          }
        : null,
    };
  }

  /**
   * The taste timeline: each year's uploads, its top copyrights and
   * characters, and its highest-scored upload, from the open's one scan of
   * the rows. The tags are checked as the local pies check theirs (a tag
   * that implies another is left out; the implication cache is shared), so
   * the only requests are those checks the pies have not made yet. Null
   * when the rows cannot stand for the uploads ({@link
   * getLocalDistributions}' conditions: a sync under way, a gap, rows from
   * before fields version 2).
   */
  async getTasteTimeline(userInfo: TargetUser): Promise<TasteTimeline | null> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return null;
    if (!(await this.getLocalDistributions(uploaderId))) return null;
    const {years: counts, points, days} = await this.getRowSnapshot(uploaderId);
    const years = [...counts.posts.keys()];
    const posts = years.map(year => counts.posts.get(year) ?? 0);
    const flags = await getTopLevelFlags(this.rateLimiter, this.db, [
      ...tasteCandidates(counts.copyrights),
      ...tasteCandidates(counts.characters),
    ]);
    const isTopLevel = (tag: string) => flags.get(tag) !== false;
    return {
      years,
      posts,
      best: bestPostByYear(years, points, days),
      copyright: buildTasteKind(years, posts, counts.copyrights, isTopLevel),
      character: buildTasteKind(years, posts, counts.characters, isTopLevel),
    };
  }

  /** The cached pies' first character and copyright, for the profile card. */
  private async cachedTopTags(
    uploaderId: number,
  ): Promise<ProfileCardOptions['known']> {
    const topOf = async (key: string): Promise<DistributionItem | null> => {
      if (!uploaderId) return null;
      const items = (await this.getStats(key, uploaderId)) as
        | DistributionItem[]
        | null;
      return items?.find(i => !i.isOther && i.tagName) ?? null;
    };
    const [character, copyright] = await Promise.all([
      topOf('character_dist'),
      topOf('copyright_dist'),
    ]);
    return {
      character: character?.tagName ?? null,
      copyright: copyright?.tagName ?? null,
      copyrightCount: copyright?.count,
    };
  }

  /** The kept profile card, when it can stand for a new one. */
  private async keptProfileCard(
    uploaderId: number,
    forceRefresh: boolean,
  ): Promise<ProfileCardData | null> {
    const cached = await this.tryGetCachedStats<ProfileCardData>(
      'profile_card',
      uploaderId,
      forceRefresh,
      getCountCacheTtlMs(),
    );
    if (!cached) return null;
    // A card made by another rule (an older version's) is made again.
    if (cached.rule !== PROFILE_CARD_RULE) return null;
    // A card made while logged out has no monthly line ("needs a login"):
    // not shown to a viewer who has logged in since.
    if (cached.trend.state === 'locked' && !isAnonymousViewer()) return null;
    return cached;
  }

  /**
   * Signature Characters' lead character for the profile card, as
   * {@link getSignatureTags} finds it (the same saved post counts, so a
   * dashboard opened that day has asked them already; else up to four
   * `/tags.json` requests). Null without one; undefined when the counts
   * could not be had. Either way the card names the most uploaded
   * character, and the latter is not kept, so the next open asks again.
   */
  private async signatureCharacter(
    uploaderId: number,
    rows: SignatureRows,
  ): Promise<(SignatureTag & {characters: number}) | null | undefined> {
    try {
      const names = signatureCandidates(signatureCounts(rows, 'character'));
      if (names.length === 0) return null;
      const [sizes, flags] = await Promise.all([
        this.tagSizes(SIGNATURE_SIZES_KEY, uploaderId, names),
        getTopLevelFlags(this.rateLimiter, this.db, names),
      ]);
      const built = buildSignatureKind(
        'character',
        rows,
        sizes,
        tag => flags.get(tag) !== false,
      );
      const lead = leadTag(built);
      return lead && {...lead, characters: built.signature.length};
    } catch (error: unknown) {
      log.warn('Signature character not found for the card', {error});
      return undefined;
    }
  }

  /**
   * Signature Characters: the characters, copyrights and artists whose posts
   * on Danbooru are in large part this user's uploads (`core/signature-tags.ts`).
   * The uploads come from the open's one scan of the rows; the tags' post
   * counts from `/tags.json` ({@link SIGNATURE_SIZE_BATCH} names a request,
   * only the tags with enough uploads to be drawn), kept a day in piestats
   * `signature_sizes`; those character and copyright tags are checked as the
   * pies check theirs (a tag that implies another is left out, from the map
   * too; the implication cache is shared, 50 names a request). Null when the rows cannot stand
   * for the uploads ({@link getLocalDistributions}' conditions); the artists
   * are left out below fields version 4. A post count that could not be had
   * throws: a list missing its largest tag would read as the truth.
   */
  async getSignatureTags(userInfo: TargetUser): Promise<SignatureData | null> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return null;
    const local = await this.getLocalDistributions(uploaderId);
    if (!local) return null;
    const withArtists = !!(await this.getLocalSourceCounts(uploaderId));
    const {signature: rows} = await this.getRowSnapshot(uploaderId);
    const kinds = SIGNATURE_KINDS.filter(k => k !== 'artist' || withArtists);
    const candidates = kinds.map(kind => ({
      kind,
      names: signatureCandidates(signatureCounts(rows, kind)),
    }));
    const sizes = await this.tagSizes(
      SIGNATURE_SIZES_KEY,
      uploaderId,
      candidates.flatMap(c => c.names),
    );
    const flags = await getTopLevelFlags(
      this.rateLimiter,
      this.db,
      candidates.filter(c => c.kind !== 'artist').flatMap(c => c.names),
    );
    const isTopLevel = (tag: string) => flags.get(tag) !== false;
    const data: SignatureData = {uploads: local.rows, kinds: {}};
    for (const kind of kinds) {
      const built = buildSignatureKind(kind, rows, sizes, isTopLevel);
      const lead = leadTag(built) ?? built.main;
      if (lead) {
        // The character pie has usually asked (and kept) these already.
        const forms =
          kind === 'character' ? await this.formsOf([lead.name]) : null;
        built.pictureIds = pickSignaturePictures(
          rows,
          kind,
          lead.name,
          forms?.get(lead.name),
        );
      }
      data.kinds[kind] = built;
    }
    return data;
  }

  /**
   * Uploader Type: how far the uploads are of one copyright, and how
   * many have a rare character (`core/uploader-type.ts`). Counted from the
   * open's one scan of the rows, those of the sample's year; the post counts
   * of the characters of up to 1,000 uploads are asked as
   * {@link getSignatureTags} asks its own, and kept a day (none for an
   * account the sample has the measures of). Null when the rows cannot stand
   * for the uploads.
   */
  async getUploaderType(userInfo: TargetUser): Promise<UploaderType | null> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId || !(await this.getLocalDistributions(uploaderId))) {
      return null;
    }
    // The original works are read by their artists (fields version 4).
    const withArtists = !!(await this.getLocalSourceCounts(uploaderId));
    const {signature: rows} = await this.getRowSnapshot(uploaderId);
    const sample = uploaderTypeSample(rows, withArtists, uploaderId);
    const sizes = await this.tagSizes(
      UPLOADER_TYPE_SIZES_KEY,
      uploaderId,
      sample.unsized,
    );
    return buildUploaderType(rows, sample, sizes);
  }

  /** The names of the users with these ids, as Danbooru writes them. */
  async getUserNames(ids: number[]): Promise<Map<number, string>> {
    const query = new URLSearchParams({
      'search[id]': ids.join(','),
      only: 'id,name',
      limit: String(ids.length),
    });
    const resp = await this.rateLimiter.fetch(`/users.json?${query}`, {
      headers: {Accept: 'application/json'},
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const users = (await resp.json()) as Array<{id: number; name: string}>;
    // `User#pretty_name`: an underscore within a name reads as a space.
    return new Map(
      users.map(user => [
        user.id,
        user.name.replace(/([^_])_+(?=[^_])/g, '$1 '),
      ]),
    );
  }

  /**
   * The post counts of `names`, from the day's saved ones and, for the
   * names those lack, from Danbooru. The saved set keeps its day, so a tag
   * that newly needs a count does not put off the others' refresh.
   *
   * A count of 0 is no count: a tag on one of the user's uploads has a post,
   * so a 0 is a tag renamed or aliased since the rows were stored (Danbooru
   * keeps the old name, emptied), and its callers leave such a tag out.
   * The names asked that got no count are saved beside the counts (`none`)
   * and not asked again that day: asked at every open, one lost request
   * for them failed a call whose counts were all at hand. A 0 saved among
   * the counts (before the list was kept) is still asked for.
   *
   * A batch lost to a 429, a 5xx or the network is asked once more. When it
   * is lost again nothing more is sent, what did arrive is saved, so that
   * the next call asks only for the rest, and the call throws: lists and
   * shares made from a part of the counts would read as the truth.
   */
  private async tagSizes(
    key: typeof SIGNATURE_SIZES_KEY | typeof UPLOADER_TYPE_SIZES_KEY,
    uploaderId: number,
    names: string[],
  ): Promise<Map<string, number>> {
    const saved = (await this.getStats(key, uploaderId)) as {
      at: number;
      sizes: Record<string, unknown>;
      none?: unknown;
    } | null;
    const age = saved ? Date.now() - saved.at : -1;
    const fresh = !!saved && age >= 0 && age < SIGNATURE_SIZES_TTL_MS;
    const sizes = new Map<string, number>();
    const keep = (name: unknown, posts: unknown) => {
      if (typeof name === 'string' && typeof posts === 'number' && posts > 0) {
        sizes.set(name, posts);
      }
    };
    if (fresh && saved.sizes && typeof saved.sizes === 'object') {
      for (const [name, posts] of Object.entries(saved.sizes)) {
        keep(name, posts);
      }
    }
    const none = new Set<string>(
      fresh && Array.isArray(saved.none)
        ? saved.none.filter(name => typeof name === 'string')
        : [],
    );
    const missing = [...new Set(names)].filter(
      name => !sizes.has(name) && !none.has(name),
    );
    if (missing.length === 0) return sizes;
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += SIGNATURE_SIZE_BATCH) {
      batches.push(missing.slice(i, i + SIGNATURE_SIZE_BATCH));
    }
    const ask = async (batch: string[]) => {
      const url =
        `/tags.json?search[name_comma]=${encodeURIComponent(batch.join(','))}` +
        `&only=name,post_count&limit=${batch.length}`;
      const resp = await this.rateLimiter.fetch(url, {
        headers: {Accept: 'application/json'},
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const list: unknown = await resp.json();
      if (!Array.isArray(list)) throw new Error('Not a list of tags');
      for (const tag of list as Array<{name?: unknown; post_count?: unknown}>) {
        keep(tag?.name, tag?.post_count);
      }
      for (const name of batch) if (!sizes.has(name)) none.add(name);
    };
    let answered = 0;
    let lost: {error: unknown} | null = null;
    await this.mapConcurrent(batches, 3, async batch => {
      if (lost) return;
      try {
        try {
          await ask(batch);
        } catch (first: unknown) {
          if (classifySyncFetchError(first) === 'fatal') throw first;
          await ask(batch);
        }
        answered++;
      } catch (error: unknown) {
        lost ??= {error};
      }
    });
    if (answered > 0) {
      await this.saveStats(key, uploaderId, {
        at: fresh ? saved.at : Date.now(),
        sizes: Object.fromEntries(sizes),
        none: [...none],
      });
    }
    if (lost) throw (lost as {error: unknown}).error;
    return sizes;
  }

  /**
   * The lead tag's picture, in one `id:` lookup: from the first group of
   * posts with an image Danbooru gives (a post the viewer may not see has
   * none), its first `solo` one, else its first.
   */
  async getSignaturePicture(
    groups: number[][],
  ): Promise<{id: number; url: string} | null> {
    const ids = groups.flat();
    if (ids.length === 0) return null;
    const posts = await this.fetchThumbnailPosts(
      `/posts.json?tags=${encodeURIComponent(`id:${ids.join(',')}`)}` +
        `&limit=${ids.length}&only=id,score,tag_count_character,tag_string_general,preview_file_url,media_asset[variants]`,
    );
    return shownPicture(groups, posts);
  }

  /** The tags that imply each of `characters`, kept 180 days. */
  private formsOf(characters: string[]) {
    return fetchSubTagsForParents(this.rateLimiter, this.db, characters);
  }

  /**
   * The user's rows read once for the dashboard (T-501): the summary, the
   * monthly chart, the scatter and the local pies all derive from it, so an
   * open reads `posts` once instead of four times. Kept for
   * {@link ROW_SNAPSHOT_MEMO_MS} and dropped when the rows change
   * ({@link forgetLocalRows}); a failed read is not kept.
   */
  private getRowSnapshot(uploaderId: number): Promise<RowSnapshot> {
    const hit = this.rowSnapshotMemo.get(uploaderId);
    if (hit && Date.now() - hit.at < ROW_SNAPSHOT_MEMO_MS) return hit.value;
    const entry = {at: Date.now(), value: this.scanRows(uploaderId)};
    this.rowSnapshotMemo.set(uploaderId, entry);
    const drop = () => {
      if (this.rowSnapshotMemo.get(uploaderId) === entry) {
        this.rowSnapshotMemo.delete(uploaderId);
      }
    };
    void entry.value.catch(drop);
    // Let the memory go once expired: the app's own manager lives as long
    // as the page. (A timer that runs early, as test stubs do, keeps it.)
    setTimeout(() => {
      if (Date.now() - entry.at >= ROW_SNAPSHOT_MEMO_MS) drop();
    }, ROW_SNAPSHOT_MEMO_MS);
    return entry.value;
  }

  /** One pass over the user's rows: {@link RowSnapshot}. */
  private async scanRows(uploaderId: number): Promise<RowSnapshot> {
    const total = await this.rowCount(uploaderId);
    const batched = createRowScan();
    await this.eachRowBatch(uploaderId, rows => rows.forEach(batched.add));
    if (batched.size() === total) return batched.result();
    // Rows the numbers do not reach (without one, or two of the same at the
    // edge of a batch): one by one, whatever the rows hold.
    const scan = createRowScan();
    await this.db.posts
      .where('uploader_id')
      .equals(uploaderId)
      .each((row: PostRecord) => scan.add(row));
    return scan.result();
  }

  /**
   * The user's rows by their number, {@link ROW_BATCH} at a time. A cursor
   * hands over one row per event, which cost more than the reading (48,000
   * rows: 924 ms against 577; a phone about twice as much), and one read
   * of everything holds the page still. Between two batches it can draw.
   */
  private async eachRowBatch(
    uploaderId: number,
    take: (rows: PostRecord[]) => void,
  ): Promise<void> {
    let last = -Infinity;
    for (;;) {
      const rows: PostRecord[] = await this.db.posts
        .where('[uploader_id+no]')
        .between([uploaderId, last], [uploaderId, Infinity], false, true)
        .limit(ROW_BATCH)
        .toArray();
      take(rows);
      if (rows.length < ROW_BATCH) return;
      last = rows[rows.length - 1].no;
    }
  }

  /**
   * Reads the persisted backfill failure state for a user. Returns null if
   * absent or unparseable. Localized I/O wrapper around the storage key
   * defined in {@link backfillFailureStorageKey}.
   */
  private getBackfillFailureState(
    uploaderId: number,
  ): BackfillFailureState | null {
    const raw = localStorage.getItem(backfillFailureStorageKey(uploaderId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as BackfillFailureState;
    } catch {
      return null;
    }
  }

  /** Persists the backfill failure state for a user. */
  private setBackfillFailureState(
    uploaderId: number,
    state: BackfillFailureState,
  ): void {
    localStorage.setItem(
      backfillFailureStorageKey(uploaderId),
      JSON.stringify(state),
    );
  }

  /** Removes any persisted backfill failure state for a user. */
  private clearBackfillFailureState(uploaderId: number): void {
    localStorage.removeItem(backfillFailureStorageKey(uploaderId));
  }

  /**
   * Records one more backfill failure and emits a console warning so devs
   * can spot infinite-retry loops in dev tools.
   */
  private recordBackfillFailure(uploaderId: number): void {
    const next = recordFailure(this.getBackfillFailureState(uploaderId));
    this.setBackfillFailureState(uploaderId, next);
    log.warn('Backfill failure recorded', {
      uploaderId,
      failureCount: next.failureCount,
      threshold: BACKFILL_FAILURE_THRESHOLD,
    });
  }

  /**
   * Whether to run {@link backfillPostMetadata} now: the user has rows but
   * `sync_meta` does not say they hold the current fields version
   * (`POST_FIELDS_VERSION`: 2 from T-403, 3 from T-703, 4 from the v10
   * sources), and the backfill is not in failure cooldown.
   *
   * Version 2 includes the v9.x metadata (down_score / is_deleted /
   * is_banned) this backfill was first written for, so the old
   * `di_post_metadata_v2_*` flag and its row scan are no longer read.
   *
   * The cooldown gate lives here (rather than inside `backfillPostMetadata`)
   * so that the scatter widget never sees `needsBackfill: true` during
   * cooldown — avoids the brief 'updating…' label flicker that would
   * otherwise appear if the backfill function returned immediately.
   */
  async needsPostMetadataBackfill(userInfo: TargetUser): Promise<boolean> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return false;

    const meta = await readSyncMeta(this.db, uploaderId);
    if ((meta?.fieldsVersion ?? 0) >= POST_FIELDS_VERSION) return false;

    if (isBackfillInCooldown(this.getBackfillFailureState(uploaderId))) {
      return false;
    }

    return (await this.rowCount(uploaderId)) > 0;
  }

  /**
   * Brings a user's rows to the current fields version (T-403; the tag
   * flags of version 3, T-703). Every row the user
   * had when the backfill started is fetched again — the tag fields and
   * the metadata alike, with the sync's `only=` — and rebuilt by
   * `toPostRecord` under its own `no`, so the numbering stays.
   *
   * Not only the rows that lack the fields: the change watermark recorded
   * at the end is the server time of the backfill's first response, so
   * every row must have been fetched after it (a row a resume sync wrote
   * earlier would otherwise miss the changes in between).
   *
   * The rows' id span is cut into {@link BACKFILL_RANGES} ranges walked in
   * parallel, each in id order (`id:a..b order:id`, 2 search terms: fine
   * for a logged-out viewer). The plan and each range's progress are kept
   * in `sync_meta.backfill`, so an interrupted run resumes where it stopped
   * with the same watermark. Rows a sync adds meanwhile fall outside the
   * ranges and need nothing: the sync wrote them with the current version,
   * after it.
   *
   * Failures: an HTTP error (except 429) or a network error counts toward
   * the cooldown; a 429 only stops this run (the rate limiter is already
   * pausing). A run stopped by either rejects with
   * {@link BackfillStoppedError}, its progress saved. Meanwhile the dashboard counts what the rows cannot give yet:
   * every pie below version 2, the secondary pies below 3 (T-406, T-703);
   * below 4 the Source pie waits and the Artist pie is counted remotely.
   *
   * @param userInfo Target user
   * @param onProgress Optional progress callback (current, total)
   */
  async backfillPostMetadata(
    userInfo: TargetUser,
    onProgress?: (current: number, total: number) => void,
  ): Promise<void> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return;

    // One run per user in this tab: a dashboard closed and opened again
    // during a long backfill joins the run under way instead of starting a
    // second one over the same ranges (twice the requests, and two runs
    // saving their progress over each other).
    const running = AnalyticsDataManager.backfillRuns.get(uploaderId);
    if (running) {
      // The run's later progress, and where it stands now.
      if (onProgress) {
        running.listeners.add(onProgress);
        if (running.last) onProgress(...running.last);
      }
      // A run another open's manager started rewrites the rows this one
      // has read too.
      return running.promise.then(() => this.forgetLocalRows(uploaderId));
    }
    const entry: BackfillRunEntry = {
      promise: Promise.resolve(),
      listeners: new Set(onProgress ? [onProgress] : []),
    };
    // One run across the tabs too: a second one waits, then finds the rows
    // at the current version and sends nothing.
    entry.promise = withSyncLock(
      'backfill',
      uploaderId,
      () =>
        this.runPostMetadataBackfill(
          userInfo,
          uploaderId,
          entry,
          (current, total) => {
            entry.last = [current, total];
            for (const fn of entry.listeners) fn(current, total);
          },
        ),
      {wait: true},
    )
      .then(() => this.forgetLocalRows(uploaderId))
      .finally(() => AnalyticsDataManager.backfillRuns.delete(uploaderId));
    AnalyticsDataManager.backfillRuns.set(uploaderId, entry);
    return entry.promise;
  }

  private static backfillRuns = new Map<number, BackfillRunEntry>();

  private async runPostMetadataBackfill(
    userInfo: TargetUser,
    uploaderId: number,
    entry: BackfillRunEntry,
    onProgress?: (current: number, total: number) => void,
  ): Promise<void> {
    const meta = await readSyncMeta(this.db, uploaderId);
    if ((meta?.fieldsVersion ?? 0) >= POST_FIELDS_VERSION) return;

    // Ids only: the rows themselves are read page by page as they are
    // rewritten, so a sync meanwhile keeps the numbers it gave them.
    const ids = (await this.db.posts
      .where('uploader_id')
      .equals(uploaderId)
      .primaryKeys()) as number[];
    if (ids.length === 0) return;
    ids.sort((a, b) => a - b);
    // A saved plan is resumed only when it was for this fields version and
    // made in this time zone: the pages it has done wrote those fields, and
    // `created_at` in that zone. Any other plan starts over.
    const zone = viewerTimeZone();
    const plan =
      meta?.backfill?.version === POST_FIELDS_VERSION &&
      meta.backfill.timeZone === zone
        ? meta.backfill
        : undefined;
    const run: BackfillRun = {
      from: plan?.from,
      zone,
      ranges: (plan?.ranges ?? splitIdRanges(ids, BACKFILL_RANGES)).map(r => ({
        ...r,
      })),
      failed: false,
      failureRecorded: false,
      done: 0,
      total: 0,
      planned: plan !== undefined,
      over: false,
    };
    entry.run = run;
    run.total = ids.filter(id =>
      run.ranges.some(r => id > r.after && id <= r.to),
    ).length;
    if (onProgress) onProgress(0, run.total);

    await Promise.all(
      run.ranges.map(range =>
        this.backfillRange(userInfo, uploaderId, range, run, onProgress),
      ),
    );
    // Stopped short: the plan is kept and a later open goes on from it.
    // The caller hears it as a failure, so that it does not report an
    // update that ended well.
    if (run.failed) throw new BackfillStoppedError();

    if (!run.over) {
      await patchSyncMeta(this.db, uploaderId, current =>
        run.planned && !current?.backfill
          ? null
          : {
              fieldsVersion: POST_FIELDS_VERSION,
              changeWatermark: run.from ?? Date.now(),
              timeZone: run.zone,
              backfill: undefined,
              catchUp: undefined,
              needsFullSync: undefined,
            },
      );
    }
    // Full success: any earlier failure history is stale.
    this.clearBackfillFailureState(uploaderId);
    this.forgetLocalRows(uploaderId);
  }

  /**
   * Walks one id range of a {@link backfillPostMetadata} run to its end,
   * saving the run's progress after every page. Stops when the run has
   * failed elsewhere.
   */
  private async backfillRange(
    userInfo: TargetUser,
    uploaderId: number,
    range: {after: number; to: number},
    run: BackfillRun,
    onProgress?: (current: number, total: number) => void,
  ): Promise<void> {
    const name = userInfo.name.replace(/ /g, '_');
    const limit = 200;
    while (!run.failed && !run.over && range.after < range.to) {
      const params = new URLSearchParams({
        tags: `user:${name} status:any id:${range.after + 1}..${range.to} order:id`,
        limit: String(limit),
        only: SYNC_POST_FIELDS,
      });
      const batch = await this.fetchBackfillPage(
        `/posts.json?${params.toString()}`,
        uploaderId,
        run,
      );
      if (!batch) {
        run.failed = true;
        return;
      }

      if (run.over) return;
      const written = await this.rewriteRows(uploaderId, batch, () => true);
      if (written > 0) {
        run.done += written;
        if (onProgress) onProgress(run.done, run.total);
      }

      range.after =
        batch.length < limit ? range.to : batch[batch.length - 1].id;
      await this.saveBackfillPlan(uploaderId, run);
    }
  }

  /**
   * Saves a backfill's progress. A plan saved before and gone since means
   * the rows are no longer this run's to update (a reset, or a sync from
   * the start that finished meanwhile): the run ends there, and writing the
   * plan back would vouch for rows it did not write.
   */
  private async saveBackfillPlan(
    uploaderId: number,
    run: BackfillRun,
  ): Promise<void> {
    const saved = await patchSyncMeta(this.db, uploaderId, current => {
      if (run.over || (run.planned && !current?.backfill)) {
        run.over = true;
        return null;
      }
      return {
        backfill: {
          from: run.from ?? Date.now(),
          ranges: run.ranges,
          version: POST_FIELDS_VERSION,
          timeZone: run.zone,
        },
      };
    });
    if (saved) run.planned = true;
  }

  /**
   * Rebuilds the user's stored rows from fetched posts, each under the `no`
   * it has at the moment of writing: rows read and written in one
   * transaction, so that a sync finishing in between is not given back the
   * numbers from before it, and rows a reset deleted stay deleted. A post
   * the rows lack is the sync's to add. Returns how many were written.
   */
  private async rewriteRows(
    uploaderId: number,
    posts: DanbooruPost[],
    changed: (post: DanbooruPost, row: PostRecord) => boolean,
  ): Promise<number> {
    if (posts.length === 0) return 0;
    const table = this.db.posts;
    let written = 0;
    await writeSafe(
      () =>
        this.db.transaction('rw', table, async () => {
          const stored = await table.bulkGet(posts.map(p => p.id));
          const rows: PostRecord[] = [];
          posts.forEach((p, i) => {
            const row = stored[i];
            if (!row || row.uploader_id !== uploaderId) return;
            if (changed(p, row)) rows.push(toPostRecord(p, row.no));
          });
          if (rows.length > 0) await table.bulkPut(rows);
          written = rows.length;
        }),
      () => evictOldestNonCurrentUser(this.db, uploaderId),
      posts.length,
    );
    return written;
  }

  /**
   * One backfill page, or null when the run must stop (the failure is
   * recorded for the cooldown, except a 429). The first response fixes
   * the run's watermark (`run.from`) if a resumed plan has none.
   */
  private async fetchBackfillPage(
    url: string,
    uploaderId: number,
    run: BackfillRun,
  ): Promise<DanbooruPost[] | null> {
    try {
      const resp = await this.rateLimiter.fetch(url);
      if (!resp.ok) {
        if (shouldCountHttpAsFailure(resp.status)) {
          log.warn('Backfill HTTP error — pausing backfill', {
            status: resp.status,
            url,
          });
          this.recordBackfillRunFailure(run, uploaderId);
        } else {
          // 429: the rate limiter is already pausing; not our failure.
          log.warn('Backfill HTTP 429 — stopping this run');
        }
        return null;
      }
      run.from ??= responseServerTime(resp, Date.now());
      const batch: unknown = await resp.json();
      if (!Array.isArray(batch)) throw new Error('Backfill page is not a list');
      return batch as DanbooruPost[];
    } catch (e) {
      // Network or parse failure: rarely transient at page-load scale, and
      // the cooldown gives 24 h before the next try.
      log.warn('Backfill fetch failed', {error: e, url});
      this.recordBackfillRunFailure(run, uploaderId);
      return null;
    }
  }

  /**
   * Counts a failed run toward the cooldown once, however many of its
   * parallel ranges fail. The cooldown means three failed runs; the
   * ranges' requests are in flight together and tend to fail together,
   * so counting each one could put a single bad moment straight into 24 h
   * of cooldown (a browser check on 2026-11-15 found an account already in
   * cooldown on the build's first day).
   */
  private recordBackfillRunFailure(run: BackfillRun, uploaderId: number): void {
    if (run.failureRecorded) return;
    run.failureRecorded = true;
    this.recordBackfillFailure(uploaderId);
  }

  /**
   * Brings the user's rows up to date with the posts changed on Danbooru
   * since the last sync or catch-up (T-407, decision G-2): reads
   * `user:X order:change` (2 search terms), 200 at a time with the sync's
   * fields, and overwrites the rows it has, each under its own `no`. Posts
   * the rows lack are left to the sync. The walk's decisions — where to
   * stop, how to resume — are in `core/change-catch-up.ts`; progress is
   * saved in `sync_meta.catchUp` after every tail page.
   *
   * Runs only for rows of fields version 2 with a watermark, outside a
   * sync, and once per count TTL (`caughtUpAt`). Usually one request. A
   * walk past the page limit marks `needsFullSync`: the pies count remotely
   * and the next sync starts over.
   *
   * @return How many rows were overwritten (0 when it did not run).
   */
  async catchUpChanges(userInfo: TargetUser): Promise<{changed: number}> {
    const uploaderId = parseInt(userInfo.id || '0');
    if (!uploaderId || !userInfo.name) return {changed: 0};
    if (AnalyticsDataManager.isGlobalSyncing) return {changed: 0};

    const meta = await readSyncMeta(this.db, uploaderId);
    const watermark = catchUpWatermark(meta, Date.now(), getCountCacheTtlMs());
    if (watermark === null) return {changed: 0};

    const name = userInfo.name.replace(/ /g, '_');
    let cursor: CatchUpCursor | null = startCatchUp(watermark, meta?.catchUp);
    let changed = 0;
    while (cursor) {
      const batch = await this.fetchChangePage(name, cursor.page);
      if (!batch) break; // Saved progress stays: the next open resumes.
      changed += await this.applyChangedPosts(uploaderId, batch);
      const step = afterCatchUpPage(
        cursor,
        watermark,
        batch.map(p => Date.parse(p.updated_at ?? '')).filter(t => !isNaN(t)),
        CATCH_UP_PAGE_LIMIT,
        SYNC_SEGMENT_PAGES,
      );
      cursor = await this.recordCatchUpStep(uploaderId, step, watermark);
    }
    if (changed > 0) {
      this.forgetLocalRows(uploaderId);
      await this.dropTimeZoneIfMixed(uploaderId);
    }
    return {changed};
  }

  /**
   * After rows were written without rewriting them all (a catch-up, a
   * resume sync): `created_at` carries the viewer's time zone, so when that
   * is not the zone on record the rows now mix two and the record goes.
   * Grass then stops reading its days from them (`syncedPostsUsable`) until
   * a sync or a backfill rewrites every row.
   */
  private async dropTimeZoneIfMixed(uploaderId: number): Promise<void> {
    const meta = await readSyncMeta(this.db, uploaderId);
    if (meta?.timeZone === undefined) return;
    if (meta.timeZone === viewerTimeZone()) return;
    await patchSyncMeta(this.db, uploaderId, {timeZone: undefined});
  }

  /**
   * Saves what a catch-up step means in `sync_meta` and gives the next
   * cursor, or null when the walk is over: done (new watermark, the time
   * of completion), past the page limit (`needsFullSync`), or a tail page
   * read (progress saved; the head phase saves nothing).
   */
  private async recordCatchUpStep(
    uploaderId: number,
    step: CatchUpStep,
    watermark: number,
  ): Promise<CatchUpCursor | null> {
    if (step.kind === 'overflow') {
      log.warn('Change catch-up past the page limit, full sync needed', {
        uploaderId,
      });
      await patchSyncMeta(
        this.db,
        uploaderId,
        onRecord({
          needsFullSync: true,
          catchUp: undefined,
        }),
      );
      return null;
    }
    if (step.kind === 'done') {
      await patchSyncMeta(
        this.db,
        uploaderId,
        onRecord({
          changeWatermark: step.watermark,
          catchUp: undefined,
          caughtUpAt: Date.now(),
        }),
      );
      return null;
    }
    const cursor = step.cursor;
    if (cursor.phase === 'tail') {
      await patchSyncMeta(
        this.db,
        uploaderId,
        onRecord({
          catchUp: {page: cursor.page, headAt: cursor.headAt ?? watermark},
        }),
      );
    }
    return cursor;
  }

  /** One `order:change` page of the user's posts, or null on a failure. */
  private async fetchChangePage(
    name: string,
    page: number,
  ): Promise<DanbooruPost[] | null> {
    const params = new URLSearchParams({
      tags: `user:${name} order:change`,
      limit: String(CATCH_UP_PAGE_LIMIT),
      page: String(page),
      only: SYNC_POST_FIELDS,
    });
    try {
      const resp = await this.rateLimiter.fetch(
        `/posts.json?${params.toString()}`,
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const batch: unknown = await resp.json();
      if (!Array.isArray(batch)) throw new Error('Change page is not a list');
      return batch as DanbooruPost[];
    } catch (e: unknown) {
      log.warn('Change catch-up page failed', {page, error: e});
      return null;
    }
  }

  /**
   * Overwrites the rows of this page's posts that changed (a different
   * `updated_at`), each under its own `no`; returns how many. A post the
   * rows lack is the sync's to add.
   */
  private async applyChangedPosts(
    uploaderId: number,
    batch: DanbooruPost[],
  ): Promise<number> {
    // The first page is read on every run, changed or not: a row already
    // as new as its post is left alone (and keeps what the milestone lookup
    // stored on it).
    return this.rewriteRows(uploaderId, batch, (p, row) => {
      const updatedAt = Date.parse(p.updated_at ?? '');
      return isNaN(updatedAt) || row.upd !== updatedAt;
    });
  }

  /**
   * Fetches user-level aggregate counts (gentags<10 / tagcount<10) used by
   * the scatter plot Tag Count mode Y=10 click feature. Cached in the
   * `user_stats` table with a 24h expiry.
   *
   * @param userInfo Target user
   * @param force If true, ignore cache and refetch
   */
  async getUserStats(
    userInfo: TargetUser,
    force = false,
  ): Promise<{gentags_lt_10: number; tagcount_lt_10: number} | null> {
    const userId = userInfo.id;
    if (!userId) return null;

    // Local rows (T-406): always current, no count; stored as before so the
    // cache stays filled for when the rows cannot be used.
    const local = await this.getLocalDistributions(parseInt(userId));
    if (local) {
      const fromRows = {
        gentags_lt_10: local.gentagsUnder10,
        tagcount_lt_10: local.tagcountUnder10,
      };
      await this.db.user_stats.put({
        userId,
        ...fromRows,
        updated_at: Date.now(),
      });
      return fromRows;
    }

    if (!force) {
      const cached = await this.db.user_stats.get(userId);
      if (cached && Date.now() - cached.updated_at < 24 * 60 * 60 * 1000) {
        return {
          gentags_lt_10: cached.gentags_lt_10,
          tagcount_lt_10: cached.tagcount_lt_10,
        };
      }
    }

    const normalizedName = userInfo.name.replace(/ /g, '_');
    const fetchCount = (tagQuery: string): Promise<number | null> =>
      this.fetchRemoteCount(tagQuery).catch(e => {
        log.warn('Count query failed for user stats', {tagQuery, error: e});
        return null;
      });

    const [gentags, tagcount] = await Promise.all([
      fetchCount(`user:${normalizedName} gentags:<10`),
      fetchCount(`user:${normalizedName} tagcount:<10`),
    ]);
    if (gentags === null || tagcount === null) {
      // A lost count is not a 0: keep whatever was stored (even past its
      // 24 h) and store nothing, so the next open asks again.
      const stale = await this.db.user_stats.get(userId);
      return stale
        ? {
            gentags_lt_10: stale.gentags_lt_10,
            tagcount_lt_10: stale.tagcount_lt_10,
          }
        : null;
    }

    const record: UserStatsRecord = {
      userId,
      gentags_lt_10: gentags,
      tagcount_lt_10: tagcount,
      updated_at: Date.now(),
    };
    await this.db.user_stats.put(record);

    return {gentags_lt_10: gentags, tagcount_lt_10: tagcount};
  }

  /**
   * Fetches the date when the user was promoted to a level that can approve posts (Approver+).
   * @param {string} userName
   * @return {Promise<string|null>} ISO date string (YYYY-MM-DD) or null.
   */
  async fetchPromotionDate(userName: string): Promise<string | null> {
    const history = await this.getPromotionHistory({name: userName});
    // Look for promotion to Approver, Admin, Moderator, etc.
    // Roles: Member -> Gold -> Platinum -> Builder -> Contributor -> Approver -> Moderator -> Admin
    // We look for the FIRST event where they reached 'Approver' level or higher.
    // Since it's hard to parse exact level order from text, we just look for 'Approver', 'Moderator', 'Admin'.
    // Actually, 'Builder' might also be relevant if we track that. But user asked for Approvals.
    // Let's assume 'Approver' or higher.

    // Simplified: Just find the earliest "Promoted to X" where X is Approver+.
    // But for safety, let's just use the logic: "When did they start approving?"
    // Better: Use the /user_feedbacks result to find "promoted to Approver".

    const targetRoles = ['Approver', 'Moderator', 'Admin'];
    const promoEvent = history.find(h =>
      targetRoles.some(r => h.role.includes(r)),
    );

    if (promoEvent) {
      return promoEvent.date.toISOString().slice(0, 10);
    }
    return null;
  }

  /**
   * Fetches promotion history from user feedbacks.
   * @param {Object} userInfo The user's info object.
   * @return {Promise<Array<{date: Date, role: string, rawBody: string}>>}
   */
  async getPromotionHistory(userInfo: {
    name: string;
  }): Promise<PromotionEvent[]> {
    if (!userInfo.name) return [];
    try {
      const normalizedName = userInfo.name.replace(/ /g, '_');
      const url = `/user_feedbacks.json?commit=Search&search%5Bbody_matches%5D=promoted&search%5Buser_name%5D=${encodeURIComponent(normalizedName)}`;
      const feedbacks = await this.rateLimiter.fetch(url).then(r => r.json());

      if (!Array.isArray(feedbacks)) return [];

      return feedbacks
        .map((f: DanbooruUserFeedback) => {
          // Parse Body: "promoted to a Builder level account"
          const match = f.body.match(/promoted to a (.+?) level/i);
          const role = match ? match[1] : 'Unknown';
          return {
            date: new Date(f.created_at),
            role: role,
            rawBody: f.body,
          };
        })
        .filter((item: PromotionEvent) => item.role !== 'Unknown')
        .sort(
          (a: PromotionEvent, b: PromotionEvent) =>
            a.date.getTime() - b.date.getTime(),
        );
    } catch (e: unknown) {
      log.error('Failed to fetch promotion history', {error: e});
      return [];
    }
  }

  /**
   * Fetches user level change history from user_feedbacks API.
   * Handles both "from X to Y" and "to Y from X" body formats.
   * @param {!Object} userInfo The user's info object.
   * @return {!Promise<!Array<!LevelChangeEvent>>}
   */
  async getLevelChangeHistory(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
  ): Promise<LevelChangeEvent[]> {
    if (!userInfo.name) return [];
    const normalizedName = userInfo.name.replace(/ /g, '_');

    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'level_change_history';

    const cached = await this.tryGetCachedStats<
      Array<Omit<LevelChangeEvent, 'date'> & {date: string}>
    >(cacheKey, uploaderId, forceRefresh);
    if (cached) {
      // Dates were JSON-stringified to strings when cached — revive them.
      return cached.map(e => ({...e, date: new Date(e.date)}));
    }

    // Known Danbooru levels ordered by rank (lowest → highest)
    const LEVEL_HIERARCHY = [
      'Restricted',
      'Member',
      'Gold',
      'Platinum',
      'Builder',
      'Contributor',
      'Janitor',
      'Approver',
      'Moderator',
      'Admin',
      'Owner',
    ];
    const levelRank = new Map(
      LEVEL_HIERARCHY.map((l, i) => [l.toLowerCase(), i]),
    );

    /**
     * Parses a feedback body into {fromLevel, toLevel, isPromotion} or null.
     * Extracts all known level names from text, then uses promotion/demotion
     * keyword + level hierarchy to determine from/to direction.
     */
    const parse = (
      body: string,
    ): {fromLevel: string; toLevel: string; isPromotion: boolean} | null => {
      // Find all known levels mentioned in the body (case-insensitive, unique)
      const found: string[] = [];
      const bodyLower = body.toLowerCase();
      for (const level of LEVEL_HIERARCHY) {
        if (bodyLower.includes(level.toLowerCase()) && !found.includes(level)) {
          found.push(level);
        }
      }
      if (found.length < 2) return null;

      // Determine promotion vs demotion from keywords
      const isPromotion = /promot/i.test(body);

      // Sort the two levels by hierarchy rank
      const sorted = found
        .slice(0, 2)
        .sort(
          (a, b) =>
            (levelRank.get(a.toLowerCase()) ?? 0) -
            (levelRank.get(b.toLowerCase()) ?? 0),
        );
      const [lower, higher] = sorted;

      // Promotion: lower → higher, Demotion: higher → lower
      return isPromotion
        ? {fromLevel: lower, toLevel: higher, isPromotion: true}
        : {fromLevel: higher, toLevel: lower, isPromotion: false};
    };

    try {
      const base = `/user_feedbacks.json?commit=Search&search[category]=neutral&search[user_name]=${encodeURIComponent(normalizedName)}`;
      const [promoted, demoted] = await Promise.all([
        this.rateLimiter
          .fetch(`${base}&search[body_matches]=promoted+to+from`)
          .then(r => r.json()),
        this.rateLimiter
          .fetch(`${base}&search[body_matches]=demoted+to+from`)
          .then(r => r.json()),
      ]);

      const all = [
        ...(Array.isArray(promoted) ? promoted : []),
        ...(Array.isArray(demoted) ? demoted : []),
      ];

      const events: LevelChangeEvent[] = [];
      for (const fb of all) {
        const body: string = fb.body || '';
        const parsed = parse(body);
        if (!parsed) continue;
        events.push({
          date: new Date(fb.created_at),
          fromLevel: parsed.fromLevel,
          toLevel: parsed.toLevel,
          isPromotion: parsed.isPromotion,
        });
      }

      // Sort oldest first, deduplicate by date+fromLevel+toLevel
      events.sort((a, b) => a.date.getTime() - b.date.getTime());
      const seen = new Set<string>();
      const dedup = events.filter(e => {
        const key = `${e.date.getTime()}-${e.fromLevel}-${e.toLevel}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      if (uploaderId) await this.saveStats(cacheKey, uploaderId, dedup);
      return dedup;
    } catch (e: unknown) {
      log.warn('Failed to fetch level change history', {error: e});
      return [];
    }
  }

  /**
   * Fetches milestone posts for the timeline (100th, 1000th, 10000th, N*10000th).
   * Lightweight — no thumbnail fetch, date only.
   * @param {!Object} userInfo The user's info object.
   * @return {!Promise<!Array<!TimelineMilestone>>}
   */
  async getTimelineMilestones(
    userInfo: TargetUser,
  ): Promise<TimelineMilestone[]> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId) return [];

    const total = await this.rowCount(uploaderId);
    if (total === 0) return [];

    const targets: number[] = [];
    if (total >= 100) targets.push(100);
    if (total >= 1000) targets.push(1000);
    for (let i = 10000; i <= total; i += 10000) targets.push(i);

    if (targets.length === 0) return [];

    const matches: ApiItem[] = await this.db.posts
      .where('[uploader_id+no]')
      .anyOf(targets.map(no => [uploaderId, no]))
      .toArray();

    const map = new Map(matches.map(p => [p.no, p]));

    return targets
      .map(t => {
        const p = map.get(t);
        if (!p || !p.created_at) return null;
        return {index: t, date: new Date(p.created_at)};
      })
      .filter(Boolean) as TimelineMilestone[];
  }

  /**
   * Fetches breast size distribution by checking specific tags.
   * @param {Object} userInfo The user's info object.
   * @param {boolean} [forceRefresh=false] Whether to bypass cache.
   * @return {Promise<Array>}
   */
  async getCommentaryDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus) reportSubStatus('Fetching Commentary Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'commentary_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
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
    const local = await this.getLocalTagCounts(uploaderId);

    await this.mapConcurrent(
      categories.map((cat, i) => ({...cat, idx: i})),
      3,
      async item => {
        const slice = results[item.idx];
        if (local && !item.untagged) {
          slice.count = local.tagFlags.get(item.tagName) ?? 0;
          return;
        }
        if (reportSubStatus)
          reportSubStatus(`Fetching Commentary: ${item.name}`);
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
    const shown = await this.cacheUnlessPartial(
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
  async getTranslationDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus)
      reportSubStatus('Fetching Translation Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'translation_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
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
    const fromRows = await this.fillFromLocalTags(
      uploaderId,
      results,
      (slice, local) =>
        slice.tagName === 'untagged_translation'
          ? local.untranslated
          : (local.tagFlags.get(slice.tagName ?? '') ?? 0),
    );

    await this.mapConcurrent(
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
            this.fetchRemoteCount(q.bc)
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
    const shown = await this.cacheUnlessPartial(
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
  async getGenderDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus) reportSubStatus('Fetching Gender Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'gender_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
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
    const fromRows = await this.fillFromLocalTags(
      uploaderId,
      results,
      (slice, local) =>
        (
          genderCategories.find(cat => cat.tagName === slice.tagName)?.tags ??
          []
        ).reduce((sum, tag) => sum + (local.tagFlags.get(tag) ?? 0), 0),
    );

    await this.mapConcurrent(
      fromRows ? [] : genderCategories.map((cat, i) => ({...cat, idx: i})),
      3,
      async item => {
        if (reportSubStatus) reportSubStatus(`Fetching Gender: ${item.name}`);
        try {
          if (item.subQueries) {
            const subCounts = await Promise.all(
              item.subQueries.map((q: string) =>
                counts.lookup(q).catch(() => 0),
              ),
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
    const shown = await this.cacheUnlessPartial(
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
  async getBreastsDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus) reportSubStatus('Fetching Breasts Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'breasts_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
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
    const fromRows = await this.fillFromLocalTags(
      uploaderId,
      results,
      (slice, local) => local.tagFlags.get(slice.tagName) ?? 0,
    );
    await this.mapConcurrent(fromRows ? [] : results, 3, async obj => {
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
    await this.carryOverThumbs(cacheKey, uploaderId, filtered);
    const shown = await this.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      filtered,
      counts.failed,
    );

    await this.enrichThumbnails(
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
  async getHairLengthDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus)
      reportSubStatus('Fetching Hair Length Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'hair_length_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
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
    const fromRows = await this.fillFromLocalTags(
      uploaderId,
      results,
      (slice, local) =>
        slice.originalTag?.includes('~bald')
          ? local.bald
          : (local.tagFlags.get(slice.originalTag ?? '') ?? 0),
    );
    await this.mapConcurrent(fromRows ? [] : results, 3, async obj => {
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
    await this.carryOverThumbs(cacheKey, uploaderId, filtered);
    const shown = await this.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      filtered,
      counts.failed,
    );

    await this.enrichThumbnails(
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
  async getHairColorDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    if (!userInfo.name) return [];
    if (reportSubStatus) reportSubStatus('Fetching Hair Color Distribution...');
    const uploaderId = parseInt(userInfo.id || '0');
    const cacheKey = 'hair_color_dist';
    const counts = this.countBatch();

    const cached = await this.tryGetCachedStats<DistributionItem[]>(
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
    const fromRows = await this.fillFromLocalTags(
      uploaderId,
      results,
      (slice, local) => local.tagFlags.get(slice.originalTag) ?? 0,
    );
    await this.mapConcurrent(fromRows ? [] : results, 3, async obj => {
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
    await this.carryOverThumbs(cacheKey, uploaderId, filtered);
    const shown = await this.cacheUnlessPartial(
      cacheKey,
      uploaderId,
      filtered,
      counts.failed,
    );

    await this.enrichThumbnails(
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
   * Copy thumbnails from the previously cached distribution onto a freshly
   * recomputed one, matching on tag.
   *
   * A forced refresh rebuilds the list with `thumb: null`, so `enrichThumbnails`
   * re-fetched a representative post for every top-10 entry — 30-50 requests a
   * sync spent re-deriving pictures that had not changed (audit L-2). The top
   * tags are stable between syncs, so the previous thumb is almost always the
   * same one we would fetch again.
   *
   * The trade-off is a thumb that lags its tag's current top-scoring post.
   * That is the right side to err on: the picture is decoration, the counts
   * beside it are the data, and a genuinely new tag has no cached thumb to
   * inherit so it still gets fetched, as does one kept from before v10.2,
   * without the post it is of (`thumbPost`).
   *
   * Must run *before* the caller's `saveStats` — that write replaces the
   * cached record this reads from.
   *
   * @param {string} cacheKey The piestats key for this distribution.
   * @param {number} uploaderId The user the distribution belongs to.
   * @param {DistributionItem[]} items Freshly computed items, mutated in place.
   * @param {boolean} aloneOnly Only thumbs picked among the uploads of the
   *   character alone by the current rule (`thumbRule`): the character pie of the synced rows,
   *   whose thumbs from a remote count may show somebody else.
   */
  private async carryOverThumbs(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    aloneOnly = false,
  ): Promise<void> {
    if (!uploaderId) return;
    const cached = (await this.getStats(cacheKey, uploaderId)) as
      | DistributionItem[]
      | null;
    if (!cached) return;

    const thumbByTag = new Map<string, DistributionItem>();
    for (const prev of cached) {
      const key = distributionItemKey(prev);
      if (key && keepsThumb(prev, aloneOnly)) thumbByTag.set(key, prev);
    }
    if (thumbByTag.size === 0) return;

    for (const item of items) {
      if (item.isOther || item.thumb) continue;
      // '' is never a stored key, so a keyless row simply misses.
      const prev = thumbByTag.get(distributionItemKey(item));
      if (prev) copyThumb(item, prev);
    }
  }

  /**
   * The thumbnails of a freshly computed character or copyright pie: fetched
   * now, or kept for {@link enrichDeferredThumbnails} when the caller asked
   * for the counts alone (v10 stage 2: the "At a glance" card reads the
   * counts, only the pie shows the pictures). `persist` is the caller's
   * (a partial result its caller did not cache is not saved with them).
   */
  private async attachThumbs(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    userInfo: TargetUser,
    reportSubStatus: ((msg: string) => void) | null,
    persist: boolean,
    now: boolean,
  ): Promise<void> {
    if (now) {
      await this.enrichThumbnails(
        cacheKey,
        uploaderId,
        items,
        userInfo,
        reportSubStatus,
        persist,
      );
      return;
    }
    this.deferredThumbs.set(cacheKey, {items, persist});
  }

  /**
   * Fetches the thumbnails a counts-only call left for later
   * ({@link attachThumbs}; {@link prepareLocalPieTabs} registers the Artist
   * pie's here too) on the same items, so whoever holds them sees the
   * pictures. Nothing to do when the pie came from the cache (its thumbs
   * are those it was saved with) or was already done.
   */
  async enrichDeferredThumbnails(
    cacheKey: string,
    userInfo: TargetUser,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<void> {
    const pending = this.deferredThumbs.get(cacheKey);
    if (!pending) return;
    this.deferredThumbs.delete(cacheKey);
    await this.enrichThumbnails(
      cacheKey,
      parseInt(userInfo.id || '0'),
      pending.items,
      userInfo,
      reportSubStatus,
      pending.persist,
    );
  }

  /**
   * Fetches a pie's thumbnails without holding the pie back: ten searches
   * by score, seconds each on a large account, for a picture only a slice's
   * tooltip shows. They reach the open pie through `DataUpdated`.
   */
  private followWithThumbnails(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    userInfo: TargetUser,
    persist: boolean,
  ): void {
    this.enrichThumbnails(
      cacheKey,
      uploaderId,
      items,
      userInfo,
      null,
      persist,
    ).catch((e: unknown) => {
      log.warn('Pie thumbnails failed', {cacheKey, error: e});
    });
  }

  /**
   * Fills in the pictures a pie's slices lack: from the synced rows with one
   * lookup when they can count the pie ({@link localPictures}), otherwise
   * with one search by score per slice. The rows' lookup also picks again
   * the pictures kept for a day ({@link THUMB_REPICK_MS}); such a slice
   * shows its old one until the answer.
   */
  async enrichThumbnails(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    userInfo: TargetUser,
    _statusCallback: ((msg: string) => void) | null = null,
    persist = true,
  ): Promise<void> {
    const now = Date.now();
    const pictured = items.filter(
      i => !i.isOther && !i.unknown && (i.tagName || i.originalTag),
    );
    const lacking = pictured.filter(i => !i.thumb);
    const old = pictured.filter(i => thumbIsOld(i, now));
    if (lacking.length + old.length === 0) return;

    const pictures = await this.localPictures(cacheKey, uploaderId, [
      ...lacking,
      ...old,
    ]);
    let found: boolean;
    if (pictures) {
      // The rows have nobody to show for the slice any more.
      for (const item of old) if (!pictures.has(item)) dropThumb(item);
      found = await this.lookUpPictures(pictures, cacheKey === CHARACTER_KEY);
      // Asked and answered: an old one without a new picture keeps its own
      // for another day. An answer lost leaves them due.
      if (found) for (const item of old) if (item.thumb) item.thumbAt = now;
      found ||= old.some(i => !i.thumb);
    } else {
      found = lacking.length
        ? await this.searchPictures(cacheKey, lacking, userInfo)
        : false;
    }
    if (!found || !uploaderId) return;

    // Save updated stats — unless `items` is a partial result its caller
    // declined to cache (see cacheUnlessPartial); the thumbs still reach
    // the open pie through the event below.
    if (persist) await this.saveStats(cacheKey, uploaderId, items);
    window.dispatchEvent(
      new CustomEvent('DanbooruInsights:DataUpdated', {
        detail: {contentType: cacheKey, userId: uploaderId, data: items},
      }),
    );
  }

  /**
   * The uploads that can picture each slice among the synced rows, in groups
   * as {@link shownPicture} reads them, or null when the rows cannot count
   * that pie (the conditions of its own counts), or it is not of the user's
   * uploads (Fav_Copy). A slice without one is left out: a character with no
   * upload of theirs alone gets no picture of somebody else.
   */
  private async localPictures(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
  ): Promise<Map<DistributionItem, number[][]> | null> {
    const kind = PICTURE_KINDS[cacheKey];
    if (!uploaderId || (!kind && cacheKey !== CHARACTER_KEY)) return null;
    const local =
      kind === 'flags'
        ? await this.getLocalTagCounts(uploaderId)
        : kind === 'artists'
          ? await this.getLocalSourceCounts(uploaderId)
          : await this.getLocalDistributions(uploaderId);
    if (!local) return null;
    const {best, signature} = await this.getRowSnapshot(uploaderId);
    const tagOf = (i: DistributionItem) => i.tagName || i.originalTag || '';
    const groupsOf = new Map<DistributionItem, number[][]>();
    const forms = kind ? null : await this.formsOf(items.map(tagOf));
    for (const item of items) {
      const tag = tagOf(item);
      if (kind) {
        const id = bestPostFor(best[kind], tag);
        if (id !== null) groupsOf.set(item, [[id]]);
      } else {
        const groups = pickSignaturePictures(
          signature,
          'character',
          tag,
          forms?.get(tag),
        );
        if (groups.length) groupsOf.set(item, groups);
      }
    }
    return groupsOf;
  }

  /**
   * The slices' pictures, all in one `id:` lookup (a free metatag). `alone`:
   * of characters, each picked among several uploads of them alone.
   */
  private async lookUpPictures(
    groupsOf: Map<DistributionItem, number[][]>,
    alone: boolean,
  ): Promise<boolean> {
    const ids = [...new Set([...groupsOf.values()].flat(2))];
    if (ids.length === 0) return false;
    const posts = await this.fetchThumbnailPosts(
      `/posts.json?tags=${encodeURIComponent(`id:${ids.join(',')}`)}` +
        `&limit=${ids.length}&only=id,${alone ? 'score,tag_count_character,tag_string_general,' : ''}preview_file_url`,
    );
    let found = false;
    for (const [item, groups] of groupsOf) {
      const picture = shownPicture(groups, posts);
      if (!picture) continue;
      item.thumb = picture.url;
      item.thumbPost = picture.id;
      item.thumbAt = Date.now();
      if (alone) {
        const post = posts.find(p => p.id === picture.id);
        const count = post?.tag_count_character;
        item.thumbRule = CHARACTER_PICTURE_RULE;
        item.thumbTerms = [
          ...(count ? [`chartags:${count}`] : []),
          ...(isSolo(post) ? ['solo'] : []),
        ].join(' ');
      }
      found = true;
    }
    return found;
  }

  /** One search by score per slice, two at a time. */
  private async searchPictures(
    cacheKey: string,
    items: DistributionItem[],
    userInfo: TargetUser,
  ): Promise<boolean> {
    const name = userInfo.name.replace(/ /g, '_');
    const owner = cacheKey === FAV_COPY_KEY ? 'fav' : 'user';
    let found = false;
    await this.mapConcurrent(items, 2, async item => {
      const query = `${owner}:${name} ${item.tagName || item.originalTag} order:score rating:g`;
      // 3 terms (`user:`/`fav:`, the tag, `order:`), 4 for Hair "Bald"'s
      // `~bald ~bald_female`: over the viewer's limit the server answers
      // 422, so the slice goes without a thumbnail and no request is sent.
      if (!fitsViewerTagLimit(query)) return;
      const picture = await this.fetchThumbnailWithRetry(query);
      if (!picture) return;
      item.thumb = picture.url;
      item.thumbPost = picture.id;
      found = true;
    });
    return found;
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
  private async filterTopLevelCandidates(
    candidates: DanbooruRelatedTag[],
  ): Promise<DanbooruRelatedTag[]> {
    const flags = await getTopLevelFlags(
      this.rateLimiter,
      this.db,
      candidates.map(c => c.tag.name),
    );
    return candidates.filter(c => flags.get(c.tag.name) !== false);
  }

  /**
   * helper to get robust total count.
   *
   * One report click fans this out several times — the pre-check, the sync's
   * own total, the header status, and the three distributions that size their
   * candidate pool by it — and `fetchRemoteCount` has no cache, so each was a
   * fresh 400-900ms count query (audit L-3). The in-flight promise is memoised
   * per user for a short window so a single click's cascade collapses onto one
   * request. The window is deliberately much shorter than the count-cache TTL:
   * this is a de-duplicator for one interaction, not a cache, so a post
   * uploaded a minute ago still shows up.
   *
   * @param {Object} userInfo The user's info object.
   * @return {Promise<number>}
   */
  async getTotalPostCount(userInfo: TargetUser): Promise<number> {
    if (!userInfo.name) return 0;

    // `||`, not `??`: an absent id is sometimes '' rather than undefined (the
    // grass renderer synthesises that for its legacy string user form), and
    // '' would key every such user onto the same memo entry.
    const memoKey = userInfo.id || userInfo.name;
    const memo = this.totalCountMemo.get(memoKey);
    if (memo && Date.now() - memo.at < TOTAL_COUNT_MEMO_MS) {
      return memo.promise;
    }

    const pending = this.fetchTotalPostCount(userInfo);
    this.totalCountMemo.set(memoKey, {at: Date.now(), promise: pending});
    // A failed lookup must not be remembered — the next caller should retry
    // rather than inherit a 0 that means "unknown".
    void pending.then(
      value => {
        if (!value) this.totalCountMemo.delete(memoKey);
      },
      () => this.totalCountMemo.delete(memoKey),
    );
    return pending;
  }

  /** Uncached body of {@link getTotalPostCount} — three fallbacks in order. */
  private async fetchTotalPostCount(userInfo: TargetUser): Promise<number> {
    try {
      // Method A: Exact Search Count (API)
      const normalizedName = userInfo.name.replace(/ /g, '_');
      return await this.fetchRemoteCount(`user:${normalizedName}`);
    } catch (e: unknown) {
      log.warn('Counts API failed', {error: e});
    }

    // Method B: Profile API Fallback
    try {
      const profileUrl = `/users/${userInfo.id}.json`;
      const profile = await this.rateLimiter
        .fetch(profileUrl)
        .then(r => r.json());
      if (profile && typeof profile.post_upload_count === 'number') {
        return profile.post_upload_count;
      }
    } catch (_e2: unknown) {
      log.debug('Failed to fetch user profile', {error: _e2});
    }

    // Method C: DOM Fallback
    try {
      const parsed = this.parseUploadCountFromDom();
      // A malformed/absent count parses to NaN; every comparison against
      // NaN is false, which would put callers in a re-sync-on-every-click
      // loop. Fall through to the "could not determine" return instead.
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    } catch (_e3: unknown) {
      log.debug('Failed to parse DOM stats', {error: _e3});
    }

    return 0; // Failed
  }

  /**
   * Reads the "Uploads" count out of the profile page's statistics table
   * (rendered inside our `#danbooru-grass-wrapper`). Matches on the row's
   * label text rather than a fixed row index — a positional selector
   * silently reads a different row (e.g. "Deleted Uploads") if Danbooru
   * reorders the table — and falls back to the previous positional selector
   * if no labeled row is found, so currently-working pages don't regress.
   * @return {number} Parsed count, or NaN if none could be determined.
   */
  private parseUploadCountFromDom(): number {
    const rows = document.querySelectorAll('#danbooru-grass-wrapper table tr');
    for (const row of rows) {
      const labelCell = row.querySelector('th') ?? row.querySelector('td');
      const label = (labelCell?.textContent ?? '').trim().toLowerCase();
      // Exact match only: the same table carries "Upload Limit" and
      // "Deleted Uploads" rows, and a substring test would happily read the
      // account's upload allowance as its total post count. No match at all
      // → the positional fallback below.
      if (label !== 'uploads') continue;

      const cells = row.querySelectorAll('td');
      const valueCell = cells[cells.length - 1] ?? row.querySelector('td');
      // The count is normally a link (to /posts?tags=user:<name>), but a
      // plain-text cell is still worth parsing before giving up.
      const valueText = (valueCell?.querySelector('a') ?? valueCell)
        ?.textContent;
      return parseInt((valueText ?? '').replace(/,/g, ''), 10);
    }

    const statsLink = document.querySelector(
      '#danbooru-grass-wrapper > div:nth-child(1) > table > tbody > tr:nth-child(6) > td > a:nth-child(1)',
    );
    return statsLink
      ? parseInt((statsLink.textContent ?? '').replace(/,/g, ''), 10)
      : NaN;
  }

  /**
   * Syncs all posts for the user using parallel buffered fetching.
   * Orchestrator only — the three private helpers below
   * (calculateResumeStartId → createSyncPageWorker → finalizeSyncMetadata)
   * carry the actual logic.
   *
   * @param {Object} userInfo The user's info object.
   * @param {Function} onProgress Callback for progress updates (current, total).
   * @return {Promise<SyncOutcome>} `complete: false` when the run did not
   *   cover every page: the data is prefix-consistent but partial, so callers
   *   should warn rather than report success, and the next open resumes it.
   *   The two early returns below never fetched anything at all — they carry
   *   `started: false` so callers can tell "nothing changed" apart from
   *   "changed, but only partly".
   * @param options.pageLimit Posts per page, {@link SYNC_PAGE_LIMIT} unless
   *   a test serves smaller pages (a page shorter than this ends the run).
   */
  async syncAllPosts(
    userInfo: TargetUser,
    onProgress: (current: number, total: number, message?: string) => void,
    options: {pageLimit?: number} = {},
  ): Promise<SyncOutcome> {
    if (!userInfo.id) {
      log.error('User ID required for sync');
      return {complete: false, started: false};
    }

    const uploaderId = parseInt(userInfo.id ?? '0');

    // One sync at a time in this tab, and one per user across the tabs.
    if (AnalyticsDataManager.isGlobalSyncing) {
      log.warn('Sync already in progress');
      return {complete: false, started: false};
    }
    AnalyticsDataManager.isGlobalSyncing = true;
    AnalyticsDataManager.syncProgress = {current: 0, total: 0, message: ''};
    AnalyticsDataManager.onProgressCallback = onProgress;
    try {
      const run = await withSyncLock('sync', uploaderId, () =>
        this.runFullSync(userInfo, uploaderId, onProgress, options),
      );
      if (run.held) return run.value;
      log.warn('Another tab is syncing this user');
      return {complete: false, started: false, elsewhere: true};
    } finally {
      AnalyticsDataManager.isGlobalSyncing = false;
      AnalyticsDataManager.onProgressCallback = null;
    }
  }

  /** {@link syncAllPosts} once it holds the user's lock. */
  private async runFullSync(
    userInfo: TargetUser,
    uploaderId: number,
    onProgress: (current: number, total: number, message?: string) => void,
    options: {pageLimit?: number},
  ): Promise<SyncOutcome> {
    // Helper to broadcast progress
    const reportProgress = (c: number, t: number, msg: string = '') => {
      AnalyticsDataManager.syncProgress = {current: c, total: t, message: msg};
      if (AnalyticsDataManager.onProgressCallback) {
        AnalyticsDataManager.onProgressCallback(c, t, msg);
      }
      if (onProgress) onProgress(c, t, msg);
    };

    const perfStats = {
      totalPosts: 0,
      startId: 0,
      initialCurrentNo: 0,
      pagesCommitted: 0,
      finalCurrentNo: 0,
    };
    perfLogger.start('dbi:db:sync:full:total');
    const edge429sAtStart = this.rateLimiter.trafficSummary().edge429s;
    const syncStartedAt = Date.now();

    try {
      // Mid-sync until it completes: the stale-data cleanup keeps the rows
      // of a run that fails (T-404).
      await patchSyncMeta(this.db, uploaderId, {syncStartedAt});
      this.forgetLocalRows(uploaderId);

      // 1. Get total count
      const total = await perfLogger.wrap('dbi:db:sync:full:countQuery', () =>
        this.getTotalPostCount(userInfo),
      );
      perfStats.totalPosts = total;

      // 2. Resume Check — find startId + seed currentNo for sequential
      // `no` field assignment. See helper for the dropped early-return
      // guard ("startId === 0 && currentNo >= total" was unreachable —
      // currentNo only becomes positive when startId > 0).
      const resume = await this.calculateResumeStartId(uploaderId);
      const {startId} = resume;
      let {currentNo} = resume;
      if (startId === 0 && !resume.fresh) {
        await patchSyncMeta(this.db, uploaderId, {renumbering: true});
      }
      perfStats.startId = startId;
      perfStats.initialCurrentNo = currentNo;

      // A run from the start searches from the user's first post, not
      // `id:>0` (T-508). `startId` keeps meaning "from the start" for the
      // ghost prune and the completion stamps.
      const anchor = await this.syncAnchor(userInfo, startId);

      // 3. Worker pool — claim pages, fetch with retry, commit in order.
      // Danbooru refuses numbered pages past the viewer's page limit, so the
      // pool runs one segment of SYNC_SEGMENT_PAGES at a time: when a
      // segment runs out of page numbers with posts still coming, the next
      // one searches `id:>` the last post committed and counts from page 1.
      let stuck = false;
      const seenIds = new Set<number>();
      // The segment's last page once one came back short or empty, and the
      // pages lost after their retries: a page claimed past the last one
      // holds nothing, so losing it is no gap.
      let lastPage = Infinity;
      let lostPages: number[] = [];
      const pageFailed = () => stuck || lostPages.some(p => p <= lastPage);
      let lastSeenId = anchor;
      let segmentStartId = anchor;
      // The server's clock at the first page: the rows reflect Danbooru as
      // of then at the latest (T-402's change watermark).
      let firstResponseAt: number | null = null;
      for (;;) {
        let pageOffset = 1;
        let hasMore = true;
        const buffer = new Map<number, DanbooruPost[]>();
        let nextExpectedPage = 1;
        lastPage = Infinity;
        lostPages = [];

        const worker = this.createSyncPageWorker({
          userInfo,
          uploaderId,
          startId: segmentStartId,
          limit: options.pageLimit ?? SYNC_PAGE_LIMIT,
          getCurrentNo: () => currentNo,
          bumpCurrentNo: () => ++currentNo,
          total,
          buffer,
          getNextExpectedPage: () => nextExpectedPage,
          bumpNextExpectedPage: () => ++nextExpectedPage,
          claimPage: () =>
            pageOffset <= SYNC_SEGMENT_PAGES ? pageOffset++ : null,
          getHasMore: () => hasMore,
          setHasMore: v => {
            hasMore = v;
          },
          markFailed: page => {
            lostPages.push(page);
          },
          markLast: page => {
            lastPage = Math.min(lastPage, page);
          },
          markSeen: ids => {
            for (const id of ids) {
              seenIds.add(id);
              if (id > lastSeenId) lastSeenId = id;
            }
          },
          noteResponse: resp => {
            if (firstResponseAt !== null) return;
            firstResponseAt = responseServerTime(resp, Date.now());
            if (resume.fresh) this.notePendingSync(uploaderId, firstResponseAt);
          },
          reportProgress,
          perfStats,
        });

        const workers: Promise<void>[] = [];
        for (let i = 0; i < SYNC_WORKERS; i++) {
          workers.push(worker(i));
        }
        await Promise.all(workers);

        // Still more to fetch only if every page of the segment came back
        // with posts: no empty page (hasMore) and no failure.
        const segmentFull =
          hasMore && !pageFailed() && nextExpectedPage > SYNC_SEGMENT_PAGES;
        if (!segmentFull) break;
        if (lastSeenId <= segmentStartId) {
          // The next segment would repeat this one.
          log.error('Sync segment did not advance, stopping', {
            segmentStartId,
          });
          stuck = true;
          break;
        }
        segmentStartId = lastSeenId;
      }

      // Reconcile the re-fetched window before the completion stamps: drop
      // rows the remote no longer returns, so the local DB is a snapshot of
      // the window rather than a union of every sync that ever ran.
      const succeeded = !pageFailed();
      if (succeeded && perfStats.pagesCommitted > 0) {
        await this.pruneGhostPosts(uploaderId, startId, seenIds);
      }

      await this.finalizeSyncMetadata({
        userInfo,
        uploaderId,
        startId,
        total,
        committed: currentNo,
        reportProgress,
        succeeded,
        firstResponseAt: firstResponseAt ?? syncStartedAt,
      });

      perfStats.finalCurrentNo = currentNo;
      return {complete: succeeded, started: true};
    } finally {
      perfLogger.end('dbi:db:sync:full:total', perfStats);
      // The edge's rule is unknown; a long sync is the best sample of it.
      // Logged even with no 429, which bounds the limit from below (T-209).
      const traffic = this.rateLimiter.trafficSummary();
      log.info('Sync traffic', {
        edge429s: traffic.edge429s - edge429sAtStart,
        ...traffic.peakOk,
        pages: perfStats.pagesCommitted,
        elapsedMs: Date.now() - syncStartedAt,
      });
    }
  }

  /**
   * Notes what a first sync writes (`sync_meta.pendingSync`) from its first
   * page on: a resume that completes it can then put it on record.
   */
  private notePendingSync(uploaderId: number, firstResponseAt: number): void {
    void patchSyncMeta(this.db, uploaderId, {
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
  async needsRepairSync(
    userInfo: TargetUser,
    total: number | null,
  ): Promise<boolean> {
    const uploaderId = parseInt(userInfo.id ?? '0');
    if (!uploaderId || AnalyticsDataManager.isGlobalSyncing) return false;
    try {
      const reasons = await this.repairReasons(uploaderId);
      if (reasons.length === 0) return false;
      if (await syncLockHeld(uploaderId)) return false;
      const rows = await this.rowCount(uploaderId);
      if (reasons.some(r => r !== 'unfinished') || rows !== total) {
        log.info('Rows need a sync', {uploaderId, reasons});
        return true;
      }
      await this.finishCutOffSync(uploaderId);
      return false;
    } catch (e: unknown) {
      log.debug('Could not check the rows for a repair', {error: e});
      return false;
    }
  }

  /** Why {@link needsRepairSync} would sync the rows; none when they are fine. */
  private async repairReasons(
    uploaderId: number,
  ): Promise<Array<'unfinished' | 'gap' | 'overflow'>> {
    if ((await this.rowCount(uploaderId)) === 0) return [];
    const meta = await readSyncMeta(this.db, uploaderId);
    const reasons: Array<'unfinished' | 'gap' | 'overflow'> = [];
    if (meta?.syncStartedAt !== undefined || !lastSyncStamp(uploaderId)) {
      reasons.push('unfinished');
    }
    if (meta?.renumbering || !(await this.rowNumberingIntact(uploaderId))) {
      reasons.push('gap');
    }
    if (meta?.needsFullSync) reasons.push('overflow');
    return reasons;
  }

  /** Writes the records of a sync whose rows are all in ({@link needsRepairSync}). */
  private async finishCutOffSync(uploaderId: number): Promise<void> {
    const meta = await readSyncMeta(this.db, uploaderId);
    const at = meta?.syncStartedAt ?? Date.now();
    localStorage.setItem(
      `danbooru_grass_last_sync_${uploaderId}`,
      new Date(at).toISOString(),
    );
    await patchSyncMeta(this.db, uploaderId, current => ({
      syncStartedAt: undefined,
      ...finishedSyncPatch(current),
    }));
    await this.dropTimeZoneIfMixed(uploaderId);
    this.forgetLocalRows(uploaderId);
    log.info('Finished the records of a sync that was cut off', {uploaderId});
  }

  /** The id the sync's search starts after: the resume's, or {@link findFirstPostAnchor}'s. */
  private syncAnchor(userInfo: TargetUser, startId: number): Promise<number> {
    return startId === 0
      ? this.findFirstPostAnchor(userInfo)
      : Promise.resolve(startId);
  }

  /**
   * Where a sync from the start begins: one below the user's first post,
   * or 0 (T-508). `user:X order:id id:>0` makes Danbooru walk the primary
   * key from id 0 until the user's posts begin; for an account whose
   * uploads start millions of ids in, its first pages took 7–8 s logged in
   * and failed the 3 s logged-out limit with a 500 (browser check,
   * 2026-11-16: 3.4 s and a 500 against 0.35–0.66 s for the same posts
   * found by date or by `id:>` the first one). The first post is found with
   * `date:>=` the day before the join date, and trusted only when a count
   * finds none of the user's posts below it: a join date scraped wrong
   * (the profile scrape falls back to "now") would otherwise skip the older
   * posts. Any doubt or failure gives 0, the old search.
   */
  private async findFirstPostAnchor(userInfo: TargetUser): Promise<number> {
    const since = dayBeforeJoin(userInfo.joinDate);
    if (!since || !userInfo.name) return 0;
    const name = userInfo.name.replace(/ /g, '_');
    try {
      const params = new URLSearchParams({
        tags: `user:${name} order:id date:>=${since}`,
        limit: '1',
        only: 'id',
      });
      const resp = await this.rateLimiter.fetch(
        `/posts.json?${params.toString()}`,
      );
      if (!resp.ok) return 0;
      const body: unknown = await resp.json();
      const firstId = Array.isArray(body)
        ? (body[0] as {id?: unknown} | undefined)?.id
        : undefined;
      if (typeof firstId !== 'number' || firstId < 1) return 0;
      const below = await this.fetchRemoteCount(`user:${name} id:<${firstId}`);
      if (below !== 0) {
        log.warn('Posts before the first one found; syncing from id 0', {
          firstId,
          below,
        });
        return 0;
      }
      return firstId - 1;
    } catch (e: unknown) {
      log.debug('First post lookup failed; syncing from id 0', {error: e});
      return 0;
    }
  }

  /**
   * Find the resume cutoff for this user's posts and seed `currentNo` so
   * the worker's `no: ++currentNo` assignment continues from where the
   * last sync left off.
   *
   * Strategy: 1-month overlap. Walk backwards from the newest post until
   * we cross the `newest - 30 days` cutoff; that post's id is `startId`.
   * Re-syncing the trailing month catches metadata updates (score/tags)
   * without re-fetching everything.
   *
   * Fresh sync (no history): startId = 0, currentNo = 0, full pull.
   * Resume sync (startId > 0): currentNo = "count of this user's posts
   * with id ≤ startId", which keeps the sequential post numbers monotonic.
   *
   * Rows whose numbering has a gap ({@link rowNumberingIntact} false) sync
   * from the start instead (T-404): a resume re-fetches only the last
   * month and can never fill an older hole, so "Data Synchronization
   * Required" came back after every resume.
   *
   * Note: the original code had an unreachable `if (startId === 0 &&
   * total > 0 && currentNo >= total) return` early-return guard —
   * currentNo only becomes positive when startId > 0, so the guard
   * literally never fires. T-25 dropped it.
   */
  private async calculateResumeStartId(
    uploaderId: number,
  ): Promise<{startId: number; currentNo: number; fresh: boolean}> {
    perfLogger.start('dbi:db:sync:full:resumeCheck');
    const newestArr = await this.db.posts
      .where('uploader_id')
      .equals(uploaderId)
      .reverse()
      .limit(1)
      .toArray();
    let startId = 0;
    // A catch-up that ran past the page limit (T-407) left changes the rows
    // cannot get any other way: start over too.
    const meta =
      newestArr.length > 0
        ? await readSyncMeta(this.db, uploaderId)
        : undefined;
    const overflowed = meta?.needsFullSync === true;
    const intact =
      newestArr.length === 0 ||
      (!overflowed &&
        !meta?.renumbering &&
        (await this.rowNumberingIntact(uploaderId)));
    if (!intact) {
      log.warn('Syncing from the start', {
        uploaderId,
        reason: overflowed ? 'catch-up overflow' : 'numbering gap',
      });
    }

    if (newestArr.length > 0 && intact) {
      const newest = newestArr[0];
      const newestDate = new Date(newest.created_at);
      const cutOffDate = new Date(newestDate);
      cutOffDate.setMonth(cutOffDate.getMonth() - 1);

      // Find the first post that is OLDER than cutOffDate. .until() stops
      // iteration immediately after the first match.
      let cutOffFound = false;
      await this.db.posts
        .where('uploader_id')
        .equals(uploaderId)
        .reverse()
        .until(() => cutOffFound)
        .each((p: ApiItem) => {
          if (new Date(p['created_at']) < cutOffDate) {
            startId = p['id'];
            cutOffFound = true;
          }
        });

      // Fallback: if history is shorter than 1 month, startId stays 0
      // (Full Sync).
    }

    let currentNo = 0;
    if (startId > 0) {
      // This user's posts at or below startId, counted from the index's
      // primary keys (T-502): a `.filter()` here read every row of the
      // user only to look at its id (about 1 s for 50k rows).
      const ids = await this.db.posts
        .where('uploader_id')
        .equals(uploaderId)
        .primaryKeys();
      for (const id of ids) if (id <= startId) currentNo++;
    }
    perfLogger.end('dbi:db:sync:full:resumeCheck', {
      startId,
      initialCurrentNo: currentNo,
      hasHistory: newestArr.length > 0,
      intact,
    });
    return {startId, currentNo, fresh: newestArr.length === 0};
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
  private async pruneGhostPosts(
    uploaderId: number,
    startId: number,
    seenIds: Set<number>,
  ): Promise<number> {
    // Keys-only index scan: `id` IS the posts table's primary key, so the
    // range/seen filtering can happen on the returned numbers. A
    // filter().primaryKeys() combination would instantiate every row of what
    // can be a 100k-row table just to read its id back out.
    const allIds = (await this.db.posts
      .where('uploader_id')
      .equals(uploaderId)
      .primaryKeys()) as number[];
    const ghostIds = allIds.filter(id => id > startId && !seenIds.has(id));

    if (ghostIds.length === 0) return 0;

    await this.db.posts.bulkDelete(ghostIds);
    log.debug('Pruned remotely-deleted posts', {
      uploaderId,
      startId,
      pruned: ghostIds.length,
    });
    return ghostIds.length;
  }

  /**
   * Build the worker function used by the syncAllPosts worker pool.
   * Each worker:
   *   1. claims the next page via `claimPage` (shared atomic counter),
   *   2. fetches with retries on 429 / 5xx / timeout / network errors
   *      (classifySyncFetchError, up to SYNC_PAGE_MAX_ATTEMPTS),
   *   3. buffers the result by page number,
   *   4. drains the buffer in order — bulkPut'ing each batch with
   *      `no: ++currentNo` sequential numbering.
   *
   * Ordered commit ensures the `no` field is monotonic across the whole
   * sync even though pages may complete out of order.
   *
   * Workers stagger their start (200ms * workerId) so the initial burst
   * doesn't all hit the API at once. Each worker's cycle is the server's
   * time for a page (about 1 s live) plus WORKER_DELAY (400ms), so
   * SYNC_WORKERS sets the sync's real pace; the shared rate limiter
   * (`CONFIG.RATE_LIMITER`) caps it when pages come back faster or other
   * traffic joins.
   */
  private createSyncPageWorker(args: {
    userInfo: TargetUser;
    uploaderId: number;
    startId: number;
    /** Posts per page; a shorter page is the last. */
    limit: number;
    getCurrentNo: () => number;
    bumpCurrentNo: () => number;
    total: number;
    buffer: Map<number, DanbooruPost[]>;
    getNextExpectedPage: () => number;
    bumpNextExpectedPage: () => number;
    /** The next page number, or null once the segment has none left. */
    claimPage: () => number | null;
    getHasMore: () => boolean;
    setHasMore: (v: boolean) => void;
    /** A page lost after its retries. */
    markFailed: (page: number) => void;
    /** A page that came back short or empty: none after it holds posts. */
    markLast: (page: number) => void;
    markSeen: (ids: number[]) => void;
    /** Called with every successful page response (its `Date` header). */
    noteResponse: (resp: Response) => void;
    reportProgress: (c: number, t: number, msg?: string) => void;
    perfStats: {pagesCommitted: number};
  }): (workerId: number) => Promise<void> {
    const {
      userInfo,
      uploaderId,
      startId,
      limit,
      getCurrentNo,
      bumpCurrentNo,
      total,
      buffer,
      getNextExpectedPage,
      bumpNextExpectedPage,
      claimPage,
      getHasMore,
      setHasMore,
      markFailed,
      markLast,
      markSeen,
      noteResponse,
      reportProgress,
      perfStats,
    } = args;
    const WORKER_DELAY = 400; // pause between pages, per worker

    // T-26 baseline: arrow complexity 20. Worker body — retry/backoff +
    // buffer commit ordering + sequential `no` assignment + completion
    // detection. Already a T-25 extracted helper; further split would
    // fragment the retry state.
    // eslint-disable-next-line complexity
    return async (workerId: number) => {
      const workerLabel = `dbi:db:sync:full:worker.${workerId}`;
      const pageLabel = `dbi:db:sync:full:page.w${workerId}`;
      const bulkPutLabel = `dbi:db:sync:full:bulkPut.w${workerId}`;
      let pagesFetched = 0;
      let pagesCommittedByWorker = 0;
      perfLogger.start(workerLabel);

      // Staggered Start: Prevent initial burst
      if (workerId > 0) await new Promise(r => setTimeout(r, workerId * 200));

      try {
        while (getHasMore()) {
          // 1. Claim a page — once the buffer has room (T-504): while an
          // earlier page is stuck in its retries, the pages behind it wait
          // in memory, and more requests would only add to them.
          if (!(await waitForBufferRoom(buffer, getHasMore))) return;
          const currentPage = claimPage();
          if (currentPage === null) return;
          perfLogger.start(pageLabel);
          let pageFetchedCount = 0;
          let pageAttempts = 0;

          try {
            const params: Record<string, string> = {
              limit: String(limit),
              page: String(currentPage),
              tags: `user:${userInfo.name.replace(/ /g, '_')} order:id id:>${startId}`,
              only: SYNC_POST_FIELDS,
            };
            const q = new URLSearchParams(params);
            const url = `/posts.json?${q.toString()}`;

            const pending = buffer.size;
            reportProgress(
              getCurrentNo(),
              total,
              `Fetching Page ${currentPage} (Pending: ${pending})...`,
            );

            // Retry Logic — see classifySyncFetchError for what is retried.
            let items: DanbooruPost[] | null = null;
            let attempts = 0;
            while (attempts < SYNC_PAGE_MAX_ATTEMPTS) {
              const controller = new AbortController();
              const timeoutId = setTimeout(() => controller.abort(), 30000); // 30s Timeout
              try {
                const fetchResp = await this.rateLimiter.fetch(url, {
                  signal: controller.signal,
                });
                if (!fetchResp.ok) throw new Error(`HTTP ${fetchResp.status}`);
                noteResponse(fetchResp);
                items = await fetchResp.json();
                break; // Success
              } catch (err: unknown) {
                attempts++;
                const kind = classifySyncFetchError(err);
                workerLog.warn('Page fetch attempt failed', {
                  workerId,
                  page: currentPage,
                  attempt: attempts,
                  kind,
                  error: err instanceof Error ? err.message : String(err),
                });

                if (kind === 'fatal' || attempts >= SYNC_PAGE_MAX_ATTEMPTS) {
                  throw err; // Give up or fatal error
                }
                const waitMs = syncRetryDelayMs(
                  kind,
                  attempts,
                  this.rateLimiter.backoffRemainingMs(),
                );
                await new Promise(r => setTimeout(r, waitMs));
              } finally {
                clearTimeout(timeoutId);
              }
            }
            pageAttempts = attempts + 1;

            if (!items || items.length === 0) {
              markLast(currentPage);
              setHasMore(false); // Signal end
              return;
            }
            pageFetchedCount = items.length;
            pagesFetched++;

            // 2. Buffer the result
            buffer.set(currentPage, items);
            // A short page is the last (T-504): claim no more. Pages already
            // in flight past it come back empty.
            if (items.length < limit) {
              markLast(currentPage);
              setHasMore(false);
            }

            // 3. Ordered Commit Loop (Check if we can save)
            while (buffer.has(getNextExpectedPage())) {
              const expected = getNextExpectedPage();
              const batchItems = buffer.get(expected);
              buffer.delete(expected); // Remove from buffer

              if (batchItems && batchItems.length > 0) {
                // Assign Sequential Numbers
                const bulkData = batchItems.map((p: DanbooruPost) =>
                  toPostRecord(p, bumpCurrentNo()),
                );

                perfLogger.start(bulkPutLabel);
                await bulkPutSafe(this.db.posts, bulkData, () =>
                  evictOldestNonCurrentUser(this.db, uploaderId),
                );
                // Remember what the remote actually returned, so a clean run
                // can prune rows the remote no longer has (see pruneGhostPosts).
                markSeen(bulkData.map(r => r.id));
                perfLogger.end(bulkPutLabel, {
                  workerId,
                  page: expected,
                  count: bulkData.length,
                });
                pagesCommittedByWorker++;
                perfStats.pagesCommitted++;

                // Update Progress — currentNo is monotonic via bumpCurrentNo
                const current = getCurrentNo();
                reportProgress(current, total > current ? total : current);
              }

              bumpNextExpectedPage();
            }
          } catch (e: unknown) {
            workerLog.error('Page failed, stopping sync', {
              workerId,
              page: currentPage,
              error: e,
            });
            // Stopping here leaves the DB prefix-consistent (ordered commit),
            // so the next sync resumes cleanly — but the run did NOT cover
            // every page. Flag it so the caller skips the "synced" stamp and
            // warns, instead of reporting success over partial data.
            markFailed(currentPage);
            setHasMore(false);
          } finally {
            perfLogger.end(pageLabel, {
              workerId,
              page: currentPage,
              fetched: pageFetchedCount,
              attempts: pageAttempts,
            });
          }

          // Rate Limit Sleep
          if (getHasMore()) {
            await new Promise(r => setTimeout(r, WORKER_DELAY));
          }
        }
      } finally {
        perfLogger.end(workerLabel, {
          workerId,
          pagesFetched,
          pagesCommittedByWorker,
        });
      }
    };
  }

  /**
   * Post-sync metadata: stamp last-sync date, mark post-metadata
   * backfill complete for full (fresh) syncs, evict stale data from
   * other users, refresh aggregated stats, and request persistent
   * storage (first-time engagement signal). Idempotent across calls
   * — safe to invoke per sync.
   */
  private async finalizeSyncMetadata(args: {
    userInfo: TargetUser;
    uploaderId: number;
    startId: number;
    total: number;
    /** This user's post count after the run (resume seed + pages committed). */
    committed: number;
    reportProgress: (c: number, t: number, msg?: string) => void;
    succeeded: boolean;
    /** Server time of the run's first page response (ms). */
    firstResponseAt: number;
  }): Promise<void> {
    const {
      userInfo,
      uploaderId,
      startId,
      total,
      committed,
      reportProgress,
      succeeded,
      firstResponseAt,
    } = args;

    // Completion claims are only written when every page landed. Stamping
    // them after a failed page would tell the next open "this user is fully
    // synced" over partial data, and the resume would never happen. The
    // stats refresh below still runs — what we did commit is
    // prefix-consistent and should be reflected in the UI.
    if (succeeded) {
      // Save "Last Synced Date" metadata
      const lastSyncKey = `danbooru_grass_last_sync_${userInfo.id}`;
      localStorage.setItem(lastSyncKey, new Date().toISOString());

      // A fresh (startId 0) run wrote every row with the current fields
      // version (`POST_FIELDS_VERSION`). An incremental one touched only the
      // last month: older rows may still lack the fields, and the backfill
      // brings them up (T-403).
      if (startId === 0) {
        await this.recordFullSyncMeta(uploaderId, firstResponseAt);
      } else {
        await patchSyncMeta(this.db, uploaderId, current => ({
          syncStartedAt: undefined,
          ...finishedSyncPatch(current),
        }));
        await this.dropTimeZoneIfMixed(uploaderId);
      }
    }

    // Other users' stale data (cleanupStaleData) is no longer cleaned here:
    // the app runs it once the dashboard after the sync is painted (T-503).

    // Signal UI: Processing Stats. A failed run reports what it actually
    // committed — painting total/total here showed "46,894 / 46,894 (100%)"
    // over a sync that had stopped thousands of posts short.
    reportProgress(
      succeeded ? total : Math.min(committed, total),
      total,
      'PREPARING',
    );

    // Refresh the critical (cheap, must-be-fresh) stats after sync. If startId
    // was 0, it was a Full Sync; otherwise it's a Partial Sync. Heavy tag
    // distributions freshen post-paint via the dashboard's SWR revalidate.
    // The rows changed: count them again (T-406).
    this.forgetLocalRows(uploaderId);
    await this.refreshCriticalStats(userInfo, startId === 0);

    // First successful sync = meaningful engagement signal. Ask the
    // browser for persistent storage so this user's analytics survive
    // Safari ITP / Chrome eviction heuristics. Idempotent across calls.
    await requestPersistence();
  }

  /**
   * After a sync that wrote every one of the user's rows from the first
   * post on (T-402): the rows hold the current fields version
   * (`POST_FIELDS_VERSION`), reflect Danbooru as of the run's first response,
   * and carry `created_at` strings in the viewer's current time zone. A resume
   * sync, which re-fetches only the last month, changes none of the three. The
   * sync is over: its in-progress mark goes (T-404).
   */
  private async recordFullSyncMeta(
    uploaderId: number,
    firstResponseAt: number,
  ): Promise<void> {
    await patchSyncMeta(this.db, uploaderId, {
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

  /**
   * Quickly syncs all posts for small users (total ≤ 1200) using sequential
   * cursor-based pagination. Simpler and faster than the full worker-pool approach.
   * @param {TargetUser} userInfo The user's info object.
   * @param {Function=} onProgress Optional progress callback (current, total, message).
   * @return {Promise<void>}
   */
  async quickSyncAllPosts(
    userInfo: TargetUser,
    onProgress?: (current: number, total: number, msg?: string) => void,
  ): Promise<void> {
    if (!userInfo.id || !userInfo.name) return;

    if (AnalyticsDataManager.isGlobalSyncing) {
      log.warn('Sync already in progress');
      return;
    }
    AnalyticsDataManager.isGlobalSyncing = true;
    AnalyticsDataManager.syncProgress = {current: 0, total: 0, message: ''};
    AnalyticsDataManager.onProgressCallback = onProgress || null;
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
            this.forgetLocalRows(uploaderId);
            return;
          }
          await this.runQuickSync(userInfo, uploaderId, onProgress);
        },
        {wait: true},
      );
    } finally {
      AnalyticsDataManager.isGlobalSyncing = false;
      AnalyticsDataManager.onProgressCallback = null;
    }
  }

  /** {@link quickSyncAllPosts} once it holds the user's lock. */
  private async runQuickSync(
    userInfo: TargetUser,
    uploaderId: number,
    onProgress?: (current: number, total: number, msg?: string) => void,
  ): Promise<void> {
    const reportProgress = (c: number, t: number, msg: string = '') => {
      AnalyticsDataManager.syncProgress = {current: c, total: t, message: msg};
      if (AnalyticsDataManager.onProgressCallback) {
        AnalyticsDataManager.onProgressCallback(c, t, msg);
      }
      if (onProgress) onProgress(c, t, msg);
    };

    const perfStats = {totalPosts: 0, pages: 0, writtenPosts: 0};
    perfLogger.start('dbi:db:sync:quick:total');

    try {
      const normalizedName = userInfo.name.replace(/ /g, '_');

      // 1. Get total count
      const total = await perfLogger.wrap('dbi:db:sync:quick:countQuery', () =>
        this.getTotalPostCount(userInfo),
      );
      perfStats.totalPosts = total;
      reportProgress(0, total, 'Fetching posts...');

      // Mid-sync until it completes (T-404): a failed run's rows survive
      // the stale-data cleanup. Cleared by recordFullSyncMeta.
      await patchSyncMeta(this.db, uploaderId, {syncStartedAt: Date.now()});

      // From the user's first post rather than id 0 (T-508).
      const anchor = await this.findFirstPostAnchor(userInfo);

      // 2. Clear existing posts for a clean re-fetch
      await this.db.posts.where('uploader_id').equals(uploaderId).delete();
      this.forgetLocalRows(uploaderId);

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

        const resp = await this.rateLimiter.fetch(url);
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
        await bulkPutSafe(this.db.posts, bulkData, () =>
          evictOldestNonCurrentUser(this.db, uploaderId),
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
      await this.recordFullSyncMeta(uploaderId, firstResponseAt ?? Date.now());

      // 5. Other users' stale data: the app cleans it after the dashboard
      // is painted (T-503).

      // 6. Signal UI: Processing Stats
      reportProgress(no, no, 'PREPARING');

      // 7. Refresh critical stats (full sync). Heavy tag distributions
      // freshen post-paint via the dashboard's SWR revalidate.
      this.forgetLocalRows(uploaderId);
      await this.refreshCriticalStats(userInfo, true);

      // Engagement signal — see syncAllPosts for rationale.
      await requestPersistence();
    } finally {
      perfLogger.end('dbi:db:sync:quick:total', perfStats);
    }
  }

  /**
   * Cleans up data for other users if they haven't been synced in 14 days.
   * Run by the app after a sync, once its dashboard is painted (T-503):
   * inside the sync it held the dashboard back while it deleted.
   * @param {number|string} currentUserId - The ID of the currently active user (to skip).
   */
  async cleanupStaleData(currentUserId: number | string): Promise<void> {
    const currentId =
      typeof currentUserId === 'number'
        ? currentUserId
        : parseInt(currentUserId);
    const THRESHOLD = CONFIG.ANALYTICS_CLEANUP_THRESHOLD_MS;
    const now = new Date().getTime();

    try {
      // 1. Get all unique uploader_ids from DB
      // Dexie doesn't have a direct 'distinct' query efficiently without keys.
      // But we can iterate unique keys if indexed? 'uploader_id' is indexed.
      const allIds = await this.db.posts.orderBy('uploader_id').uniqueKeys();

      for (const uid of allIds) {
        if (uid === currentId) continue; // Skip current user

        const syncKey = `danbooru_grass_last_sync_${uid}`;
        const lastSyncStr = localStorage.getItem(syncKey);
        const meta = await readSyncMeta(this.db, uid as number);

        const shouldDelete = isStaleUser(
          lastSyncStr ? new Date(lastSyncStr).getTime() : null,
          meta,
          now,
          THRESHOLD,
        );

        if (shouldDelete) {
          await deleteUserData(this.db, uid as number);
        }
      }
    } catch (e: unknown) {
      log.warn('Stale data cleanup failed', {error: e});
    }
    // The user dashboard writes implication rows too; without this they were
    // only pruned by a tag page's daily sweep (T-505, from T-309).
    await pruneImplicationCache(this.db, now);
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
  async refreshCriticalStats(
    userInfo: TargetUser,
    isFullSync: boolean = false,
  ): Promise<void> {
    perfLogger.start('dbi:db:refresh:total');
    try {
      await Promise.all([
        perfLogger.wrap('dbi:db:refresh:status', () =>
          this.getStatusDistribution(userInfo, null, true),
        ),
        perfLogger.wrap('dbi:db:refresh:rating', () =>
          this.getRatingDistribution(userInfo, null, true),
        ),
        // Warm the level-change-history cache on every sync — the dashboard
        // always reads it, and the API is cheap (no per-user search
        // combinatorics).
        perfLogger.wrap('dbi:db:refresh:levelChanges', () =>
          this.getLevelChangeHistory(userInfo, true),
        ),
        // Warm the milestones cache for the step=1000 view that renderDashboard
        // always requests. Both NSFW values so toggling is a cache hit too —
        // NSFW first: its thumbnail lookup covers every milestone row, so the
        // SFW pass finds them filled instead of asking for the same posts
        // (T-506).
        (async () => {
          await perfLogger.wrap('dbi:db:refresh:milestonesNsfw', () =>
            this.getMilestones(userInfo, true, 1000, true),
          );
          await perfLogger.wrap('dbi:db:refresh:milestonesSfw', () =>
            this.getMilestones(userInfo, false, 1000, true),
          );
        })(),
        // Popular posts are API-driven (order:score, age:<1w) and cached in
        // piestats. Refresh on EVERY sync — a partial (incremental) sync must
        // freshen them too, otherwise the post-sync dashboard render serves
        // the pre-sync cache. (Previously gated to full sync only, which left
        // large users' Recent/Most Popular stale after every re-sync.)
        perfLogger.wrap('dbi:db:refresh:topPostsByType', () =>
          this.getTopPostsByType(userInfo, true),
        ),
        perfLogger.wrap('dbi:db:refresh:recentPopular', () =>
          this.getRecentPopularPosts(userInfo, true),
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
  async clearUserData(userInfo: TargetUser): Promise<boolean> {
    if (!userInfo.id) return false;
    if (AnalyticsDataManager.isGlobalSyncing) return false;
    const uploaderId = parseInt(userInfo.id);
    const cleared = await withSyncLock('sync', uploaderId, async () => {
      const backfill = AnalyticsDataManager.backfillRuns.get(uploaderId);
      if (backfill?.run) backfill.run.over = true;
      await deleteUserData(this.db, uploaderId);
      this.forgetLocalRows(uploaderId);
    });
    if (!cleared.held) return false;

    // The old backfill-complete flag (no longer read since T-403, which
    // keys the backfill on sync_meta.fieldsVersion) is dropped with the rows.
    localStorage.removeItem(`di_post_metadata_v2_${uploaderId}`);
    return true;
  }
}
