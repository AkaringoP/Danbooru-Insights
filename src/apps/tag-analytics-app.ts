import {CONFIG} from '../config';
import {siteDayLinkHtml} from '../ui/seasonal-backdrop';
import {
  applyDashboardTheme,
  bindDashboardThemeChoice,
  resolveEffectiveDashboardTheme,
} from '../ui/theme-palette';
import type {RateLimitedFetch} from '../core/rate-limiter';
import {createModal, type ModalHandle} from '../ui/modal';
import {
  applyPopoverChrome,
  fitPopoverHeight,
  placePopoverBeside,
  createClickOutsideHandler,
  DASHBOARD_THEME_SELECT_HTML,
  countRefreshSettingHtml,
  numberSettingHtml,
  settingsGroupHtml,
} from '../ui/popover-utils';
import {createLogger} from '../core/logger';
import {accountHistoryBasis, accountTimeZone} from '../core/account-time-zone';
import {
  accountDayOf,
  accountMonthStartOf,
  firstPostsDateTerm,
} from '../core/monthly-report';
import {escapeHtml, getBestThumbnailUrl, tagLabel} from '../utils';
import {THUMB_FALLBACK_CLASS, installThumbFallback} from '../ui/thumb-fallback';
import type {Database} from '../core/database';
import {
  getNsfwEnabled,
  setNsfwEnabled,
  getCountCacheTtlMs,
  getCountCacheTtlMin,
  setCountCacheTtlMin,
} from '../core/settings';
import type {SettingsManager} from '../core/settings';
import {
  TagAnalyticsDataService,
  cachedRankingResult,
  countArtistsLocally,
  hasUnknownCount,
  keepCachedOnFailure,
  knownCounts,
} from './tag-analytics-data';
import type {
  InitialStats,
  LocalStats,
  MonthlyHistory,
  PopularPostMode,
  PopularPostRating,
  RankingResult,
} from './tag-analytics-data';
import {mountTopArtists, type ArtistCounts} from './tag-widgets/top-artists';
import {
  mountPopularPosts,
  type PopularPostsState,
} from './tag-widgets/popular-posts';
import {
  TagAnalyticsChartRenderer,
  UNKNOWN_COUNT_TITLE,
  rankingFailed,
} from './tag-analytics-charts';
import {dashboardFooterHtml} from '../ui/dashboard-footer';
import {showToast} from '../ui/toast';
import {markUpdateOn, updateNoticeGroup} from '../ui/update-notice';
import {actAsButton} from '../ui/keyboard-button';
import type {
  TagAnalyticsMeta,
  TagCountMap,
  DanbooruPost,
  UserRanking,
  HistoryEntry,
  MilestoneEntry,
} from '../types';

/** Colours of the status label beside the button, on Danbooru's page. */
const STATUS_OK = 'var(--di-status-ok, #006e19)';
const STATUS_BUSY = 'var(--di-status-busy, #005ac3)';
const STATUS_ERROR = 'var(--di-status-error, #c00004)';
const STATUS_IDLE = 'var(--di-text-muted, #888)';

const log = createLogger('TagAnalytics');

/**
 * Posts the search for a renamed tag's older first posts must hold: twice
 * the 100 a large tag's first page asks for, since the history counts every
 * status and the post search can hide a few (banned posts).
 */
const OLDER_POSTS_RANGE = 200;

/**
 * Footer line of the tag dashboard: its dates and months are those of the
 * viewer's Danbooru account time zone, as Danbooru's own.
 */
function tagHistoryZoneNote(): string {
  return (
    'Dates and months are in the time zone of your Danbooru account ' +
    `(${accountTimeZone()}), as Danbooru counts them.`
  );
}

/**
 * The posts of the last day as the summary card writes them. A count that
 * did not come is unknown, not "+0": on a busy tag that would say that
 * nothing was posted today.
 */
export function newPostsText(count: number | null | undefined): string {
  if (count === null || count === undefined) {
    return `<span class="di-summary-stat-trend-meta" title="${UNKNOWN_COUNT_TITLE}">${'—'}</span>`;
  }
  return `+${count.toLocaleString('en-US')}`;
}

/** What the history and milestones show for a logged-out viewer. */
const HISTORY_LOCKED_MESSAGE =
  "🔒 Danbooru's reports need a login. Log in to see the monthly history.";
const MILESTONES_LOCKED_MESSAGE =
  '🔒 Milestones are found through the monthly history. Log in to see them.';

/** Result from _checkCache(). null = served from cache (caller should return). */
interface CacheCheckResult {
  runDelta: boolean;
  baseData: TagAnalyticsMeta | null;
}

/** Quick stats fetched in the first phase of the large-tag path. */
interface QuickStatsResult {
  statusCounts: TagCountMap;
  latestPost: DanbooruPost | null;
  newPostCount: number | null;
  trendingPost: DanbooruPost | null;
  trendingPostNSFW: DanbooruPost | null;
  copyrightCounts: Record<string, number> | null;
  characterCounts: Record<string, number> | null;
  commentaryCounts: TagCountMap;
  translationCounts: TagCountMap;
}

/** Promise bundle built by _buildHeavyStatPromises(). */
interface HeavyStatPromises {
  historyPromise: Promise<MonthlyHistory>;
  milestonesPromise: Promise<MilestoneEntry[]>;
  first100StatsPromise: Promise<LocalStats | undefined>;
}

/** Mutable container for the older-posts first-100 stats override. */
interface First100Override {
  value: LocalStats | null;
}

export class TagAnalyticsApp {
  db: Database;
  settings: SettingsManager;
  tagName: string;
  rateLimiter: RateLimitedFetch;
  dataService: TagAnalyticsDataService;
  isFetching: boolean;
  chartRenderer: TagAnalyticsChartRenderer;
  modal: ModalHandle | null = null;

  /** The Top Artists / Popular Posts row's widgets, ended by each redraw. */
  private _tagWidgets: Array<{destroy: () => void}> = [];
  private _popularWidget: {onNsfwChange: (enabled: boolean) => void} | null =
    null;
  /** Popular Posts' menu and rating, kept across redraws. */
  private readonly _popularState: PopularPostsState = {
    mode: 'month',
    rating: 'g',
  };
  /** Popular Posts' answers for this open, by `mode:rating`. */
  private readonly _popularPosts = new Map<
    string,
    Promise<DanbooruPost | null>
  >();
  /** Top Artists' loads, once per analysis (`meta`), whatever the redraws. */
  private _artists: {
    meta: TagAnalyticsMeta;
    load: Promise<ArtistCounts | null>;
    refine?: Promise<ArtistCounts | null>;
  } | null = null;

  /**
   * Initializes the TagAnalyticsApp.
   * @param {!Database} db The Dexie database instance.
   * @param {!SettingsManager} settings The settings manager instance.
   * @param {string} tagName The name of the tag to analyze.
   */
  constructor(
    db: Database,
    settings: SettingsManager,
    tagName: string,
    rateLimiter: RateLimitedFetch,
  ) {
    this.db = db;
    this.settings = settings;
    this.tagName = tagName;
    this.rateLimiter = rateLimiter;
    this.dataService = new TagAnalyticsDataService(
      db,
      this.rateLimiter,
      tagName,
    );
    this.chartRenderer = new TagAnalyticsChartRenderer();
    this.isFetching = false;
  }

  /**
   * Main execution method for Tag Analytics.
   * Orchestrates the entire process of data fetching, caching, and UI rendering.
   *
   * Flow:
   * 1. Checks and cleans up old cache (retention policy).
   * 2. Loads data from IndexedDB cache.
   * 3. Determines if a Partial Sync is needed based on:
   *    - Time elapsed since last update (> 24h).
   *    - Significant increase in post count.
   * 4. If Sync is needed or Cache is missing:
   *    - Fetches initial stats (first 100 posts, metadata).
   *    - handling for small tags (<= 100 posts) vs large tags.
   *    - Parallel fetching of volatile data (status, trending, etc.).
   *    - History backfilling for large tags.
   * 5. Updates the UI and saves the fresh data to cache.
   *
   * @return {Promise<void>} Resolves when the analytics process is complete.
   */
  async run(): Promise<void> {
    if (!this.tagName) return;

    // Early validation: check if this is a real tag with a valid category.
    // Wiki pages like "help:home" are not Danbooru tags and should be silently ignored.
    try {
      const tagData = await this.dataService.fetchTagData(this.tagName);
      const validCategories = [1, 3, 4]; // 1=Artist, 3=Copyright, 4=Character
      if (!tagData || !validCategories.includes(tagData.category)) {
        return;
      }
    } catch {
      return; // On network error, silently skip
    }

    // Only inject the button in idle state: no data fetching until user clicks
    this.injectAnalyticsButton(null);

    // Show sync status from cache (IndexedDB read only, no API calls)
    // Read raw DB entry directly to distinguish "no cache" vs "stale cache",
    // since loadFromCache() returns null for both cases when expired.
    try {
      const rawCache =
        this.db && this.db.tag_analytics
          ? await this.db.tag_analytics.get(this.tagName)
          : null;
      const statusLabel = document.getElementById('tag-analytics-status');
      if (!statusLabel) return;

      if (rawCache) {
        const age = Date.now() - rawCache.updatedAt;
        const isStale = age >= CONFIG.CACHE_EXPIRY_MS;
        const date = accountDayOf(rawCache.updatedAt) ?? 'N/A';

        if (isStale) {
          statusLabel.textContent = `Updated: ${date} · update due`;
          statusLabel.style.color = STATUS_BUSY;
        } else {
          statusLabel.textContent = `Updated: ${date}`;
          statusLabel.style.color = STATUS_OK;
        }
      } else {
        statusLabel.textContent = 'Not analyzed yet';
        statusLabel.style.color = STATUS_IDLE;
      }
      statusLabel.style.display = 'inline';
    } catch {
      // The cache could not be read. Only the label beside the button stays
      // empty; the button itself analyses the tag as if nothing were kept.
    }
  }

  /**
   * Updates the status label to show the last updated date in green.
   * Called after a successful fetch to restore the label hidden by injectAnalyticsButton.
   * @param {number} updatedAt - Timestamp of the update.
   */
  _showUpdatedStatus(updatedAt: number): void {
    const statusLabel = document.getElementById('tag-analytics-status');
    if (!statusLabel) return;
    const date = accountDayOf(updatedAt) ?? 'N/A';
    statusLabel.textContent = `Updated: ${date}`;
    statusLabel.style.color = STATUS_OK;
    statusLabel.style.display = 'inline';
  }

  /**
   * Says beside the button that the analysis did not finish, and hands the
   * button back: while fetching it only answers that the report is on its
   * way.
   */
  private _showFailedStatus(): void {
    this.injectAnalyticsButton(
      null,
      undefined,
      'Could not load the dashboard. Click the button to try again.',
    );
    const statusLabel = document.getElementById('tag-analytics-status');
    if (statusLabel) statusLabel.style.color = STATUS_ERROR;
  }

