import {DataManager} from './data-manager';
import {
  afterCatchUpPage,
  startCatchUp,
  type CatchUpCursor,
  type CatchUpStep,
} from './change-catch-up';
import type {LocalDistributions} from './local-distributions';
import {
  LOCAL_PIES_FIELDS_VERSION,
  POST_FIELDS_VERSION,
  SYNC_POST_FIELDS,
  toPostRecord,
} from './post-record';
import type {TagRankCardData} from './tag-uploader-rank';
import type {ProfileCardData} from './profile-card';
import {
  patchSyncMeta,
  readSyncMeta,
  responseServerTime,
  viewerTimeZone,
  lastUsedAt,
  type SyncMetaPatch,
} from './sync-meta';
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
import {WINDOW_SIZE} from './profile-summary';
import {CONFIG} from '../config';
import {syncState} from './analytics/sync-state';
import {pruneImplicationCache} from './top-level-tags';
import type {TasteTimeline} from './taste-timeline';
import type {
  SignatureData,
  SignatureTag,
  SignatureRows,
} from './signature-tags';
import type {UploaderType} from './uploader-type';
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
  PostRecord,
  DanbooruPost,
  DanbooruRelatedTag,
  PostPreview,
  ActivityDistribution,
  SourceTally,
  SyncOutcome,
  WindowPoint,
} from '../types';
import {
  type PostRating,
  POST_RATINGS,
  type PostsByRating,
  type SummaryStats,
  type MilestoneEntry,
  type MonthlyStatEntry,
  type PromotionEvent,
  type LevelChangeEvent,
  type TimelineMilestone,
} from './analytics/types';
import type {CountProgress, CountBatch} from './analytics/stats-cache';
import {
  type RowSnapshot,
  type RowMemos,
  rowMemosOf,
} from './analytics/row-scan';
import {
  SIGNATURE_SIZES_KEY,
  UPLOADER_TYPE_SIZES_KEY,
} from './analytics/signature-loader';
import * as profileCardLoader from './analytics/profile-card-loader';
import * as signatureLoader from './analytics/signature-loader';
import * as rowWidgets from './analytics/row-widgets';
import * as artistSourcePies from './analytics/artist-source-pies';
import * as localPies from './analytics/local-pies';
import * as distributions from './analytics/distributions';
import * as thumbnails from './analytics/thumbnails';
import * as favCopyrightPie from './analytics/fav-copyright-pie';
import * as tagCloud from './analytics/tag-cloud';
import * as createdTags from './analytics/created-tags';
import * as history from './analytics/history';
import * as milestones from './analytics/milestones';
import * as postCards from './analytics/post-cards';
import * as secondaryDistributions from './analytics/secondary-distributions';
import * as preview from './analytics/preview';
import * as statsCache from './analytics/stats-cache';
import * as rowScan from './analytics/row-scan';

const log = createLogger('Analytics');
const workerLog = createLogger('Analytics:Worker');

/**
 * How long `getTotalPostCount` reuses an in-flight/just-resolved lookup.
 * Sized to span one report click's fan-out (pre-check → sync → header →
 * distributions), not to act as a cache — see getTotalPostCount.
 */
