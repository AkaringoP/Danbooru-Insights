import {DataManager} from './data-manager';
import {
  afterCatchUpPage,
  startCatchUp,
  type CatchUpCursor,
  type CatchUpStep,
} from './change-catch-up';
import type {LocalDistributions} from './local-distributions';
import {LOCAL_PIES_FIELDS_VERSION, SYNC_POST_FIELDS} from './post-record';
import type {TagRankCardData} from './tag-uploader-rank';
import type {ProfileCardData} from './profile-card';
import {
  patchSyncMeta,
  readSyncMeta,
  viewerTimeZone,
  lastUsedAt,
  type SyncMetaPatch,
} from './sync-meta';
import type {Database} from './database';
import type {RateLimitedFetch} from './rate-limiter';
import {perfLogger} from './perf-logger';
import {createLogger} from './logger';
import {deleteUserData} from './quota-manager';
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

const log = createLogger('Analytics');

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
      const running = backfill.backfillRuns.get(uploaderId);
      if (running?.run) running.run.over = true;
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