  /**
   * Performs the full data fetch and renders the modal when complete.
   * Triggered by the user clicking the analytics button.
   *
   * Orchestrator: delegates to:
   *   _checkCache()  → cache-first path (volatile update + early render)
   *   _fetchSmallTag() → small tag (≤1200 posts) local computation
   *   _fetchLargeTag() → large tag multi-phase parallel fetch
   */
  async _fetchAndRender(): Promise<void> {
    const tagName = this.tagName;
    if (!tagName || this.isFetching) return;

    this.isFetching = true;
    this._refreshing = null;
    let failed = false;

    try {
      this.injectAnalyticsButton(null, 0, 'Loading…');
      void this.dataService.cleanupOldCache();

      // 1. Cache check: may serve from cache and return null
      const cacheResult = await this._checkCache();
      if (!cacheResult) return;
      const {runDelta, baseData} = cacheResult;

      // 2. Fetch initial stats + validate category
      const t0 = performance.now();
      const initialStats = await this.dataService.fetchInitialStats(
        tagName,
        baseData,
      );
      if (!initialStats) {
        log.warn(`Could not fetch initial stats for tag: "${tagName}"`);
        failed = true;
        return;
      }

      const {totalCount, startDate, initialPosts} = initialStats;
      const meta = initialStats.meta as unknown as TagAnalyticsMeta;
      meta.updatedAt = Date.now();

      // Validate category (1=Artist, 3=Copyright, 4=Character)
      if (![1, 3, 4].includes(meta.category)) {
        const btn = document.getElementById('tag-analytics-btn');
        if (btn) btn.remove();
        const status = document.getElementById('tag-analytics-status');
        if (status) status.remove();
        return;
      }

      // Zero-post tag: render empty-state modal instead of running the
      // full pipeline (which would compute over an empty post array and
      // produce a broken dashboard).
      if (totalCount === 0) {
        this.injectAnalyticsButton(null);
        this._renderEmptyState(tagName, meta);
        return;
      }

      this.injectAnalyticsButton(meta);

      // 3. Route to small-tag or large-tag path
      const isSmallTag =
        initialPosts &&
        totalCount <= CONFIG.MAX_OPTIMIZED_POSTS &&
        initialPosts.length >= totalCount;

      if (isSmallTag) {
        await this._fetchSmallTag(meta, initialStats, initialPosts, t0);
      } else {
        await this._fetchLargeTag(
          meta,
          initialStats,
          runDelta,
          baseData,
          startDate,
          initialPosts,
        );
      }
    } catch (e) {
      log.error(`Analysis of "${tagName}" failed`, {error: e});
      failed = true;
    } finally {
      this.isFetching = false;
      if (failed) this._showFailedStatus();
    }
  }

  /**
   * Cache-first path: load cache, update volatile data if fresh, render.
   * @returns null if served from cache (caller should return), otherwise delta info.
   */
  private async _checkCache(): Promise<CacheCheckResult | null> {
    const tagName = this.tagName;
    const cachedData = await this.dataService.loadFromCache();

    if (!cachedData) {
      return {runDelta: false, baseData: null};
    }

    let postCountDiff = 0;
    try {
      const currentTagData = await this.dataService.fetchTagData(tagName);
      if (currentTagData) {
        postCountDiff = Math.max(
          0,
          currentTagData.post_count - (cachedData.post_count || 0),
        );
      }
    } catch (e) {
      log.warn('Failed to check post count diff', {error: e});
    }

    const threshold = this.dataService.reanalysisThreshold(
      cachedData.post_count || 0,
    );
    // An expired report never gets here: loadFromCache gives none.
    if (postCountDiff >= threshold) {
      log.debug('Partial sync: enough new posts', {postCountDiff, threshold});
      return {runDelta: true, baseData: cachedData};
    }

    // Shown as saved, at once: what goes stale within a day (the latest and
    // trending posts, the day's uploads, the status and rating counts) is
    // asked for behind it. Asking first would hold the page 1.4 to 19.5 s.
    this._refreshing = cachedData;
    this.injectAnalyticsButton(cachedData);
    this._showUpdatedStatus(cachedData.updatedAt);
    this.toggleModal(true);
    this.renderDashboard(cachedData);
    void this._refreshReport(cachedData);
    return null; // Served from cache
  }

  /** The saved report on screen whose fresh parts are on their way. */
  private _refreshing: TagAnalyticsMeta | null = null;

  /**
   * Asks for the parts of a saved report that go stale and draws each into
   * the open dashboard where it stands, so the tabs chosen and the scroll
   * stay. A part that cannot be had keeps its saved value.
   */
  private async _refreshReport(report: TagAnalyticsMeta): Promise<void> {
    const tagName = this.tagName;
    const current = () => this._refreshing === report;
    try {
      const card = Promise.all([
        this.dataService.fetchNewPostCount(tagName),
        this.dataService.fetchLatestPost(tagName),
        this.dataService.fetchTrendingPost(tagName, false),
        this.dataService.fetchTrendingPost(tagName, true),
      ]).then(([newPosts, latest, trending, trendingNsfw]) => {
        report.newPostCount = newPosts;
        report.latestPost = latest ?? report.latestPost;
        report.trendingPost = trending ?? undefined;
        report.trendingPostNSFW = trendingNsfw ?? undefined;
        if (current()) this._redrawSummaryCard(report);
      });
      const counts = this._refreshCountOverlays(report).then(() => {
        if (!current()) return;
        this._rerenderPieIfActive(report, 'status');
        this._rerenderPieIfActive(report, 'rating');
      });
      await Promise.all([card, counts]);
      if (current()) {
        await this.dataService.saveToCache(report, {refreshed: true});
      }
    } catch (e) {
      log.warn('Failed to refresh the saved report', {error: e});
    } finally {
      if (current()) {
        this._refreshing = null;
        this._showRefreshing(report);
      }
    }
  }

  /** Says beside the header's dates that the report is being refreshed. */
  private _showRefreshing(report: TagAnalyticsMeta): void {
    const note = document.getElementById('di-tag-refreshing');
    if (note) note.textContent = this._refreshing === report ? 'Updating…' : '';
  }

  /** Draws the summary card again, if it changed. */
  private _redrawSummaryCard(report: TagAnalyticsMeta): void {
    const card = document.querySelector(
      '#tag-analytics-content .di-summary-card',
    );
    if (!card) return;
    const fresh = document.createElement('template');
    fresh.innerHTML = this.buildSummaryCard(report).trim();
    const next = fresh.content.firstElementChild;
    if (!next || next.innerHTML === card.innerHTML) return;
    card.replaceWith(next);
    this.updateNsfwVisibility();
  }

  /**
   * Refreshes the deferred count overlays (statusCounts + ratingCounts) of a
   * cached report when the per-user count-cache TTL has elapsed since their
   * last refresh. Falls back to `updatedAt` for records saved without a
   * countsUpdatedAt stamp.
   *
   * A fresh pie that lost a count does not replace a whole cached one, and
   * the refresh is only stamped when both came back whole.
   */
  private async _refreshCountOverlays(
    cachedData: TagAnalyticsMeta,
  ): Promise<void> {
    const countsTtlMs = getCountCacheTtlMs();
    const countsAnchor =
      cachedData.countsUpdatedAt ?? cachedData.updatedAt ?? 0;
    const countsAge = Date.now() - countsAnchor;
    if (countsAge <= countsTtlMs) return;
    log.debug(
      `Refreshing deferred counts: age ${(countsAge / 60000).toFixed(1)}m > ttl ${(countsTtlMs / 60000).toFixed(1)}m`,
    );
    const startDate =
      cachedData.historyData && cachedData.historyData.length > 0
        ? cachedData.historyData[0].date.slice(0, 10)
        : null;
    const [freshStatus, freshRating] = await Promise.all([
      this.dataService.fetchStatusCounts(this.tagName),
      this.dataService.fetchRatingCounts(this.tagName, startDate),
    ]);
    cachedData.statusCounts = knownCounts(freshStatus, cachedData.statusCounts);
    cachedData.ratingCounts = knownCounts(freshRating, cachedData.ratingCounts);
    this._markCountsRefreshedIfWhole(freshStatus, freshRating);
  }

  /**
   * Stamps the status and rating overlays as refreshed (`countsUpdatedAt`)
   * only when neither lost a count, so what stands in for a lost one (the
   * kept earlier pie, or `null`) is not taken as freshly counted: the
   * earlier stamp stays and a later open asks again.
   */
  private _markCountsRefreshedIfWhole(
    status: TagCountMap,
    rating: TagCountMap,
  ): void {
    if (hasUnknownCount(status) || hasUnknownCount(rating)) {
      log.debug('Status or rating counts incomplete, not stamped');
      return;
    }
    this.dataService.markCountsRefreshed();
  }

  /**
   * Renders an empty-state modal for tags that have 0 posts.
   * Mirrors the UserAnalyticsApp empty-state pattern so the click does not
   * appear silently broken.
   */
  private _renderEmptyState(tagName: string, meta: TagAnalyticsMeta): void {
    if (!document.getElementById('tag-analytics-modal')) {
      this.createModal();
    }
    const content = document.getElementById('tag-analytics-content');
    if (!content) return;

    const categoryMap: Record<number, string> = {
      1: 'Artist',
      3: 'Copyright',
      4: 'Character',
    };
    const categoryLabel = categoryMap[meta.category] || 'Tag';

    content.innerHTML = `
      <div style="margin-bottom:25px;">
        <h2 class="di-tag-title" data-category="${meta.category}">${escapeHtml(tagName.replace(/_/g, ' '))}</h2>
        <p style="color:var(--di-text-secondary, #666); margin:0;">${categoryLabel} analytics</p>
      </div>
      <div style="text-align:center; padding:60px 20px; color:var(--di-text-secondary, #666);">
        <h3 style="margin-top:0;">No posts yet</h3>
        <p>There is nothing to show until a post has this tag.</p>
      </div>
      ${dashboardFooterHtml()}
    `;

    this.toggleModal(true);
  }