const TOTAL_COUNT_MEMO_MS = 30_000;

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

  /** The tab's one sync ({@link syncState}), as its readers know it. */
  static get isGlobalSyncing(): boolean {
    return syncState.running;
  }
  static set isGlobalSyncing(on: boolean) {
    syncState.running = on;
  }
  static get syncProgress(): SyncProgress {
    return syncState.progress;
  }
  static set syncProgress(progress: SyncProgress) {
    syncState.progress = progress;
  }
  static get onProgressCallback(): typeof syncState.onProgress {
    return syncState.onProgress;
  }
  static set onProgressCallback(callback: typeof syncState.onProgress) {
    syncState.onProgress = callback;
  }

  /**
   * Short-lived per-user memo for {@link getTotalPostCount}. Instance-scoped:
   * the callers that pile up within one interaction share a manager, and
   * keeping it off the class avoids leaking a count between page contexts.
   */
  totalCountMemo = new Map<string, {at: number; promise: Promise<number>}>();

  /** One scan's local distributions per user ({@link getLocalDistributions}). */
  localDistributionsMemo: RowMemos['distributions'];

  /**
   * Thumbnails a counts-only call left for later ({@link attachThumbs}), and
   * those of the Artist pie counted by {@link prepareLocalPieTabs}.
   */
  deferredThumbs = new Map<
    string,
    {items: DistributionItem[]; persist: boolean}
  >();

  /** One scan of a user's rows per dashboard open ({@link getRowSnapshot}). */
  rowSnapshotMemo: RowMemos['snapshots'];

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

  tryGetCachedStats<T>(
    cacheKey: string,
    uploaderId: number | null,
    forceRefresh: boolean,
    maxAgeMs?: number,
  ): Promise<T | null> {
    return statsCache.tryGetCachedStats(
      this,
      cacheKey,
      uploaderId,
      forceRefresh,
      maxAgeMs,
    );
  }

  cacheUnlessPartial<T>(
    cacheKey: string,
    uploaderId: number,
    result: T,
    failed: boolean,
  ): Promise<T> {
    return statsCache.cacheUnlessPartial(
      this,
      cacheKey,
      uploaderId,
      result,
      failed,
    );
  }

  /**
   * The statistics (by cache key) whose last run failed with nothing saved
   * to show instead. Their loaders answer with an empty list, which alone
   * reads as "there is none"; a later run that saves clears the mark.
   */
  readonly failedLoads = new Set<string>();

  loadFailed(cacheKey: string): boolean {
    return statsCache.loadFailed(this, cacheKey);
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

  failedLoad(cacheKey: string): never[] {
    return statsCache.failedLoad(this, cacheKey);
  }

  countBatch(): CountBatch {
    return statsCache.countBatch(this);
  }

  fetchThumbnailWithRetry(
    tags: string,
    retries: number = 3,
    delay: number = 2000,
  ): Promise<{id: number; url: string} | null> {
    return thumbnails.fetchThumbnailWithRetry(this, tags, retries, delay);
  }

  fetchThumbnailPosts(
    url: string,
    retries = 3,
    delay = 2000,
  ): Promise<DanbooruPost[]> {
    return thumbnails.fetchThumbnailPosts(this, url, retries, delay);
  }

  getSyncStats(
    userInfo: TargetUser,
  ): Promise<{count: number; lastSync: string | null}> {
    return history.getSyncStats(this, userInfo);
  }

  getSummaryStats(userInfo: TargetUser): Promise<SummaryStats> {
    return history.getSummaryStats(this, userInfo);
  }

  buildMilestoneTargets(
    total: number,
    customStep: 'auto' | 'repdigit' | number,
  ): number[] {
    return milestones.buildMilestoneTargets(total, customStep);
  }

  getNextMilestone(
    total: number,
    customStep: 'auto' | 'repdigit' | number,
  ): number | null {
    return milestones.getNextMilestone(total, customStep);
  }

  getMilestones(
    userInfo: TargetUser,
    isNsfwEnabled: boolean = false,
    customStep: 'auto' | 'repdigit' | number = 'auto',
    forceRefresh: boolean = false,
  ): Promise<MilestoneEntry[]> {
    return milestones.getMilestones(
      this,
      userInfo,
      isNsfwEnabled,
      customStep,
      forceRefresh,
    );
  }

  getMonthlyStats(
    userInfo: TargetUser,
    minDate: Date | null = null,
  ): Promise<MonthlyStatEntry[]> {
    return history.getMonthlyStats(this, userInfo, minDate);
  }

  getStatusDistribution(
    userInfo: TargetUser,
    startDate: string | Date | null = null,
    forceRefresh: boolean = false,
  ): Promise<{name: string; count: number; label: string}[]> {
    return distributions.getStatusDistribution(
      this,
      userInfo,
      startDate,
      forceRefresh,
    );
  }

  getRatingDistribution(
    userInfo: TargetUser,
    startDate: string | Date | null = null,
    forceRefresh: boolean = false,
  ): Promise<{rating: string; count: number; label: string}[]> {
    return distributions.getRatingDistribution(
      this,
      userInfo,
      startDate,
      forceRefresh,
    );
  }

  getTagCloudData(
    userInfo: TargetUser,
    categoryId: number,
    forceRefresh: boolean = false,
  ): Promise<TagCloudItem[]> {
    return tagCloud.getTagCloudData(this, userInfo, categoryId, forceRefresh);
  }

  static parseNewGeneralTags(
    body: string,
    targetUser: string,
    reportDate: string,
  ): {tagName: string; reportDate: string}[] {
    return createdTags.parseNewGeneralTags(body, targetUser, reportDate);
  }

  getCreatedTags(
    userInfo: TargetUser,
    onProgress?: (message: string) => void,
  ): Promise<CreatedTagItem[]> {
    return createdTags.getCreatedTags(this, userInfo, onProgress);
  }

  getCharacterDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    withThumbs = true,
  ): Promise<DistributionItem[]> {
    return distributions.getCharacterDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
      withThumbs,
    );
  }

  getCopyrightDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    withThumbs = true,
  ): Promise<DistributionItem[]> {
    return distributions.getCopyrightDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
      withThumbs,
    );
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

  getLocalDistributions(
    uploaderId: number,
  ): Promise<LocalDistributions | null> {
    return localPies.getLocalDistributions(this, uploaderId);
  }

  getLocalTagCounts(uploaderId: number): Promise<LocalDistributions | null> {
    return localPies.getLocalTagCounts(this, uploaderId);
  }

  getLocalSourceCounts(uploaderId: number): Promise<LocalDistributions | null> {
    return localPies.getLocalSourceCounts(this, uploaderId);
  }

  fillFromLocalTags<T extends {count: number}>(
    uploaderId: number,
    slices: T[],
    countOf: (slice: T, local: LocalDistributions) => number,
  ): Promise<boolean> {
    return localPies.fillFromLocalTags(this, uploaderId, slices, countOf);
  }

  forgetLocalRows(uploaderId: number): void {
    return rowScan.forgetLocalRows(this, uploaderId);
  }

  localTagDistribution(
    kind: 'character' | 'copyright',
    userInfo: TargetUser,
    local: LocalDistributions,
    reportSubStatus: ((msg: string) => void) | null,
    withThumbs: boolean,
  ): Promise<DistributionItem[]> {
    return localPies.localTagDistribution(
      this,
      kind,
      userInfo,
      local,
      reportSubStatus,
      withThumbs,
    );
  }

  attachSubTagBreakdowns(
    top10: DistributionItem[],
    allUserTags: DanbooruRelatedTag[],
    countQueryPrefix: string,
    counts: CountBatch,
  ): Promise<void> {
    return distributions.attachSubTagBreakdowns(
      this,
      top10,
      allUserTags,
      countQueryPrefix,
      counts,
    );
  }

  attachSubTagBreakdownsFrom(
    top10: DistributionItem[],
    userTagNames: Set<string>,
    subCount: (sub: string) => Promise<number>,
  ): Promise<void> {
    return distributions.attachSubTagBreakdownsFrom(
      this,
      top10,
      userTagNames,
      subCount,
    );
  }

  getFavCopyrightDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    onCountProgress?: CountProgress,
  ): Promise<DistributionItem[]> {
    return favCopyrightPie.getFavCopyrightDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
      onCountProgress,
    );
  }

  getTagRankCard(
    userName: string,
    tag: string,
    knownUserPosts: number | null = null,
  ): Promise<TagRankCardData> {
    return profileCardLoader.getTagRankCard(
      this,
      userName,
      tag,
      knownUserPosts,
    );
  }

  getProfileCard(
    userInfo: TargetUser,
    total: number,
    forceRefresh = false,
  ): Promise<ProfileCardData> {
    return profileCardLoader.getProfileCard(
      this,
      userInfo,
      total,
      forceRefresh,
    );
  }

  getArtistDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
    onCountProgress?: CountProgress,
    onEstimate?: (items: DistributionItem[]) => void,
  ): Promise<DistributionItem[]> {
    return artistSourcePies.getArtistDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
      onCountProgress,
      onEstimate,
    );
  }

  prepareLocalPieTabs(userInfo: TargetUser): Promise<{
    artist: DistributionItem[];
    source: DistributionItem[];
    artistIsNew: boolean;
  } | null> {
    return artistSourcePies.prepareLocalPieTabs(this, userInfo);
  }

  getSourceDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    _reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return artistSourcePies.getSourceDistribution(
      this,
      userInfo,
      forceRefresh,
      _reportSubStatus,
    );
  }

  getTopPostsByType(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
  ): Promise<PostsByRating> {
    return postCards.getTopPostsByType(this, userInfo, forceRefresh);
  }

  getRecentPopularPosts(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
  ): Promise<PostsByRating> {
    return postCards.getRecentPopularPosts(this, userInfo, forceRefresh);
  }

  getRecentPostsPreview(
    userInfo: TargetUser,
    limit = 20,
  ): Promise<PostPreview[]> {
    return preview.getRecentPostsPreview(this, userInfo, limit);
  }

  getRecentUploadWindow(
    userInfo: TargetUser,
    limit = WINDOW_SIZE,
    forceRefresh = false,
  ): Promise<WindowPoint[]> {
    return preview.getRecentUploadWindow(this, userInfo, limit, forceRefresh);
  }

  getAbandonedPostIds(postIds: number[]): Promise<Set<number>> {
    return preview.getAbandonedPostIds(this, postIds);
  }

  getActivityDistribution(
    userInfo: TargetUser,
    limit = 100,
  ): Promise<ActivityDistribution> {
    return preview.getActivityDistribution(this, userInfo, limit);
  }

  getRandomPosts(
    userInfo: TargetUser,
    ratings: readonly PostRating[] = POST_RATINGS,
  ): Promise<Partial<PostsByRating>> {
    return postCards.getRandomPosts(this, userInfo, ratings);
  }

  getScatterData(userInfo: TargetUser): Promise<ScatterDataPoint[]> {
    return rowWidgets.getScatterData(this, userInfo);
  }

  getGlanceHabits(userInfo: TargetUser): Promise<{
    days: string[];
    breadth: ProfileSummaryInput['breadth'] | null;
    sources: {life: SourceTally; lately: SourceTally} | null;
  }> {
    return rowWidgets.getGlanceHabits(this, userInfo);
  }

  getTasteTimeline(userInfo: TargetUser): Promise<TasteTimeline | null> {
    return rowWidgets.getTasteTimeline(this, userInfo);
  }

  signatureCharacter(
    uploaderId: number,
    rows: SignatureRows,
  ): Promise<(SignatureTag & {characters: number}) | null | undefined> {
    return signatureLoader.signatureCharacter(this, uploaderId, rows);
  }

  getSignatureTags(userInfo: TargetUser): Promise<SignatureData | null> {
    return signatureLoader.getSignatureTags(this, userInfo);
  }

  getUploaderType(userInfo: TargetUser): Promise<UploaderType | null> {
    return signatureLoader.getUploaderType(this, userInfo);
  }

  getUserNames(ids: number[]): Promise<Map<number, string>> {
    return signatureLoader.getUserNames(this, ids);
  }

  tagSizes(
    key: typeof SIGNATURE_SIZES_KEY | typeof UPLOADER_TYPE_SIZES_KEY,
    uploaderId: number,
    names: string[],
  ): Promise<Map<string, number>> {
    return signatureLoader.tagSizes(this, key, uploaderId, names);
  }

  getSignaturePicture(
    groups: number[][],
  ): Promise<{id: number; url: string} | null> {
    return signatureLoader.getSignaturePicture(this, groups);
  }

  formsOf(characters: string[]) {
    return signatureLoader.formsOf(this, characters);
  }

  getRowSnapshot(uploaderId: number): Promise<RowSnapshot> {
    return rowScan.getRowSnapshot(this, uploaderId);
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
  async rewriteRows(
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
  async dropTimeZoneIfMixed(uploaderId: number): Promise<void> {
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

  getUserStats(
    userInfo: TargetUser,
    force = false,
  ): Promise<{gentags_lt_10: number; tagcount_lt_10: number} | null> {
    return history.getUserStats(this, userInfo, force);
  }

  fetchPromotionDate(userName: string): Promise<string | null> {
    return history.fetchPromotionDate(this, userName);
  }

  getPromotionHistory(userInfo: {name: string}): Promise<PromotionEvent[]> {
    return history.getPromotionHistory(this, userInfo);
  }

  getLevelChangeHistory(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
  ): Promise<LevelChangeEvent[]> {
    return history.getLevelChangeHistory(this, userInfo, forceRefresh);
  }

  getTimelineMilestones(userInfo: TargetUser): Promise<TimelineMilestone[]> {
    return history.getTimelineMilestones(this, userInfo);
  }

  getCommentaryDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return secondaryDistributions.getCommentaryDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
    );
  }

  getTranslationDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return secondaryDistributions.getTranslationDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
    );
  }

  getGenderDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return secondaryDistributions.getGenderDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
    );
  }

  getBreastsDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return secondaryDistributions.getBreastsDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
    );
  }

  getHairLengthDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return secondaryDistributions.getHairLengthDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
    );
  }

  getHairColorDistribution(
    userInfo: TargetUser,
    forceRefresh: boolean = false,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<DistributionItem[]> {
    return secondaryDistributions.getHairColorDistribution(
      this,
      userInfo,
      forceRefresh,
      reportSubStatus,
    );
  }

  carryOverThumbs(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    aloneOnly = false,
  ): Promise<void> {
    return thumbnails.carryOverThumbs(
      this,
      cacheKey,
      uploaderId,
      items,
      aloneOnly,
    );
  }

  attachThumbs(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    userInfo: TargetUser,
    reportSubStatus: ((msg: string) => void) | null,
    persist: boolean,
    now: boolean,
  ): Promise<void> {
    return thumbnails.attachThumbs(
      this,
      cacheKey,
      uploaderId,
      items,
      userInfo,
      reportSubStatus,
      persist,
      now,
    );
  }

  enrichDeferredThumbnails(
    cacheKey: string,
    userInfo: TargetUser,
    reportSubStatus: ((msg: string) => void) | null = null,
  ): Promise<void> {
    return thumbnails.enrichDeferredThumbnails(
      this,
      cacheKey,
      userInfo,
      reportSubStatus,
    );
  }

  followWithThumbnails(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    userInfo: TargetUser,
    persist: boolean,
  ): void {
    return thumbnails.followWithThumbnails(
      this,
      cacheKey,
      uploaderId,
      items,
      userInfo,
      persist,
    );
  }

  enrichThumbnails(
    cacheKey: string,
    uploaderId: number,
    items: DistributionItem[],
    userInfo: TargetUser,
    _statusCallback: ((msg: string) => void) | null = null,
    persist = true,
  ): Promise<void> {
    return thumbnails.enrichThumbnails(
      this,
      cacheKey,
      uploaderId,
      items,
      userInfo,
      _statusCallback,
      persist,
    );
  }

  filterTopLevelCandidates(
    candidates: DanbooruRelatedTag[],
  ): Promise<DanbooruRelatedTag[]> {
    return distributions.filterTopLevelCandidates(this, candidates);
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
  parseUploadCountFromDom(): number {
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
  notePendingSync(uploaderId: number, firstResponseAt: number): void {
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
  syncAnchor(userInfo: TargetUser, startId: number): Promise<number> {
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
  async findFirstPostAnchor(userInfo: TargetUser): Promise<number> {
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
  async calculateResumeStartId(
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
  async pruneGhostPosts(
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
  async recordFullSyncMeta(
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
