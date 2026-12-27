import {DataManager} from './data-manager';
import type {LocalDistributions} from './local-distributions';
import type {TagRankCardData} from './tag-uploader-rank';
import type {ProfileCardData} from './profile-card';
import type {Database} from './database';
import type {RateLimitedFetch} from './rate-limiter';
import {WINDOW_SIZE} from './profile-summary';
import {syncState} from './analytics/sync-state';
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
import * as catchUp from './analytics/catch-up';
import * as cleanup from './analytics/cleanup';
import * as backfill from './analytics/backfill';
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
import * as cardRows from './analytics/card-rows';

/**
 * The user dashboard's data: the syncs, the statistics and the pies.
 *
 * The class holds what one open shares (the memos, the marks of failed
 * loads) and is what callers and tests know; the work is in the modules of
 * `analytics/`, whose functions take the manager as their first argument.
 * A module calls another's function through the manager, so that a test
 * that replaces a method sees every call of it.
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

  /**
   * The statistics (by cache key) whose last run failed with nothing saved
   * to show instead. Their loaders answer with an empty list, which alone
   * reads as "there is none"; a later run that saves clears the mark.
   */
  readonly failedLoads = new Set<string>();

  /** Saves a statistic: a run that got this far did not fail. */
  override async saveStats(
    key: string,
    userId: string | number,
    data: unknown,
  ): Promise<void> {
    this.failedLoads.delete(key);
    await super.saveStats(key, userId, data);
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

  // The statistics cache.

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

  loadFailed(cacheKey: string): boolean {
    return statsCache.loadFailed(this, cacheKey);
  }

  failedLoad(cacheKey: string): never[] {
    return statsCache.failedLoad(this, cacheKey);
  }

  countBatch(): CountBatch {
    return statsCache.countBatch(this);
  }

  // The scan of the rows.

  forgetLocalRows(uploaderId: number): void {
    return rowScan.forgetLocalRows(this, uploaderId);
  }

  rowsVersion(uploaderId: number): number {
    return rowScan.rowsVersion(this, uploaderId);
  }

  scanRows(
    uploaderId: number,
    added: readonly PostRecord[] = [],
  ): Promise<RowSnapshot> {
    return rowScan.scanRows(this, uploaderId, added);
  }

  cardRowsMark(uploaderId: number, total: number): Promise<string> {
    return cardRows.cardRowsMark(this, uploaderId, total);
  }

  scanWithNewUploads(
    userInfo: TargetUser,
    uploaderId: number,
    missing: number,
  ): Promise<RowSnapshot | null> {
    return cardRows.scanWithNewUploads(this, userInfo, uploaderId, missing);
  }

  getRowSnapshot(uploaderId: number): Promise<RowSnapshot> {
    return rowScan.getRowSnapshot(this, uploaderId);
  }

  // The post count.

  getTotalPostCount(userInfo: TargetUser): Promise<number> {
    return postCount.getTotalPostCount(this, userInfo);
  }

  parseUploadCountFromDom(): number {
    return postCount.parseUploadCountFromDom();
  }

  noteProfileCount(userInfo: TargetUser, uploaderId: number): Promise<void> {
    return postCount.noteProfileCount(this, userInfo, uploaderId);
  }

  // The syncs.

  syncAllPosts(
    userInfo: TargetUser,
    onProgress: (current: number, total: number, message?: string) => void,
    options: {pageLimit?: number} = {},
  ): Promise<SyncOutcome> {
    return syncFull.syncAllPosts(this, userInfo, onProgress, options);
  }

  quickSyncAllPosts(
    userInfo: TargetUser,
    onProgress?: (current: number, total: number, msg?: string) => void,
  ): Promise<void> {
    return syncQuick.quickSyncAllPosts(this, userInfo, onProgress);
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

  notePendingSync(uploaderId: number, firstResponseAt: number): void {
    return syncRepair.notePendingSync(this, uploaderId, firstResponseAt);
  }

  needsRepairSync(
    userInfo: TargetUser,
    total: number | null,
  ): Promise<boolean> {
    return syncRepair.needsRepairSync(this, userInfo, total);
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

  // The fields backfill and the change catch-up.

  needsPostMetadataBackfill(userInfo: TargetUser): Promise<boolean> {
    return backfill.needsPostMetadataBackfill(this, userInfo);
  }

  backfillPostMetadata(
    userInfo: TargetUser,
    onProgress?: (current: number, total: number) => void,
  ): Promise<void> {
    return backfill.backfillPostMetadata(this, userInfo, onProgress);
  }

  rewriteRows(
    uploaderId: number,
    posts: DanbooruPost[],
    changed: (post: DanbooruPost, row: PostRecord) => boolean,
  ): Promise<number> {
    return backfill.rewriteRows(this, uploaderId, posts, changed);
  }

  catchUpChanges(userInfo: TargetUser): Promise<{changed: number}> {
    return catchUp.catchUpChanges(this, userInfo);
  }

  dropTimeZoneIfMixed(uploaderId: number): Promise<void> {
    return catchUp.dropTimeZoneIfMixed(this, uploaderId);
  }

  // Cleanup.

  cleanupStaleData(currentUserId: number | string): Promise<void> {
    return cleanup.cleanupStaleData(this, currentUserId);
  }

  refreshCriticalStats(
    userInfo: TargetUser,
    isFullSync: boolean = false,
  ): Promise<void> {
    return cleanup.refreshCriticalStats(this, userInfo, isFullSync);
  }

  clearUserData(userInfo: TargetUser): Promise<boolean> {
    return cleanup.clearUserData(this, userInfo);
  }

  // The pies.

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

  localTagDistribution(
    kind: 'character' | 'copyright',
    userInfo: TargetUser,
    local: LocalDistributions,
    withThumbs: boolean,
  ): Promise<DistributionItem[]> {
    return localPies.localTagDistribution(
      this,
      kind,
      userInfo,
      local,
      withThumbs,
    );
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

  filterTopLevelCandidates(
    candidates: DanbooruRelatedTag[],
  ): Promise<DanbooruRelatedTag[]> {
    return distributions.filterTopLevelCandidates(this, candidates);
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
  ): Promise<DistributionItem[]> {
    return artistSourcePies.getSourceDistribution(this, userInfo, forceRefresh);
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
    persist: boolean,
    now: boolean,
  ): Promise<void> {
    return thumbnails.attachThumbs(
      this,
      cacheKey,
      uploaderId,
      items,
      userInfo,
      persist,
      now,
    );
  }

  enrichDeferredThumbnails(
    cacheKey: string,
    userInfo: TargetUser,
  ): Promise<void> {
    return thumbnails.enrichDeferredThumbnails(this, cacheKey, userInfo);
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
    persist = true,
  ): Promise<void> {
    return thumbnails.enrichThumbnails(
      this,
      cacheKey,
      uploaderId,
      items,
      userInfo,
      persist,
    );
  }

  // The other widgets.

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

  getSyncStats(
    userInfo: TargetUser,
  ): Promise<{count: number; lastSync: string | null}> {
    return history.getSyncStats(this, userInfo);
  }

  getSummaryStats(userInfo: TargetUser): Promise<SummaryStats> {
    return history.getSummaryStats(this, userInfo);
  }

  getMonthlyStats(
    userInfo: TargetUser,
    minDate: Date | null = null,
  ): Promise<MonthlyStatEntry[]> {
    return history.getMonthlyStats(this, userInfo, minDate);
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

  // The profile card and the preview popover.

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
    syncsFirst?: (stored: number, total: number) => boolean,
  ): Promise<ProfileCardData> {
    return profileCardLoader.getProfileCard(this, userInfo, total, syncsFirst);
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
}