  /**
   * Small tag path (≤1200 posts): compute history, rankings, and distribution locally.
   */
  private async _fetchSmallTag(
    meta: TagAnalyticsMeta,
    initialStats: InitialStats,
    initialPosts: DanbooruPost[],
    t0: number,
  ): Promise<void> {
    const tagName = this.tagName;
    const {firstPost, hundredthPost, timeToHundred, totalCount} = initialStats;
    // What the posts at hand tell is not asked again.
    const local = initialStats.smallTagCounts;

    this.injectAnalyticsButton(null, 0, 'Calculating history… (0%)');

    // Calculate History Locally
    const historyData =
      this.dataService.calculateHistoryFromPosts(initialPosts);

    // Extract Milestones Locally
    const targets = this.dataService.getMilestoneTargets(totalCount);
    const milestones: MilestoneEntry[] = [];
    targets.forEach(target => {
      const index = target - 1;
      if (initialPosts[index]) {
        milestones.push({
          milestone: target,
          post: initialPosts[index],
        } as MilestoneEntry);
      }
    });

    // Calculate Ratings & Rankings Locally
    this.injectAnalyticsButton(null, 15, 'Calculating rankings… (15%)');
    const localStatsAllTime =
      this.dataService.calculateLocalStats(initialPosts);

    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    const yearPosts = initialPosts.filter(
      (p: DanbooruPost) => p.created_at && new Date(p.created_at) >= oneYearAgo,
    );
    const localStatsYear = this.dataService.calculateLocalStats(yearPosts);
    const localStatsFirst100 = this.dataService.calculateLocalStats(
      initialPosts.slice(0, 100),
    );

    // Parallel Data Fetching (Volatile & Status)
    this.injectAnalyticsButton(null, 25, 'Fetching stats… (25%)');
    let smallTagFetched = 0;
    const smallTagTotalFetches = 7;
    const trackSmall = <T>(label: string, promise: Promise<T>): Promise<T> =>
      promise.then((res: T) => {
        smallTagFetched++;
        const pct =
          25 + Math.round((smallTagFetched / smallTagTotalFetches) * 55);
        this.injectAnalyticsButton(null, pct, `${label}… (${pct}%)`);
        return res;
      });

    const [
      statusCounts,
      latestPost,
      trendingPost,
      trendingPostNSFW,
      newPostCount,
      commentaryCounts,
      translationCounts,
    ] = await Promise.all([
      trackSmall(
        'Fetching status',
        local
          ? this.dataService.fetchSmallTagStatus(tagName, local)
          : this.dataService.fetchStatusCounts(tagName),
      ),
      trackSmall(
        'Fetching latest post',
        this.dataService.fetchLatestPost(tagName),
      ),
      trackSmall(
        'Finding trending post',
        this.dataService.fetchTrendingPost(tagName, false),
      ),
      trackSmall(
        'Finding trending NSFW',
        this.dataService.fetchTrendingPost(tagName, true),
      ),
      trackSmall(
        'Counting new posts',
        local
          ? Promise.resolve(local.newPosts)
          : this.dataService.fetchNewPostCount(tagName),
      ),
      trackSmall(
        'Analyzing commentary',
        this.dataService.fetchCommentaryCounts(tagName),
      ),
      trackSmall(
        'Analyzing translation',
        local
          ? Promise.resolve<TagCountMap>(local.translation)
          : this.dataService.fetchTranslationCounts(tagName),
      ),
      this.dataService.backfillUploaderNames(initialPosts),
    ]);

    // Attach Data
    meta.historyData = historyData;
    // calculateHistoryFromPosts buckets by the account's months.
    meta.historyBasis = accountHistoryBasis();
    delete meta.historyLocked;
    meta.firstPost = firstPost ?? undefined;
    meta.hundredthPost = hundredthPost ?? undefined;
    meta.timeToHundred = timeToHundred ?? undefined;
    meta.statusCounts = statusCounts;
    meta.commentaryCounts = commentaryCounts;
    meta.translationCounts = translationCounts;
    meta.ratingCounts = localStatsAllTime.ratingCounts;
    // The small-tag path produces statusCounts + ratingCounts in this
    // turn, so stamp the overlay as fresh, unless a status count was lost.
    this._markCountsRefreshedIfWhole(meta.statusCounts, meta.ratingCounts);
    meta.precalculatedMilestones = milestones;
    meta.latestPost = latestPost ?? undefined;
    meta.newPostCount = newPostCount;
    meta.trendingPost = trendingPost ?? undefined;
    meta.trendingPostNSFW = trendingPostNSFW ?? undefined;

    // Map User IDs to Names in Local Rankings
    const mapNames = (ranking: UserRanking[]) =>
      ranking.map((r: UserRanking) => {
        const u = this.dataService.userNames[r.id];
        return {
          ...r,
          name: (u ? u.name : null) || `user_${r.id}`,
          level: u ? u.level : null,
        };
      });

    meta.rankings = {
      uploader: {
        allTime: mapNames(localStatsAllTime.uploaderRanking),
        year: mapNames(localStatsYear.uploaderRanking),
        first100: mapNames(localStatsFirst100.uploaderRanking),
      },
      approver: {
        allTime: mapNames(localStatsAllTime.approverRanking),
        year: mapNames(localStatsYear.approverRanking),
        first100: mapNames(localStatsFirst100.approverRanking),
      },
    };

    // Calculate Related Tag Distribution Locally
    this.injectAnalyticsButton(null, 85, 'Analyzing tag distribution… (85%)');
    await this._calculateLocalTagDistribution(initialPosts, meta);
    if (meta.category !== 1) {
      // Every post is here: Top Artists is counted, not estimated.
      meta.artistCounts = countArtistsLocally(initialPosts);
      meta.relatedCountsExact = {...meta.relatedCountsExact, artist: true};
    }

    this.injectAnalyticsButton(meta, 100, '');
    this._showUpdatedStatus(meta.updatedAt);
    await this.dataService.saveToCache(meta);

    log.debug(
      `[Small Tag Optimization] Finished analysis for tag: ${tagName} (Category: ${meta.category}, Count: ${totalCount}) in ${(performance.now() - t0).toFixed(2)}ms`,
    );

    this.toggleModal(true);
    this.renderDashboard(meta);
  }

  /**
   * Calculates copyright/character tag distribution locally from post data.
   * Used by the small-tag path where all posts are already in memory.
   */
  private async _calculateLocalTagDistribution(
    posts: DanbooruPost[],
    meta: TagAnalyticsMeta,
  ): Promise<void> {
    if (meta.category !== 1 && meta.category !== 3) return;

    const copyrightMap: Record<string, number> = {};
    const characterMap: Record<string, number> = {};

    posts.forEach((p: DanbooruPost) => {
      if (p.tag_string_copyright) {
        p.tag_string_copyright.split(' ').forEach((tag: string) => {
          if (tag) copyrightMap[tag] = (copyrightMap[tag] || 0) + 1;
        });
      }
      if (p.tag_string_character) {
        p.tag_string_character.split(' ').forEach((tag: string) => {
          if (tag) characterMap[tag] = (characterMap[tag] || 0) + 1;
        });
      }
    });

    if (meta.category === 1) {
      const copyrightCandidates = Object.entries(copyrightMap)
        .sort((a, b) => (b[1] as number) - (a[1] as number))
        .slice(0, 20);

      // Batched tag_implications lookup via dataService: shares the
      // session + 180d persistent cache with fetchRelatedTagDistribution.
      const flags = await this.dataService.getTopLevelFlags(
        copyrightCandidates.map(([tag]) => tag),
      );
      const filteredCopyright = copyrightCandidates.filter(
        ([tag]) => flags.get(tag) === true,
      );

      const copyrightMap2: Record<string, number> = {};
      filteredCopyright.slice(0, 10).forEach(([name, count]) => {
        copyrightMap2[name] = count;
      });
      meta.copyrightCounts = copyrightMap2;
    }

    const characterMap2: Record<string, number> = {};
    Object.entries(characterMap)
      .sort((a, b) => (b[1] as number) - (a[1] as number))
      .slice(0, 10)
      .forEach(([name, count]) => {
        characterMap2[name] = count;
      });
    meta.characterCounts = characterMap2;
    // Counted from every post of the tag: nothing to refine on the tabs.
    meta.relatedCountsExact = {copyright: true, character: true};
  }

  /**
   * Re-renders the pie chart if its currently-active tab matches `type`.
   * Used when the exact related-tag counts, or a saved report's fresh
   * status and rating counts, arrive. No-ops when the user has
   * navigated to a different tab: the updated `meta` will be consumed on
   * their next tab switch.
   */
  private _rerenderPieIfActive(
    meta: TagAnalyticsMeta,
    type: 'status' | 'rating' | 'copyright' | 'character',
  ): void {
    const activeTab = document.querySelector('.di-pie-tab.active');
    if (activeTab?.getAttribute('data-type') === type) {
      this.chartRenderer.renderPieChart(type, meta);
    }
  }

