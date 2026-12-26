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
import type {Database} from './database';
import type {RateLimitedFetch} from './rate-limiter';
import {perfLogger} from './perf-logger';
import {createLogger} from './logger';
import {
  deleteUserData,
  evictOldestNonCurrentUser,
  writeSafe,
} from './quota-manager';
import {withSyncLock} from './sync-lock';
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
import {SYNC_SEGMENT_PAGES} from './analytics/sync-full';
import * as syncStart from './analytics/sync-start';
import * as syncFull from './analytics/sync-full';
import * as syncQuick from './analytics/sync-quick';
import * as postCount from './analytics/post-count';
import * as syncRepair from './analytics/sync-repair';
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

  getTotalPostCount(userInfo: TargetUser): Promise<number> {
    return postCount.getTotalPostCount(this, userInfo);
  }

  parseUploadCountFromDom(): number {
    return postCount.parseUploadCountFromDom();
  }

  syncAllPosts(
    userInfo: TargetUser,
    onProgress: (current: number, total: number, message?: string) => void,
    options: {pageLimit?: number} = {},
  ): Promise<SyncOutcome> {
    return syncFull.syncAllPosts(this, userInfo, onProgress, options);
  }

  notePendingSync(uploaderId: number, firstResponseAt: number): void {
    return syncRepair.notePendingSync(this, uploaderId, firstResponseAt);
  }

  needsRepairSync(
    userInfo: TargetUser,
    total: number | null,
  ): Promise<boolean> {
    return syncRepair.needsRepairSync(this, userInfo, total);
  }

  syncAnchor(userInfo: TargetUser, startId: number): Promise<number> {
    return syncStart.syncAnchor(this, userInfo, startId);
  }

  findFirstPostAnchor(userInfo: TargetUser): Promise<number> {
    return syncStart.findFirstPostAnchor(this, userInfo);
  }

  calculateResumeStartId(
    uploaderId: number,
  ): Promise<{startId: number; currentNo: number; fresh: boolean}> {
    return syncStart.calculateResumeStartId(this, uploaderId);
  }

  pruneGhostPosts(
    uploaderId: number,
    startId: number,
    seenIds: Set<number>,
  ): Promise<number> {
    return syncRepair.pruneGhostPosts(this, uploaderId, startId, seenIds);
  }

  recordFullSyncMeta(
    uploaderId: number,
    firstResponseAt: number,
  ): Promise<void> {
    return syncRepair.recordFullSyncMeta(this, uploaderId, firstResponseAt);
  }

  quickSyncAllPosts(
    userInfo: TargetUser,
    onProgress?: (current: number, total: number, msg?: string) => void,
  ): Promise<void> {
    return syncQuick.quickSyncAllPosts(this, userInfo, onProgress);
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