  /**
   * Large tag path: multi-phase parallel fetch (quick stats → heavy stats → deferred counts).
   */
  // Over the limit since before the rule: 239 LOC / complexity 34.
  // Multi-phase fetch with intermediate render checkpoints and 5+ failure
  // branches. Decomposition candidate.
  // eslint-disable-next-line max-lines-per-function, complexity
  private async _fetchLargeTag(
    meta: TagAnalyticsMeta,
    initialStats: InitialStats,
    runDelta: boolean,
    baseData: TagAnalyticsMeta | null,
    startDate: Date | undefined,
    initialPosts: DanbooruPost[] | null | undefined,
  ): Promise<void> {
    const tagName = this.tagName;
    const {totalCount} = initialStats;
    let {firstPost, hundredthPost} = initialStats;

    // Date range helpers
    const now = new Date();
    const oneYearAgoDate = new Date(now);
    oneYearAgoDate.setFullYear(oneYearAgoDate.getFullYear() - 1);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateStr1Y = oneYearAgoDate.toISOString().split('T')[0];
    const dateStrTomorrow = tomorrow.toISOString().split('T')[0];

    // Timing + logging helper
    const measure = <T>(label: string, promise: Promise<T>): Promise<T> => {
      const start = performance.now();
      return promise.then((res: T) => {
        log.debug(
          `[Task] Finished: ${label} (${(performance.now() - start).toFixed(2)}ms)`,
        );
        return res;
      });
    };

    // Progress: every task of both phases counts itself in when it is
    // tracked, before any has finished. The last 5% are the ratings'.
    let completedCount = 0;
    let trackedCount = 0;
    this.injectAnalyticsButton(null, 0, 'Loading…');

    const trackProgress = <T>(task: {
      id: string;
      label: string;
      promise: Promise<T>;
    }): Promise<T> => {
      trackedCount++;
      return task.promise.then((res: T) => {
        completedCount++;
        const pct = Math.round((completedCount / trackedCount) * 95);
        this.injectAnalyticsButton(null, pct, `${task.label} ${pct}%`);
        return res;
      });
    };

    // --- Kick off the quick and heavy stats in parallel ---
    // Both depend only on `initialStats` / `meta` (already in scope), so the
    // heavy promises start fetching the moment they are created, without
    // waiting on the quick ones. The ratings wait on the heavy stats'
    // historyData for their `minDate` anchor, so they stay sequential.
    const tTotal = performance.now();
    log.debug(
      `Starting analysis for tag: ${tagName} (Category: ${meta.category}, Count: ${totalCount})`,
    );

    // Quick stats start
    const tGroup1Start = performance.now();
    const quickStatsPromise = this._runQuickStatsPhase(
      tagName,
      meta,
      totalCount,
      measure,
      trackProgress,
    );

    // Heavy stats start (concurrent with the quick ones)
    log.debug('[Phase 2] Starting Rankings & History in parallel...');

    // The history first: the milestones and the first-100 rankings wait for
    // it, and the reports go one per 3 s once their burst is spent.
    const first100Override: First100Override = {value: null};
    const heavyPromises = this._buildHeavyStatPromises(
      initialStats,
      runDelta,
      baseData,
      startDate,
      initialPosts,
      first100Override,
      measure,
    );
    const ratingPromise = measure(
      'Rating Counts',
      this.dataService.fetchRatingCounts(tagName),
    );

    // Ranking SWR: on revisit with cached rankings (delta sync path), the
    // 4× fetchReportRanking calls (the reports lane's 1 per 3 s once its
    // burst is spent) are moved off the critical path. `rankingPromise`
    // resolves immediately with the cached report; the real network fetch
    // runs via `rankingRevalidatePromise` and its result is applied after
    // the dashboard is painted.
    const canSwrRankings = Boolean(
      runDelta &&
      baseData?.rankings?.uploader?.allTime &&
      baseData?.rankings?.approver?.allTime,
    );
    const cachedRankings = cachedRankingResult(baseData);
    let rankingPromise: Promise<RankingResult>;
    let rankingRevalidatePromise: Promise<RankingResult> | null = null;
    if (canSwrRankings && cachedRankings) {
      rankingPromise = Promise.resolve(cachedRankings);
      rankingRevalidatePromise = this.dataService.fetchRankingsAndResolve(
        tagName,
        dateStr1Y,
        dateStrTomorrow,
        measure,
      );
    } else {
      // A report that fails here keeps whatever ranking the cache had.
      rankingPromise = this.dataService
        .fetchRankingsAndResolve(tagName, dateStr1Y, dateStrTomorrow, measure)
        .then(fresh => keepCachedOnFailure(fresh, cachedRankings));
    }

    const heavyTasks = [
      {
        id: 'rankings_full',
        label: 'Fetching & resolving rankings…',
        promise: rankingPromise,
      },
      {
        id: 'history',
        label: 'Analyzing monthly trends…',
        promise: heavyPromises.historyPromise,
      },
      {
        id: 'milestones',
        label: 'Checking milestones…',
        promise: heavyPromises.milestonesPromise,
      },
      {
        id: 'resolve_names',
        label: 'Resolving usernames…',
        // first100StatsPromise is self-contained: it returns the older-posts
        // override, the cached rankings or a fresh resolution of the
        // initial first-100 (already name-resolved). No double-work.
        promise: heavyPromises.first100StatsPromise,
      },
    ];
    const heavyResultsPromise = Promise.all(
      (
        heavyTasks as Array<{
          id: string;
          label: string;
          promise: Promise<unknown>;
        }>
      ).map(trackProgress),
    );

    // --- Quick stats complete ---
    // Assemble their fields onto meta, but do NOT render yet. We wait for the
    // heavy stats and the ratings as well, so the dashboard appears once,
    // fully populated (the parallel fetch + ranking SWR shorten the wait).
    const quickStats = await quickStatsPromise;
    log.debug(
      `[Phase 1] Finished Quick Stats in ${(performance.now() - tGroup1Start).toFixed(2)}ms`,
    );

    meta.statusCounts = quickStats.statusCounts;
    meta.latestPost = quickStats.latestPost ?? undefined;
    meta.newPostCount = quickStats.newPostCount;
    meta.trendingPost = quickStats.trendingPost ?? undefined;
    meta.trendingPostNSFW = quickStats.trendingPostNSFW ?? undefined;
    meta.copyrightCounts = quickStats.copyrightCounts ?? undefined;
    meta.characterCounts = quickStats.characterCounts ?? undefined;
    meta.commentaryCounts = quickStats.commentaryCounts;
    meta.translationCounts = quickStats.translationCounts;

    // --- Heavy stats complete ---
    log.debug('[Phase 2] Awaiting Heavy Stats...');
    const heavyResults = await heavyResultsPromise;

    const [resolvedRankings, monthlyHistory, milestones, first100Stats] =
      heavyResults as [
        RankingResult,
        MonthlyHistory,
        MilestoneEntry[],
        (
          | {uploaderRanking: UserRanking[]; approverRanking: UserRanking[]}
          | undefined
        ),
      ];
    const historyData = monthlyHistory.history;

    // The older-posts check may have refined firstPost/hundredthPost on
    // initialStats. Always re-read to pick up the latest (it only mutates
    // when fresh posts are available, so re-reading is safe either way).
    firstPost = initialStats.firstPost;
    hundredthPost = initialStats.hundredthPost;
    if (first100Override.value) {
      log.debug('Applying First 100 Rankings from the older posts.');
    }

    const {uploaderAll, approverAll, uploaderYear, approverYear} =
      resolvedRankings;

    // Assembly (heavy stats fields)
    meta.historyData = historyData;
    meta.historyBasis = accountHistoryBasis();
    if (monthlyHistory.locked) meta.historyLocked = true;
    else delete meta.historyLocked;
    meta.precalculatedMilestones = milestones;
    meta.firstPost = firstPost ?? undefined;
    meta.hundredthPost = hundredthPost ?? undefined;
    meta.rankings = {
      uploader: {
        allTime: uploaderAll,
        year: uploaderYear,
        first100: first100Stats?.uploaderRanking ?? [],
      },
      approver: {
        allTime: approverAll,
        year: approverYear,
        first100: first100Stats?.approverRanking ?? [],
      },
    };
    // Shown as unavailable rather than "No Data", and saved so a cache hit
    // shows the same; the next analysis asks again.
    meta.rankingsFailed = resolvedRankings.failed;

    // --- The ratings, asked for with the rest ---
    this.injectAnalyticsButton(null, 95, 'Fetching rating counts… 95%');
    const ratingCounts = await ratingPromise;
    meta.ratingCounts = ratingCounts;
    // Both statusCounts (heavy stats) and ratingCounts (just above) are now
    // fresh: mark the overlay so saveToCache stamps countsUpdatedAt and the
    // TTL refresh on the next open compares against this moment. Not when
    // one lost a count.
    this._markCountsRefreshedIfWhole(meta.statusCounts, ratingCounts);

    // --- Single render: all phases complete, fully-populated dashboard ---
    // (ranking SWR below may swap cached-for-fresh ranking entries later,
    // but every other widget lands in its final state here.)
    this._showUpdatedStatus(meta.updatedAt);
    this.toggleModal(true);
    this.renderDashboard(meta);

    // --- Ranking SWR revalidation (if cached rankings were served) ---
    // Wait for the background fetch to settle so `saveToCache` persists
    // the fresh data, not the cached ones we rendered earlier. If the
    // fresh report differs from what is currently on `meta.rankings`,
    // swap it in place and re-render the rankings widget. If it matches,
    // skip the DOM churn.
    if (rankingRevalidatePromise) {
      try {
        // A failed report keeps the cached ranking rendered above.
        const fresh = keepCachedOnFailure(
          await rankingRevalidatePromise,
          cachedRankings,
        );
        const currentSignature = JSON.stringify({
          uA: meta.rankings?.uploader.allTime,
          aA: meta.rankings?.approver.allTime,
          uY: meta.rankings?.uploader.year,
          aY: meta.rankings?.approver.year,
          f: meta.rankingsFailed ?? [],
        });
        const freshSignature = JSON.stringify({
          uA: fresh.uploaderAll,
          aA: fresh.approverAll,
          uY: fresh.uploaderYear,
          aY: fresh.approverYear,
          f: fresh.failed ?? [],
        });
        if (currentSignature !== freshSignature && meta.rankings) {
          log.debug('Ranking SWR: applying fresh report');
          meta.rankingsFailed = fresh.failed;
          meta.rankings = {
            uploader: {
              allTime: fresh.uploaderAll,
              year: fresh.uploaderYear,
              first100: meta.rankings.uploader.first100,
            },
            approver: {
              allTime: fresh.approverAll,
              year: fresh.approverYear,
              first100: meta.rankings.approver.first100,
            },
          };
          this._updateRankingsWidget(meta);
        } else {
          log.debug('Ranking SWR: cached report still fresh, no update');
        }
      } catch (e) {
        log.warn('Ranking SWR revalidation failed, keeping cached', {
          error: e,
        });
      }
    }

    log.debug(
      `Total analysis time: ${(performance.now() - tTotal).toFixed(2)}ms`,
    );

    // --- Finalize ---
    this.injectAnalyticsButton(meta, 100, '');
    this._showUpdatedStatus(meta.updatedAt);
    if (monthlyHistory.partial) {
      // Some month's count was lost and shows as 0. Keep the previous
      // report instead of saving this one for a day; the next open
      // fetches again.
      showToast({
        type: 'warn',
        message:
          'Some months of the history could not be loaded and show as 0. ' +
          "This tag's data was not saved; it will be fetched again next time.",
      });
      return;
    }
    await this.dataService.saveToCache(meta);
  }

  /**
   * Fires off the quick stat fetches and awaits them all.
   */
  private async _runQuickStatsPhase(
    tagName: string,
    meta: TagAnalyticsMeta,
    totalCount: number,
    measure: <T>(label: string, promise: Promise<T>) => Promise<T>,
    trackProgress: <T>(task: {
      id: string;
      label: string;
      promise: Promise<T>;
    }) => Promise<T>,
  ): Promise<QuickStatsResult> {
    log.debug(
      '[Group 1] Queueing Quick Stats (Status, Rating, Latest, Trending, Related)...',
    );

    const statusPromise = measure(
      'Status Counts',
      this.dataService.fetchStatusCounts(tagName),
    );
    const latestPromise = measure(
      'Latest Post',
      this.dataService.fetchLatestPost(tagName),
    );
    const newPostPromise = measure(
      'New Post Count',
      this.dataService.fetchNewPostCount(tagName),
    );
    const trendingPromise = measure(
      'Trending Post (SFW)',
      this.dataService.fetchTrendingPost(tagName, false),
    );
    const trendingNsfwPromise = measure(
      'Trending Post (NSFW)',
      this.dataService.fetchTrendingPost(tagName, true),
    );

    // Related Tags (Category 1=Artist → Copyright+Character, 3=Copyright → Character)
    let copyrightPromise: Promise<Record<string, number> | null> =
      Promise.resolve(null);
    let characterPromise: Promise<Record<string, number> | null> =
      Promise.resolve(null);

    // Approximations only: the exact counts are fetched when the user
    // opens the Copy / Char tab (_refineRelatedCountsOnce).
    meta.relatedCountsExact = {};
    if (meta.category === 1) {
      copyrightPromise = measure(
        'Related Copyrights',
        this.dataService.fetchRelatedTagDistribution(tagName, 3, totalCount),
      );
      characterPromise = measure(
        'Related Characters',
        this.dataService.fetchRelatedTagDistribution(tagName, 4, totalCount),
      );
    } else if (meta.category === 3) {
      characterPromise = measure(
        'Related Characters',
        this.dataService.fetchRelatedTagDistribution(tagName, 4, totalCount),
      );
    }

    const quickTasks = [
      {id: 'status', label: 'Analyzing post status…', promise: statusPromise},
      {id: 'latest', label: 'Fetching latest info…', promise: latestPromise},
      {
        id: 'new_count',
        label: 'Counting new posts…',
        promise: newPostPromise,
      },
      {
        id: 'trending',
        label: 'Finding trending posts…',
        promise: trendingPromise,
      },
      {
        id: 'trending_nsfw',
        label: 'Finding trending NSFW…',
        promise: trendingNsfwPromise,
      },
      {
        id: 'related_copy',
        label: 'Analyzing related copyrights…',
        promise: copyrightPromise,
      },
      {
        id: 'related_char',
        label: 'Analyzing related characters…',
        promise: characterPromise,
      },
      {
        id: 'commentary',
        label: 'Analyzing commentary status…',
        promise: measure(
          'Commentary Status',
          this.dataService.fetchCommentaryCounts(tagName),
        ),
      },
      {
        id: 'translation',
        label: 'Analyzing translation status…',
        promise: measure(
          'Translation Status',
          this.dataService.fetchTranslationCounts(tagName),
        ),
      },
    ];

    log.debug('[Phase 1] Executing Quick Stats...');
    const quickResults = await Promise.all(
      (
        quickTasks as Array<{
          id: string;
          label: string;
          promise: Promise<unknown>;
        }>
      ).map(trackProgress),
    );

    const [
      statusCounts,
      latestPost,
      newPostCount,
      trendingPost,
      trendingPostNSFW,
      copyrightCounts,
      characterCounts,
      commentaryCounts,
      translationCounts,
    ] = quickResults as [
      TagCountMap,
      DanbooruPost | null,
      number,
      DanbooruPost | null,
      DanbooruPost | null,
      Record<string, number> | null,
      Record<string, number> | null,
      TagCountMap,
      TagCountMap,
    ];

    return {
      statusCounts,
      latestPost,
      newPostCount,
      trendingPost,
      trendingPostNSFW,
      copyrightCounts,
      characterCounts,
      commentaryCounts,
      translationCounts,
    };
  }

  /**
   * Builds the heavy stat promise chain (history, milestones, first-100 stats).
   *
   * The history always comes whole from `fetchMonthlyHistory` (one report
   * for most tags), on a revisit too, with no incremental update or merge
   * with the cached history. Milestones do reuse the cached ones on a
   * revisit.
   *
   * When the history starts before the first post `fetchInitialStats`
   * found, {@link _refreshFirstPostsIfOlder} updates
   * `initialStats.firstPost/hundredthPost/timeToHundred` and
   * `first100Override.value` as side effects.
   */
  private _buildHeavyStatPromises(
    initialStats: InitialStats,
    runDelta: boolean,
    baseData: TagAnalyticsMeta | null,
    startDate: Date | undefined,
    initialPosts: DanbooruPost[] | null | undefined,
    first100Override: First100Override,
    measure: <T>(label: string, promise: Promise<T>) => Promise<T>,
  ): HeavyStatPromises {
    const tagName = this.tagName;
    const {totalCount} = initialStats;

    const historyPromise = measure(
      'Monthly History',
      this.dataService.fetchMonthlyHistory(tagName, {startDate, totalCount}),
    ).then(async result => {
      log.debug('Monthly history', {
        layer: result.layer,
        partial: result.partial,
        months: result.history.length,
      });
      await this._refreshFirstPostsIfOlder(
        result.history,
        startDate,
        initialStats,
        first100Override,
      );
      return result;
    });

    const milestonesPromise: Promise<MilestoneEntry[]> =
      runDelta && baseData
        ? historyPromise.then(({history}) =>
            this.dataService
              .fetchMilestonesDelta(
                tagName,
                totalCount,
                baseData.precalculatedMilestones,
                history,
              )
              .then(delta =>
                this.dataService.mergeMilestones(
                  baseData.precalculatedMilestones,
                  delta,
                ),
              ),
          )
        : historyPromise.then(({history}) =>
            this.dataService.fetchMilestones(
              tagName,
              history,
              this.dataService.getMilestoneTargets(totalCount),
            ),
          );

    // First-100 rankings are resolved once, after the history, from the
    // right source: the older posts when the first posts were refreshed,
    // else the cached rankings on a revisit, else the first 100 found at
    // the start. Usernames are looked up only for what will be rendered.
    const cachedRankings = runDelta ? baseData?.rankings : undefined;
    const first100StatsPromise = historyPromise.then(async () => {
      if (first100Override.value) return first100Override.value;
      // An empty list is one whose first posts did not come: asked again.
      if (cachedRankings?.uploader?.first100?.length) {
        initialStats.first100Stats = {
          uploaderRanking: cachedRankings.uploader.first100,
          approverRanking: cachedRankings.approver.first100,
          ratingCounts: {},
        };
        return initialStats.first100Stats;
      }
      const initial = this.dataService.calculateLocalStats(initialPosts || []);
      try {
        return await this.dataService.resolveFirst100Names(initial);
      } catch (e) {
        log.warn('Failed to resolve names for initial first-100', {error: e});
        return initial;
      }
    });

    return {historyPromise, milestonesPromise, first100StatsPromise};
  }

  /**
   * `fetchInitialStats` looks for the first posts from the day the tag was
   * created, so posts that carried it before then (a renamed or aliased
   * tag) are missed. The history counts them, so when its first month is
   * earlier than the first post found, the first posts are fetched again
   * from that month: the first post, the 100th post and the first-100
   * rankings then describe the real start of the tag.
   * The history covers 2005 on, so older months show up in it.
   *
   * The search is the history's narrow range that holds the first
   * posts (`firstPostsDateTerm`), and a failure is retried once: the open
   * `date:>=<first month>` over all of touhou (1.1M posts) answered 500 in
   * a browser check (2026-11-14), leaving the later first posts in place.
   */
  private async _refreshFirstPostsIfOlder(
    history: HistoryEntry[],
    startDate: Date | undefined,
    initialStats: InitialStats,
    first100Override: First100Override,
  ): Promise<void> {
    const firstMonth = history[0]?.date.slice(0, 7);
    const start =
      startDate && !Number.isNaN(startDate.getTime()) ? startDate : new Date();
    const startMonth = accountMonthStartOf(start.getTime())?.slice(0, 7);
    if (!firstMonth || !startMonth || firstMonth >= startMonth) return;

    this.injectAnalyticsButton(
      null,
      undefined,
      'Looking at posts older than the tag…',
    );
    const dateTerm = firstPostsDateTerm(history, OLDER_POSTS_RANGE);
    let realInitialStats: InitialStats | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      realInitialStats = await this.dataService.fetchInitialStats(
        this.tagName,
        null,
        true,
        dateTerm,
      );
      if (realInitialStats?.initialPosts?.length) break;
    }
    if (!realInitialStats?.initialPosts?.length) {
      // The history shows older posts, but fetching them came back empty
      // twice (typically a 5xx). Without this warning the dashboard shows
      // the first-100 rankings of the later posts as if they were the first.
      log.warn(
        'History starts before the first post found, but fetching the ' +
          'older posts returned none twice; first-100 rankings reflect ' +
          'the later posts until the next analysis.',
        {tagName: this.tagName, dateTerm},
      );
      return;
    }
    // Only overwrite when the fetch actually returned posts: its empty
    // fallback omits firstPost/hundredthPost and would wipe the good values.
    initialStats.firstPost = realInitialStats.firstPost;
    initialStats.hundredthPost = realInitialStats.hundredthPost;
    initialStats.timeToHundred = realInitialStats.timeToHundred;
    log.debug('Recalculating First 100 Rankings for older posts...');
    const newStats = this.dataService.calculateLocalStats(
      realInitialStats.initialPosts!,
    );
    first100Override.value = await this.dataService
      .resolveFirst100Names(newStats)
      .catch(e => {
        log.warn('Failed to resolve names for older posts', {error: e});
        return newStats;
      });
  }

  /**
   * Injects header controls (Settings, Reset) into the UI.
   * @param {!Element} container The container element.
   */
  injectHeaderControls(container: HTMLElement, category: number): void {
    if (document.getElementById('tag-analytics-controls-container')) return;

    const wrapper = document.createElement('span');
    wrapper.id = 'tag-analytics-controls-container';
    container.appendChild(wrapper);

    // 1. Settings Button (Gear)
    const settingsBtn = document.createElement('span');
    settingsBtn.id = 'tag-analytics-settings-btn';
    settingsBtn.className = 'di-tag-control di-status-btn';
    settingsBtn.textContent = '⚙️';
    settingsBtn.title = 'Tag dashboard settings';
    actAsButton(settingsBtn, 'Tag dashboard settings');

    settingsBtn.onclick = e => {
      e.stopPropagation();
      e.preventDefault();
      this.showSettingsPopover(settingsBtn);
    };

    wrapper.appendChild(settingsBtn);
    markUpdateOn(settingsBtn);

    // 2. Reset Button (Trash)
    const resetBtn = document.createElement('span');
    resetBtn.id = 'tag-analytics-reset-btn';
    resetBtn.className = 'di-tag-control di-status-btn';
    resetBtn.textContent = '🗑️';
    resetBtn.title = "Reset this tag's data";
    actAsButton(resetBtn, "Reset this tag's data");

    resetBtn.onclick = async e => {
      e.stopPropagation();
      e.preventDefault();
      const name = tagLabel(this.tagName, category === 4 ? 'character' : '');
      if (
        !confirm(
          `Reset "${name}"?\n\nThis deletes what is stored for this tag in this browser. It is fetched again when you open its dashboard.`,
        )
      ) {
        return;
      }
      try {
        this._refreshing = null;
        await this.dataService.resetTagCache();
        log.debug(`Deleted cache for ${this.tagName}`);
        // Rewire the analytics button back to the idle state. The previous
        // injection captured the pre-reset `tagData` in its onclick closure,
        // so without this the next click would re-render the stale dashboard
        // instead of triggering a fresh sync.
        this.injectAnalyticsButton(null, undefined, 'Not analyzed yet');
        const statusLabel = document.getElementById('tag-analytics-status');
        if (statusLabel) statusLabel.style.color = STATUS_BUSY;
        showToast({
          type: 'success',
          message: `"${name}" analytics cleared. Click the analytics button to analyze it again.`,
        });
        // Close the modal: the next sync is deferred until the user explicitly
        // reopens analytics (matches UserAnalyticsApp's reset UX).
        this.toggleModal(false);
      } catch (err) {
        log.error('Failed to delete cache:', {error: err});
        showToast({
          type: 'error',
          message:
            'Could not clear this tag’s saved data. Try again in a moment.',
        });
      }
    };

    wrapper.appendChild(resetBtn);
  }

  /**
   * Shows the settings popover for data retention.
   * @param {!Element} target The button element that triggered the popover.
   */
  showSettingsPopover(target: HTMLElement): void {
    // Remove existing
    const existing = document.getElementById('tag-analytics-settings-popover');
    if (existing) existing.remove();

    const currentDays = this.dataService.getRetentionDays();
    const currentThreshold = this.dataService.getSyncThreshold();
    const currentCountTtl = getCountCacheTtlMin();

    const popover = document.createElement('div');
    popover.id = 'tag-analytics-settings-popover';
    // Sync dashboard theme (popover is appended to body, outside dashboard containers)
    if (
      resolveEffectiveDashboardTheme(this.settings.getDarkMode()) === 'dark'
    ) {
      popover.setAttribute('data-di-theme', 'dark');
    }
    applyPopoverChrome(popover, {width: '260px', zIndex: '11001'});

    const dataSettings = settingsGroupHtml(
      'Data',
      numberSettingHtml({
        id: 'retention-days-input',
        label: 'Keep tag data for',
        value: currentDays,
        min: 1,
        unit: 'days',
        hint: 'Data of a tag older than this is deleted from this browser. Data over a day old is brought up to date when the tag is opened.',
      }) +
        numberSettingHtml({
          id: 'sync-threshold-input',
          label: 'Analyze again after',
          value: currentThreshold,
          min: 1,
          unit: 'new posts',
          hint: "A tag with this many new posts or more is analyzed again when opened. Until you change it, 0.1% of the tag's posts when that is more.",
        }) +
        countRefreshSettingHtml(currentCountTtl),
    );
    popover.innerHTML = `
  <div class="di-popover-title">Settings</div>
  ${dataSettings}
  ${DASHBOARD_THEME_SELECT_HTML}

  <div class="di-popover-actions">
    <button id="popover-cancel-btn" class="di-popover-btn di-popover-btn-cancel">Cancel</button>
    <button id="popover-save-btn" class="di-popover-btn di-popover-btn-save" disabled>Save</button>
  </div>
`;
    popover
      .querySelector('.di-popover-actions')
      ?.before(updateNoticeGroup(this.rateLimiter));

    document.body.appendChild(popover);
    placePopoverBeside(popover, target);
    fitPopoverHeight(popover);

    const daysInput = popover.querySelector(
      '#retention-days-input',
    ) as HTMLInputElement;
    const thresholdInput = popover.querySelector(
      '#sync-threshold-input',
    ) as HTMLInputElement;
    const countTtlInput = popover.querySelector(
      '#count-ttl-input',
    ) as HTMLInputElement;

    const saveBtn = popover.querySelector(
      '#popover-save-btn',
    ) as HTMLButtonElement;
    const cancelBtn = popover.querySelector(
      '#popover-cancel-btn',
    ) as HTMLButtonElement;

    const checkDirty = (): void => {
      const isDirty =
        daysInput.value !== String(currentDays) ||
        thresholdInput.value !== String(currentThreshold) ||
        countTtlInput.value !== String(currentCountTtl) ||
        themeChoice.changed();
      saveBtn.disabled = !isDirty;
    };
    daysInput.addEventListener('input', checkDirty);
    thresholdInput.addEventListener('input', checkDirty);
    countTtlInput.addEventListener('input', checkDirty);
    const themeChoice = bindDashboardThemeChoice(
      popover,
      this.settings,
      checkDirty,
    );

    const closeHandler = createClickOutsideHandler(
      popover,
      () => closePopover(),
      {ignore: target},
    );
    setTimeout(() => document.addEventListener('click', closeHandler), 0);

    const closePopover = (): void => {
      popover.remove();
      document.removeEventListener('click', closeHandler);
    };

    cancelBtn.onclick = closePopover;

    saveBtn.onclick = () => {
      const days = parseInt(daysInput.value, 10);
      const threshold = parseInt(thresholdInput.value, 10);
      const countTtl = parseInt(countTtlInput.value, 10);

      if (isNaN(days) || days < 1) {
        showToast({
          type: 'warn',
          message: '“Keep tag data for” must be 1 day or more.',
        });
        return;
      }
      if (isNaN(threshold) || threshold < 1) {
        showToast({
          type: 'warn',
          message: '“Analyze again after” must be 1 or more.',
        });
        return;
      }
      if (isNaN(countTtl) || countTtl < 1) {
        showToast({
          type: 'warn',
          message: '“Refresh counts after” must be 1 minute or more.',
        });
        return;
      }

      const retentionChanged = days !== currentDays;
      const thresholdChanged = threshold !== currentThreshold;
      if (retentionChanged) this.dataService.setRetentionDays(days);
      if (thresholdChanged) this.dataService.setSyncThreshold(threshold);
      if (countTtl !== currentCountTtl) setCountCacheTtlMin(countTtl);
      themeChoice.save();

      closePopover();

      // Retention shrink can leave stale rows; kick cleanup off in the
      // background so the dashboard reflects the new policy on next open.
      if (retentionChanged || thresholdChanged) {
        showToast({
          type: 'success',
          message: 'Settings saved. Cleaning up old data now…',
        });
        void this.dataService.cleanupOldCache();
      }
    };
  }

  /**
   * Injects the main analytics button into the page header.
   * Updates the button state (loading/ready) based on data availability.
   * @param {?Object} tagData The analytics data object.
   * @param {number=} progress The loading progress percentage.
   * @param {string=} statusText Optional text to display next to the button.
   */
  // Over the limit since before the rule: complexity 25. Branches across
  // state (idle/loading/ready)
  // × placement (header/inline) × progress reporting. Stable, low churn.
  // eslint-disable-next-line complexity
  injectAnalyticsButton(
    tagData: TagAnalyticsMeta | null,
    progress?: number,
    statusText?: string,
  ): void {
    let title = document.querySelector(
      '#c-wiki-pages #a-show h1, #c-artists #a-show h1, #tag-show #posts h1, #tag-list h1',
    );

    // Fallback: Try finding container via post-count (common in modern Danbooru layouts)
    if (!title) {
      const postCount = document.querySelector(
        '.post-count, span[class*="post-count"]',
      );
      if (postCount && postCount.parentElement) {
        title = postCount.parentElement;
      }
    }

    if (!title) {
      log.warn('Could not find a suitable title element for button injection.');
      return;
    }

    // Check if button already exists to avoid duplicates, but allow updating it
    let btn = document.getElementById('tag-analytics-btn');
    const isNew = !btn;

    if (isNew) {
      btn = document.createElement('button');
      btn.id = 'tag-analytics-btn';
      btn.setAttribute('aria-label', 'View tag analytics dashboard');
      btn.style.marginLeft = '10px';
      btn.style.border = 'none';
      btn.style.background = 'transparent';
      btn.style.fontSize = '1.5rem';
      btn.style.verticalAlign = 'middle';

      btn.innerHTML = `
        <div class="di-tag-analytics-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--di-link, #007bff)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="20" x2="18" y2="10"></line>
                <line x1="12" y1="20" x2="12" y2="4"></line>
                <line x1="6" y1="20" x2="6" y2="14"></line>
            </svg>
        </div>
      `;
      title.appendChild(btn);
    }

    // Status Label Logic
    let statusLabel = document.getElementById('tag-analytics-status');
    if (!statusLabel) {
      statusLabel = document.createElement('span');
      statusLabel.id = 'tag-analytics-status';
      statusLabel.style.marginLeft = '10px';
      statusLabel.style.fontSize = '14px';
      statusLabel.style.color = 'var(--di-text-muted, #888)';
      statusLabel.style.verticalAlign = 'middle';
      statusLabel.style.fontFamily = 'sans-serif';

      // Insert after button
      if (btn && btn.nextSibling) {
        btn.parentNode?.insertBefore(statusLabel, btn.nextSibling);
      } else if (btn) {
        btn.parentNode?.appendChild(statusLabel);
      }
    }

    if (statusText) {
      statusLabel.textContent = statusText;
      if (this.isFetching) statusLabel.style.color = STATUS_BUSY;
      statusLabel.style.display = 'inline';
    } else {
      statusLabel.textContent = '';
      statusLabel.style.display = 'none';
    }

    if (!btn) return;

    const isReady =
      tagData &&
      !!(
        tagData.historyData &&
        tagData.precalculatedMilestones &&
        tagData.statusCounts &&
        tagData.ratingCounts
      );
    const iconContainer = btn.querySelector('.di-tag-analytics-icon');

    if (isReady) {
      // Ready: data is available, open modal on click
      btn.style.cursor = 'pointer';
      btn.title = 'View tag analytics';
      if (iconContainer) {
        (iconContainer as HTMLElement).style.opacity = '1';
        (iconContainer as HTMLElement).style.filter = 'none';
      }
      btn.onclick = () => {
        this.toggleModal(true);
        this.renderDashboard(tagData);
      };
    } else if (this.isFetching) {
      // Loading: fetch in progress, block interaction
      btn.style.cursor = 'wait';
      btn.title =
        `The dashboard is being prepared… ${(progress ?? 0) > 0 ? progress + '%' : ''}`.trim();
      if (iconContainer) {
        (iconContainer as HTMLElement).style.opacity = '0.5';
        (iconContainer as HTMLElement).style.filter = 'grayscale(1)';
      }
      btn.onclick = () => {
        showToast({
          type: 'info',
          key: 'tag-preparing',
          message: `The dashboard is still being prepared (${progress ?? 0}%). It opens when it is ready.`,
        });
      };
    } else {
      // Idle: not yet fetched, click to start
      btn.style.cursor = 'pointer';
      btn.title = 'Analyze this tag';
      if (iconContainer) {
        (iconContainer as HTMLElement).style.opacity = '1';
        (iconContainer as HTMLElement).style.filter = 'none';
      }
      btn.onclick = async () => {
        await this._fetchAndRender();
      };
    }
  }

  /**
   * Creates the modal overlay for the dashboard.
   */
  createModal(): void {
    this.modal = createModal({
      id: 'tag-analytics-modal',
      dialog: {
        windowId: 'tag-analytics-window',
        label: 'Tag analytics dashboard',
      },
      resolveTheme: () =>
        resolveEffectiveDashboardTheme(this.settings.getDarkMode()),
      innerHtml: `
        <div id="tag-analytics-window">
          <button type="button" id="tag-analytics-close" aria-label="Close">&times;</button>
          <div id="tag-analytics-content">
            <h2>Loading…</h2>
          </div>
        </div>
      `,
      onBeforeClose: () => {
        this.chartRenderer.cleanup();
      },
    });

    // Inline styles, since the tag-analytics CSS only defines the height
    // clamp, so position/backdrop
    // come from here. (The grass modal uses richer CSS in styles.ts.)
    const overlay = this.modal.overlay;
    overlay.style.position = 'fixed';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.width = '100%';
    overlay.style.height = '100%';
    overlay.style.backgroundColor = 'rgba(0,0,0,0.5)';
    overlay.style.zIndex = '10000';
    overlay.style.justifyContent = 'center';
    overlay.style.alignItems = 'center';
    overlay.style.display = 'none';

    const closeBtn = document.getElementById('tag-analytics-close');
    if (closeBtn) closeBtn.onclick = () => this.toggleModal(false);
    // The seasonal backdrop needs the window, which exists from here.
    applyDashboardTheme(this.settings);
  }

  /**
   * Toggles the visibility of the dashboard modal.
   * @param {boolean} show Whether to show or hide the modal.
   */
  toggleModal(show: boolean): void {
    if (!this.modal) this.createModal();
    if (!this.modal) return;
    // The theme and the day's seasonal backdrop, as of this open.
    if (show) {
      applyDashboardTheme(
        this.settings,
        this.modal.isOpen() ? undefined : 'tag-analytics-window',
      );
    }
    this.modal.toggle(show);
    if (show) {
      const closeBtn = document.getElementById('tag-analytics-close');
      if (closeBtn) closeBtn.focus();
    }
  }

  /**
   * Updates the visibility of NSFW content based on user settings.
   * Toggles blur/opacity on marked elements.
   */
  updateNsfwVisibility(): void {
    const isNsfwEnabled = getNsfwEnabled();
    const items = document.querySelectorAll('.di-nsfw-monitor');

    items.forEach(item => {
      const rating = item.getAttribute('data-rating');

      if (isNsfwEnabled) {
        // NSFW Enabled: Show everything
        // item.style.display = 'flex'; // No need to toggle display if we only touch image
        const img = item.querySelector('img');
        if (img) {
          img.style.filter = 'none';
          img.style.opacity = '1';
        }
      } else {
        // NSFW Disabled: Hide 'q' and 'e' thumbnails
        if (rating === 'q' || rating === 'e') {
          // item.style.display = 'none'; // Don't hide the card
          const img = item.querySelector('img');
          if (img) {
            img.style.filter = 'blur(10px) grayscale(100%)';
            img.style.opacity = '0.3';
          }
        } else {
          // Safe content: Ensure visible
          const img = item.querySelector('img');
          if (img) {
            img.style.filter = 'none';
            img.style.opacity = '1';
          }
        }
      }
    });

    // Update Checkbox State if it exists
    const cb = document.getElementById('tag-analytics-nsfw-toggle');
    if (cb) (cb as HTMLInputElement).checked = isNsfwEnabled;

    // Toggle Trending Post Visibility
    const trendingSFW = document.getElementById('trending-post-sfw');
    const trendingNSFW = document.getElementById('trending-post-nsfw');

    if (isNsfwEnabled) {
      if (trendingSFW) trendingSFW.style.display = 'none';
      if (trendingNSFW) trendingNSFW.style.display = 'flex';
    } else {
      if (trendingSFW) trendingSFW.style.display = 'flex';
      if (trendingNSFW) trendingNSFW.style.display = 'none';
    }
  }

  /**
   * Builds the dashboard header HTML: tag name, category badge, dates, NSFW toggle.
   */
  private buildDashboardHeader(
    tagData: TagAnalyticsMeta,
    categoryLabel: string,
  ): string {
    return `
      <div class="di-tag-header">
          <div>
              <h2 class="di-tag-title" data-category="${tagData.category}">${escapeHtml(tagData.name.replace(/_/g, ' '))}</h2>
              <div class="di-tag-header-meta">
                  <span class="di-category-badge">${categoryLabel}</span>
                  <span class="di-tag-header-date">Created: ${(tagData.created_at && accountDayOf(tagData.created_at)) || 'N/A'}</span>
                  <span class="di-tag-header-date di-tag-header-date-updated" id="tag-updated-at">
                      Updated: ${(tagData.updatedAt && accountDayOf(tagData.updatedAt)) || 'N/A'}
                      <span id="tag-settings-anchor"></span>
                  </span>
                  <span id="di-tag-refreshing" class="di-tag-refreshing" role="status"></span>
              </div>
          </div>
          ${siteDayLinkHtml()}
          <div>
              <label class="di-tag-header-nsfw">
                  <input type="checkbox" id="tag-analytics-nsfw-toggle">
                  Enable NSFW
              </label>
          </div>
      </div>
    `;
  }

  /**
   * The Summary card: the total, the day's uploads, the latest and the
   * trending posts.
   */
  private buildSummaryCard(tagData: TagAnalyticsMeta): string {
    // Without a history (a logged-out viewer's report has none) the tag's
    // own post count stands in for its sum.
    const totalUploads = (
      tagData.historyData && tagData.historyData.length > 0
        ? tagData.historyData.reduce(
            (a: number, b: HistoryEntry) => a + b.count,
            0,
          )
        : (tagData.post_count ?? 0)
    ).toLocaleString();

    const latestPostHtml = tagData.latestPost
      ? `
      <div class="di-nsfw-monitor di-hover-translate-up" data-rating="${tagData.latestPost.rating}">
         <div class="di-nsfw-monitor-thumb di-nsfw-monitor-thumb-latest">
            <a href="/posts/${tagData.latestPost.id}" target="_blank">
                <img src="${getBestThumbnailUrl(tagData.latestPost)}" class="${THUMB_FALLBACK_CLASS}">
            </a>
         </div>
         <div class="di-nsfw-monitor-label">Latest</div>
         <div class="di-nsfw-monitor-sublabel">${accountDayOf(tagData.latestPost.created_at) ?? ''}</div>
      </div>
    `
      : '';

    const trendingSfwHtml = tagData.trendingPost
      ? `
      <div id="trending-post-sfw" class="di-nsfw-monitor di-hover-translate-up" data-rating="${tagData.trendingPost.rating}">
         <div class="di-nsfw-monitor-thumb di-nsfw-monitor-thumb-trending">
            <a href="/posts/${tagData.trendingPost.id}" target="_blank">
                  <img src="${getBestThumbnailUrl(tagData.trendingPost)}" class="${THUMB_FALLBACK_CLASS}">
            </a>
         </div>
         <div class="di-nsfw-monitor-label-trending">Trending (3d)</div>
         <div class="di-nsfw-monitor-sublabel">Score: ${tagData.trendingPost.score}</div>
      </div>
    `
      : '';

    const trendingNsfwHtml = tagData.trendingPostNSFW
      ? `
      <div id="trending-post-nsfw" class="di-nsfw-monitor di-hover-translate-up" data-rating="${tagData.trendingPostNSFW.rating}">
         <div class="di-nsfw-monitor-thumb di-nsfw-monitor-thumb-trending-nsfw">
            <a href="/posts/${tagData.trendingPostNSFW.id}" target="_blank">
                  <img src="${getBestThumbnailUrl(tagData.trendingPostNSFW)}" class="${THUMB_FALLBACK_CLASS}">
            </a>
         </div>
         <div class="di-nsfw-monitor-label-trending-nsfw">Trending (NSFW)</div>
         <div class="di-nsfw-monitor-sublabel">Score: ${tagData.trendingPostNSFW.score}</div>
      </div>
    `
      : '';

    return `
           <div class="di-card di-flex-col-between di-summary-card">
              <div class="di-summary-card-top">
                  <div>
                      <div class="di-card-label">Total Posts</div>
                      <div class="di-summary-stat-value">${totalUploads}</div>
                      <div class="di-summary-stat-trend">
                          ${newPostsText(tagData.newPostCount)} <span class="di-summary-stat-trend-meta">(24h)</span>
                      </div>
                  </div>
                  <!-- Right Side: Latest & Trending -->
                  <div class="di-summary-card-thumbs">
                      ${latestPostHtml}
                      ${trendingSfwHtml}
                      ${trendingNsfwHtml}
                  </div>
              </div>
           </div>
    `;
  }

  /**
   * Builds the main grid HTML: Summary card (totals, trending thumbnails) +
   * Distribution card (pie chart tabs).
   */
  private buildMainGrid(tagData: TagAnalyticsMeta): string {
    const pieTabsHtml = `
      ${tagData.copyrightCounts ? '<button class="di-pie-tab" data-type="copyright" aria-pressed="false">Copyright</button>' : ''}
      ${tagData.characterCounts ? '<button class="di-pie-tab" data-type="character" aria-pressed="false">Character</button>' : ''}
      <button class="di-pie-tab active" data-type="status" aria-pressed="true">Status</button>
      <button class="di-pie-tab" data-type="rating" aria-pressed="false">Rating</button>
      <button class="di-pie-tab" data-type="commentary" aria-pressed="false">Commentary</button>
      <button class="di-pie-tab" data-type="translation" aria-pressed="false">Translation</button>
    `;

    return `
      <!-- Main Grid: Summary & Distribution -->
      <div class="di-summary-grid">
           <!-- Summary Card -->
           ${this.buildSummaryCard(tagData)}

           <!-- Distribution Card -->
           <div class="di-distribution-card">
              <div class="di-card-label">Distribution <span id="di-tag-pie-counting" class="di-tag-pie-counting" role="status"></span></div>
              <div class="di-pie-tabs di-distribution-tabs"><div class="di-pie-tabs-row">${pieTabsHtml}</div></div>
              <div id="status-pie-chart-wrapper">
                 <div id="status-pie-chart"></div>
                 <div id="status-pie-legend"></div>
              </div>
              <div id="status-pie-loading">Loading…</div>
           </div>
      </div>
    `;
  }

  /**
   * Builds the user rankings section HTML: uploader/approver tab bar + ranking columns.
   */
  private buildRankingsSection(tagData: TagAnalyticsMeta): string {
    // Always emit the wrapper so progressive rendering can inject the
    // real content after the heavy stats without needing to locate
    // an insertion anchor in the surrounding HTML.
    const inner = tagData.rankings
      ? this.buildRankingsContent(tagData)
      : '<div id="di-rankings-placeholder" class="di-rankings-loading">Analyzing user rankings…</div>';
    return `<div id="di-rankings-slot">${inner}</div>`;
  }

  /**
   * Inner HTML for the rankings section (header + three columns).
   * Extracted so `_updateRankingsWidget` can drop it into the slot once
   * the heavy stats arrive without rebuilding the whole dashboard.
   */
  private buildRankingsContent(tagData: TagAnalyticsMeta): string {
    if (!tagData.rankings) return '';
    log.debug('renderDashboard - Initial Render - hundredthPost:', {
      hundredthPost: tagData.hundredthPost,
    });
    const hundredthPostId = tagData.hundredthPost
      ? tagData.hundredthPost.id
      : null;
    return `
      <div class="di-rankings-section">
           <div class="di-section-head">
              <h3 class="di-section-title">User Rankings</h3>
              <div class="di-rank-tabs">
                  <button class="rank-tab active" data-role="uploader" aria-pressed="true">Uploaders</button>
                  <button class="rank-tab" data-role="approver" aria-pressed="false">Approvers</button>
              </div>
           </div>
           <div id="ranking-container">
              ${this.chartRenderer.renderRankingColumn('All-time', tagData.rankings.uploader.allTime, 'uploader', tagData.name, this.dataService.userNames, null, rankingFailed(tagData, 'uploader', 'All'))}
              ${this.chartRenderer.renderRankingColumn('Last 12 months', tagData.rankings.uploader.year, 'uploader', tagData.name, this.dataService.userNames, null, rankingFailed(tagData, 'uploader', 'Year'))}
              ${this.chartRenderer.renderRankingColumn('First 100 posts', tagData.rankings.uploader.first100, 'uploader', tagData.name, this.dataService.userNames, hundredthPostId, rankingFailed(tagData, 'uploader', 'First'))}
           </div>
      </div>
    `;
  }

  /**
   * Builds the bottom sections HTML: milestones container + charts container.
   */
  private buildBottomSections(): string {
    return `
      <!-- Milestones Container -->
      <div id="tag-analytics-milestones">
          <div class="di-section-head">
              <h3 class="di-section-title">Milestones</h3>
              <button id="tag-milestones-toggle">Show more</button>
          </div>
          <div id="milestones-loading">Checking milestones…</div>
          <div id="tag-milestones-grid-container" class="milestones-grid"></div>
      </div>

      <!-- Charts Container -->
      <div id="tag-analytics-charts">
          <div class="di-section-head">
              <h3 class="di-section-title">Post History</h3>
              <div id="di-history-key"></div>
          </div>
          <div id="chart-loading">Loading…</div>
          <div id="history-chart-monthly"></div>
      </div>
    `;
  }

  /**
   * Renders the full analytics dashboard into the modal.
   *
   * Layout Overview:
   * - Header: Tag name, category, created/updated dates, NSFW toggle.
   * - Main Grid (2 columns on large screens):
   *   1. Summary Card: Total uploads, 24h trend, latest/trending posts thumbnails.
   *   2. Distribution Card: Pie chart with tabs (Status, Rating, etc.) and legend.
   * - User Rankings: Uploader and Approver leaderboards.
   * - History Graph: Monthly uploads bar chart.
   * - Milestone Cards (if any).
   *
   * @param {!Object} tagData The complete analytics data to render.
   */
  renderDashboard(tagData: TagAnalyticsMeta): void {
    if (!document.getElementById('tag-analytics-modal')) {
      this.createModal();
    }

    const content = document.getElementById('tag-analytics-content');
    if (!content) return;
    const categoryMap: Record<number, string> = {
      1: 'Artist',
      3: 'Copyright',
      4: 'Character',
    };
    const categoryLabel = categoryMap[tagData.category] || 'Unknown';

    installThumbFallback(content);
    this._destroyTagWidgets();
    content.innerHTML = `
      ${this.buildDashboardHeader(tagData, categoryLabel)}
      ${this.buildMainGrid(tagData)}
      ${this.buildRankingsSection(tagData)}
      <div id="di-tag-widget-row" class="di-tag-widget-row"></div>
      ${this.buildBottomSections()}
      ${dashboardFooterHtml(tagHistoryZoneNote())}
    `;

    this._showRefreshing(tagData);
    this._mountTagWidgets(tagData);

    // Inject Header Controls (Settings, Reset)
    const anchor = document.getElementById('tag-settings-anchor');
    if (anchor) this.injectHeaderControls(anchor, tagData.category);

    // NSFW Logic
    const nsfwCheck = document.getElementById('tag-analytics-nsfw-toggle');
    if (nsfwCheck) {
      (nsfwCheck as HTMLInputElement).checked = getNsfwEnabled();
      nsfwCheck.onchange = e => {
        const enabled = (e.target as HTMLInputElement).checked;
        setNsfwEnabled(enabled);
        this.updateNsfwVisibility();
        this._popularWidget?.onNsfwChange(enabled);
      };
      // Apply initial state
      this.updateNsfwVisibility();
    }

    // ----- Per-phase rendering (decoupled predicates) -----
    // Progressive rendering calls `renderDashboard` once after the quick
    // stats with partial data, then calls the `_updateAfterPhase*`
    // helpers as heavier data arrives. Each of the blocks below handles
    // exactly one data dependency so missing data → placeholder, present
    // data → rendered, independent of the other blocks.

    // Pie chart + pie tabs (requires statusCounts only: rating/copyright/
    // character/commentary tabs each render their own slice when clicked).
    if (tagData.statusCounts) {
      this.chartRenderer.renderPieChart('status', tagData);
      this._wirePieTabHandlers(tagData);
    }

    // History charts + milestones (heavy stats).
    this._renderHistoryAndMilestones(tagData);

    // Ranking tab handlers (heavy stats).
    if (tagData.rankings) {
      this._wireRankTabHandlers(tagData);
    }
  }

  /** Ends the Top Artists / Popular Posts widgets of the last draw. */
  private _destroyTagWidgets(): void {
    for (const w of this._tagWidgets) w.destroy();
    this._tagWidgets = [];
    this._popularWidget = null;
  }

  /**
   * Mounts the row after User Rankings: Top Artists (not on an artist's
   * own page) and Popular Posts. Their data is loaded once per analysis
   * and open, so the dashboard's progressive redraws send nothing again.
   */
  private _mountTagWidgets(meta: TagAnalyticsMeta): void {
    const row = document.getElementById('di-tag-widget-row');
    if (!row) return;
    if (meta.category !== 1) {
      const host = document.createElement('div');
      host.className = 'di-tag-widget';
      host.dataset.widget = 'topArtists';
      row.append(host);
      this._tagWidgets.push(
        mountTopArtists(host, {
          tagName: this.tagName,
          total: meta.post_count,
          load: () => this._loadArtists(meta),
          refine: () => this._refineArtists(meta),
        }),
      );
    }
    const host = document.createElement('div');
    host.className = 'di-tag-widget';
    host.dataset.widget = 'popularPosts';
    row.append(host);
    const popular = mountPopularPosts(host, {
      tagName: this.tagName,
      state: this._popularState,
      nsfwEnabled: getNsfwEnabled(),
      fetch: (mode, rating, fresh) => this._popularPost(mode, rating, fresh),
    });
    this._popularWidget = popular;
    this._tagWidgets.push(popular);
  }

  /** Top Artists as the report holds it, or estimated now and kept on it. */
  private _loadArtists(meta: TagAnalyticsMeta): Promise<ArtistCounts | null> {
    if (this._artists?.meta === meta) return this._artists.load;
    const load = (async (): Promise<ArtistCounts | null> => {
      if (meta.artistCounts) {
        return {
          counts: meta.artistCounts,
          exact: Boolean(meta.relatedCountsExact?.artist),
        };
      }
      const counts = await this.dataService.fetchTopArtists(
        this.tagName,
        meta.post_count,
      );
      if (!counts) return null;
      meta.artistCounts = counts;
      // The saved report's own mark goes with its counts: these are
      // estimates, whatever an earlier analysis counted.
      meta.relatedCountsExact = {...meta.relatedCountsExact, artist: false};
      await this.dataService.patchCachedReport({
        artistCounts: counts,
        relatedCountsExact: meta.relatedCountsExact,
      });
      return {counts, exact: false};
    })();
    this._artists = {meta, load};
    return load;
  }

  /**
   * Counts each listed artist (`<tag> <artist>`, ten counts at most) and
   * keeps the counts on the report, marked exact only when none was lost.
   */
  private _refineArtists(meta: TagAnalyticsMeta): Promise<ArtistCounts | null> {
    const entry = this._artists;
    if (!entry || entry.meta !== meta) return this._loadArtists(meta);
    if (entry.refine) return entry.refine;
    entry.refine = (async (): Promise<ArtistCounts | null> => {
      const current = await entry.load;
      if (!current || current.exact) return current;
      const {counts, complete} = await this.dataService.fetchExactRelatedCounts(
        this.tagName,
        current.counts,
      );
      meta.artistCounts = counts;
      if (complete) {
        meta.relatedCountsExact = {...meta.relatedCountsExact, artist: true};
      }
      await this.dataService.patchCachedReport({
        artistCounts: counts,
        relatedCountsExact: meta.relatedCountsExact,
      });
      return {counts, exact: complete};
    })();
    return entry.refine;
  }

  /** One Popular Posts answer, reused for the open unless `fresh`. */
  private _popularPost(
    mode: PopularPostMode,
    rating: PopularPostRating,
    fresh: boolean,
  ): Promise<DanbooruPost | null> {
    const key = `${mode}:${rating}`;
    const known = this._popularPosts.get(key);
    if (known && !fresh) return known;
    const post = this.dataService.fetchPopularPost(this.tagName, mode, rating);
    this._popularPosts.set(key, post);
    // A failed or empty answer is asked again next time.
    const forget = () => {
      if (this._popularPosts.get(key) === post) this._popularPosts.delete(key);
    };
    void post.then(p => {
      if (!p) forget();
    }, forget);
    return post;
  }

  /**
   * Renders history charts + milestones given the current tagData state.
   * No-op if the heavy stats aren't ready yet: the "Loading…" placeholders
   * in `buildBottomSections` stay visible until a later call supplies it.
   */
  private _renderHistoryAndMilestones(tagData: TagAnalyticsMeta): void {
    const data = tagData.historyData || [];
    const loading = document.getElementById('chart-loading');

    if (data.length > 0) {
      if (loading) loading.style.display = 'none';
      this.chartRenderer.renderHistoryCharts(
        data,
        this.tagName,
        tagData.precalculatedMilestones,
      );

      const milestonesContainer = document.getElementById(
        'tag-analytics-milestones',
      );
      if (milestonesContainer) {
        milestonesContainer.style.display = 'block';
        const targets = this.dataService.getMilestoneTargets(
          tagData.post_count,
        );
        const nextTarget = this.dataService.getNextMilestoneTarget(
          tagData.post_count,
        );
        const nextInfo = {totalPosts: tagData.post_count, nextTarget};

        if (tagData.precalculatedMilestones) {
          this.chartRenderer.renderMilestones(
            tagData.precalculatedMilestones,
            () => this.updateNsfwVisibility(),
            nextInfo,
          );
        } else {
          this.dataService
            .fetchMilestones(tagData.name, [], targets)
            .then((milestonePosts: MilestoneEntry[]) => {
              this.chartRenderer.renderMilestones(
                milestonePosts,
                () => this.updateNsfwVisibility(),
                nextInfo,
              );
            })
            .catch((err: unknown) => {
              log.error('Failed to fetch milestones:', {error: err});
            });
        }
      }
    }
    // When historyData is missing, leave the "Loading History Data…"
    // placeholder from buildBottomSections visible: the heavy stats' update
    // will either fill it or flip it to "No history data available." below.
    // A logged-out viewer's history was not asked for: say why instead.
    if (data.length === 0 && tagData.historyLocked) {
      if (loading) loading.textContent = HISTORY_LOCKED_MESSAGE;
      const milestones = document.getElementById('tag-analytics-milestones');
      const milestonesLoading = document.getElementById('milestones-loading');
      if (milestones && milestonesLoading) {
        milestones.style.display = 'block';
        milestonesLoading.textContent = MILESTONES_LOCKED_MESSAGE;
      }
    }
  }

  /** Binds click handlers to the pie-chart category tabs. */
  private _wirePieTabHandlers(tagData: TagAnalyticsMeta): void {
    const tabs = document.querySelectorAll('.di-pie-tab');
    tabs.forEach(tab => {
      (tab as HTMLElement).onclick = () => {
        const newType = tab.getAttribute('data-type');
        tabs.forEach(t => {
          t.classList.remove('active');
          t.setAttribute('aria-pressed', 'false');
          (t as HTMLElement).style.background = '';
          (t as HTMLElement).style.color = '';
        });
        tab.classList.add('active');
        tab.setAttribute('aria-pressed', 'true');
        this.chartRenderer.renderPieChart(newType ?? 'status', tagData);
        if (newType === 'copyright' || newType === 'character') {
          void this._refineRelatedCountsOnce(tagData, newType);
        }
        this._showPieCounting();
      };
    });
  }

  /** Related-tag pies whose exact counts are being fetched right now. */
  private readonly _refiningRelated = new Set<'copyright' | 'character'>();

  /**
   * Swaps a related-tag pie's approximations for exact counts the first
   * time its tab is opened. Counting them in the background on every
   * analysis would take up to 10 counts per pie, whether or not the tab is
   * ever looked at: the most count-hungry part of a tag page.
   *
   * Exact counts are kept on the cached report (`relatedCountsExact`), so
   * opening the tab again, now or from the cache later, counts nothing. A
   * run where some count failed is not marked exact and is tried again on
   * the next open.
   */
  private async _refineRelatedCountsOnce(
    meta: TagAnalyticsMeta,
    type: 'copyright' | 'character',
  ): Promise<void> {
    const field = type === 'copyright' ? 'copyrightCounts' : 'characterCounts';
    const approx = meta[field];
    if (!approx || meta.relatedCountsExact?.[type]) return;
    if (this._refiningRelated.has(type)) return;
    this._refiningRelated.add(type);
    this._showPieCounting();
    try {
      const {counts, complete} = await this.dataService.fetchExactRelatedCounts(
        this.tagName,
        approx,
      );
      meta[field] = counts;
      // Marked before the pie is drawn again, which drops its "≈".
      if (complete) {
        meta.relatedCountsExact = {...meta.relatedCountsExact, [type]: true};
      }
      this._rerenderPieIfActive(meta, type);
      if (!complete) return;
      await this.dataService.patchCachedReport({
        [field]: counts,
        relatedCountsExact: meta.relatedCountsExact,
      });
    } finally {
      this._refiningRelated.delete(type);
      this._showPieCounting();
    }
  }

  /** "Counting…" beside the pie's title while the open tab's estimates are counted. */
  private _showPieCounting(): void {
    const note = document.getElementById('di-tag-pie-counting');
    if (!note) return;
    const open = document.querySelector('.di-pie-tab.active');
    const type = open?.getAttribute('data-type') as 'copyright' | 'character';
    note.textContent = this._refiningRelated.has(type) ? '· Counting…' : '';
  }

  /** Binds click handlers to the uploader/approver rank tabs. */
  private _wireRankTabHandlers(tagData: TagAnalyticsMeta): void {
    const rankTabs = document.querySelectorAll('.rank-tab');
    rankTabs.forEach(tab => {
      (tab as HTMLElement).onclick = () => {
        const role = tab.getAttribute('data-role');
        rankTabs.forEach(t => {
          t.classList.remove('active');
          t.setAttribute('aria-pressed', 'false');
        });
        tab.classList.add('active');
        tab.setAttribute('aria-pressed', 'true');

        this.chartRenderer.updateRankingTabs(
          role ?? 'uploader',
          tagData,
          this.dataService.userNames,
        );
      };
    });
  }

  /**
   * Replaces the rankings slot with fresh content. Preserves the
   * currently-active rank tab (uploader/approver) across the rebuild by
   * reading `.rank-tab.active` before tearing down and clicking the
   * equivalent tab afterward.
   */
  private _updateRankingsWidget(tagData: TagAnalyticsMeta): void {
    const slot = document.getElementById('di-rankings-slot');
    if (!slot || !tagData.rankings) return;

    const activeTab = slot.querySelector('.rank-tab.active');
    const activeRole = activeTab?.getAttribute('data-role') ?? 'uploader';

    slot.innerHTML = this.buildRankingsContent(tagData);
    this._wireRankTabHandlers(tagData);

    // buildRankingsContent always starts with 'uploader' active. If the
    // user was on 'approver', click the corresponding tab to restore
    // state (also triggers the chart update).
    if (activeRole === 'approver') {
      const tabEl = slot.querySelector('.rank-tab[data-role="approver"]');
      if (tabEl instanceof HTMLElement) tabEl.click();
    }
  }
}
