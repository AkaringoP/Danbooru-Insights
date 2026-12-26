import {
  applyDashboardTheme,
  resolveEffectiveDashboardTheme,
} from '../ui/theme-palette';
import {AnalyticsDataManager} from '../core/analytics-data-manager';
import {GrassLoadGate} from '../core/grass-load-gate';
import {
  loadDashboardLayout,
  watchDashboardLayout,
} from '../core/dashboard-layout';
import {type BackfillRun, showBackfillStatus} from '../ui/backfill-status';
import {closeLayoutEditor} from '../ui/dashboard-layout-editor';
import type {RateLimitedFetch} from '../core/rate-limiter';
import {SettingsManager, getNsfwEnabled} from '../core/settings';
import {perfLogger} from '../core/perf-logger';
import {
  UserAnalyticsDataService,
  type UserDashboardOpen,
} from './user-analytics-data';
import {
  createWidgetLifetime,
  mountWidgets,
  sameWidgets,
  widgetsInLayout,
  type MountedDashboard,
  type WidgetLifetime,
} from './dashboard-widget';
import {USER_WIDGETS} from './user-widgets/registry';
import {
  createDashboardBackfill,
  type UserWidgetContext,
  type UserWidgetDef,
} from './user-widgets/shared/context';
import {dashboardFooterHtml} from '../ui/dashboard-footer';
import {createModal, type ModalHandle} from '../ui/modal';
import {createDashboardPreviewPopover} from '../ui/dashboard-preview-popover';
import type {StatusNote} from '../ui/status-note';
import {createLogger} from '../core/logger';
import type {Database} from '../core/database';
import type {ProfileContext} from '../core/profile-context';
import {
  type ValidatedProfileContext,
  paintLoadingSpinner,
  renderZeroUploadsView,
  renderFailedView,
  type NsfwBus,
  buildDashboardHeader,
} from './user-dashboard-header';
import {
  loadDashboardResources,
  prepareShownWidget,
  schedulePostPaint,
} from './user-dashboard-schedule';
import {
  needsQuickSync,
  needsResumeSync,
  showResumeSyncGate,
  renderResumeSyncView,
} from './user-sync-views';
import * as userSyncViews from './user-sync-views';
import * as userStatusLine from './user-status-line';
import * as userSyncSettings from './user-sync-settings';

const log = createLogger('UserAnalytics');

/**
 * Pre-check stage. Issues two perf-wrapped lookups in parallel and returns
 * the local sync stats + the remote total count, used to decide between
 * zero-uploads / quick-sync / sync-skipped paths.
 */
async function runPreCheck(
  dataManager: AnalyticsDataManager,
  user: ValidatedProfileContext['targetUser'],
): Promise<{
  preStats: Awaited<ReturnType<AnalyticsDataManager['getSyncStats']>>;
  preTotal: number;
}> {
  perfLogger.start('dbi:render:precheck');
  const [preStats, preTotal] = await Promise.all([
    perfLogger.wrap('dbi:render:precheck:syncStats', () =>
      dataManager.getSyncStats(user),
    ),
    perfLogger.wrap('dbi:render:precheck:totalCount', () =>
      dataManager.getTotalPostCount(user),
    ),
  ]);
  perfLogger.end('dbi:render:precheck', {
    total: preTotal,
    synced: preStats.count,
  });
  return {preStats, preTotal};
}

/**
 * A widget's mount inside its `dbi:render:widget:<id>` perf span, held until
 * a mount that returns a promise settles.
 */
function widgetSpan<T>(id: string, run: () => T): T {
  const label = `dbi:render:widget:${id}`;
  perfLogger.start(label);
  const result = run();
  if (result instanceof Promise) {
    return result.finally(() => perfLogger.end(label)) as T;
  }
  perfLogger.end(label);
  return result;
}

export class UserAnalyticsApp {
  db: Database;
  settings: SettingsManager;
  context: ValidatedProfileContext;
  rateLimiter: RateLimitedFetch;
  dataManager: AnalyticsDataManager;
  dataService: UserAnalyticsDataService;
  modalId: string;
  btnId: string;
  modal: ModalHandle | null = null;
  isFullySynced: boolean;
  isRendering: boolean;
  /** Promise for the first updateHeaderStatus() call. Button click handlers
   *  await this before reading isFullySynced to avoid racing against the
   *  initial sync-status check (which runs fire-and-forget on mount). */
  initialStatusCheck: Promise<void> | null = null;

  /** Total upload count from the last updateHeaderStatus(); drives the
   *  ≤MAX_PREVIEW_ONLY_UPLOADS click→popover shortcut. null until first check. */
  totalPostCount: number | null = null;

  /** Set by any sync path and consumed by the next renderDashboard. When true,
   *  the deferred pie distributions revalidate post-paint regardless of the
   *  count-cache TTL, so their per-tag counts converge to fresh after a sync
   *  (they are no longer force-refreshed on the blocking path — audit R2). */
  syncJustRan = false;
  /** The open dashboard's widgets, destroyed when the next render starts. */
  private dashboard: MountedDashboard<UserWidgetContext, UserWidgetDef> | null =
    null;
  /** The widgets the open dashboard was last given, in order. */
  private shownWidgets: readonly UserWidgetDef[] = [];

  /** The dashboard hover/pinned preview popover, created once in
   *  injectButton(). Hoisted to an instance field so updateHeaderStatus()
   *  can put the 📋 mini-report button next to the ⚙️ gear. */
  previewPopover: ReturnType<typeof createDashboardPreviewPopover> | null =
    null;

  /** The status line's ⚙ now: a rebuilt line has a new one. */
  settingBtn: HTMLElement | null = null;
  /** The profile's 📊. */
  reportBtn: HTMLElement | null = null;

  /** Grass's loading state; the report waits for it (G-7). */
  readonly grassGate: GrassLoadGate;

  /**
   * Initializes the UserAnalyticsApp.
   * @param {Database} db The Dexie database instance.
   * @param {Object} settings The settings manager.
   * @param {ProfileContext} context The profile context.
   * @param {RateLimitedFetch} rateLimiter The tab's shared rate limiter.
   * @param {GrassLoadGate=} grassGate GrassApp's gate; without one (no
   *     graph on the page) the button never locks.
   */
  constructor(
    db: Database,
    settings: SettingsManager,
    context: ProfileContext,
    rateLimiter: RateLimitedFetch,
    grassGate: GrassLoadGate = new GrassLoadGate(),
  ) {
    this.db = db;
    this.settings = settings;
    this.context = context as ValidatedProfileContext;
    this.rateLimiter = rateLimiter;
    this.grassGate = grassGate;

    this.dataManager = new AnalyticsDataManager(db, this.rateLimiter);
    // Share the rate limiter so the dashboard fetch + post-paint SWR
    // revalidate flood stay under TabCoordinator / 429-backoff control (H-1).
    this.dataService = new UserAnalyticsDataService(db, this.rateLimiter);

    this.modalId = 'danbooru-grass-modal';
    this.btnId = 'danbooru-grass-analytics-btn';

    this.isFullySynced = false;
    this.isRendering = false;
  }

  /**
   * Initializes and runs the Analytics application.
   */
  run(): void {
    this.createModal(); // Create hidden modal
    this.injectButton(); // Add entry button
    // For the page's life: the app is never torn down.
    watchDashboardLayout(() => this.followLayoutChange());
  }

  /**
   * Creates the modal DOM structure (hidden by default).
   */
  createModal(): void {
    const overlayId = `${this.modalId}-overlay`;
    const windowId = `${this.modalId}-window`;
    const closeId = `${this.modalId}-close`;
    const contentId = `${this.modalId}-content`;

    this.modal = createModal({
      id: overlayId,
      useFadeTransition: true,
      dialog: {windowId, label: 'User analytics report'},
      resolveTheme: () =>
        resolveEffectiveDashboardTheme(this.settings.getDarkMode()),
      innerHtml: `
        <div id="${windowId}">
          <button type="button" id="${closeId}" aria-label="Close">&times;</button>
          <div id="${contentId}">
            <h1 class="di-dash-placeholder-title">Analytics Dashboard</h1>
            <p class="di-dash-placeholder-text">Select a metric to view detailed reports.</p>
            <!-- Placeholder for future charts -->
          </div>
        </div>
      `,
      onAfterClose: () => {
        void this.updateHeaderStatus();
      },
    });

    const closeBtn = document.getElementById(closeId);
    if (closeBtn) {
      closeBtn.onclick = () => this.toggleModal(false);
    }
    // The seasonal backdrop needs the window, which exists from here, and
    // the user's join date, whose anniversary has a backdrop.
    const win = document.getElementById(windowId);
    if (win) win.dataset.diJoined = this.context.targetUser.created_at;
    applyDashboardTheme(this.settings);
  }

  injectButton(): void {
    return userStatusLine.injectButton(this);
  }

  performPartialSync(
    btn: HTMLElement | null = null,
    shouldRender: boolean = true,
  ): Promise<void> {
    return userSyncViews.performPartialSync(this, btn, shouldRender);
  }

  /** Flags that a sync completed outside performPartialSync (e.g. the
   *  Resume-Sync view button) so the next renderDashboard forces the deferred
   *  distributions to revalidate. */
  markSyncCompleted(): void {
    this.syncJustRan = true;
  }

  updateHeaderStatus(
    progressText: string | null = null,
    customColor: string | null = null,
  ) {
    return userStatusLine.updateHeaderStatus(this, progressText, customColor);
  }

  /** The preview's loading note on the status line, while one is shown. */
  previewNote: StatusNote | null = null;

  nameReportButton(): void {
    return userStatusLine.nameReportButton(this);
  }

  buildMiniReportButton(): HTMLSpanElement | null {
    return userStatusLine.buildMiniReportButton(this);
  }

  /** The widgets the saved layout shows, in its order. */
  private layoutWidgets(): UserWidgetDef[] {
    return widgetsInLayout(
      USER_WIDGETS,
      loadDashboardLayout(USER_WIDGETS.map(w => w.id)),
    );
  }

  /**
   * Gives the open dashboard the saved layout's widgets when they differ
   * from the ones it was given: widgets switched off go, widgets switched on
   * load and mount, the others move.
   */
  private followLayout(): void {
    const dashboard = this.dashboard;
    if (!dashboard) return;
    const next = this.layoutWidgets();
    if (sameWidgets(next, this.shownWidgets)) return;
    this.shownWidgets = next;
    void dashboard.setWidgets(next);
  }

  /**
   * Another tab saved the layout. An editor open here shows the layout from
   * before, so it closes; the 🧩's dot follows what is now seen; a dashboard
   * on screen follows the layout at once. A closed one is left as it is: the
   * next open reads the layout again, and one still loading checks it again
   * once mounted ({@link mountDashboard}).
   */
  private followLayoutChange(): void {
    closeLayoutEditor();
    const btn = document.querySelector<HTMLElement>('.di-status-layout-btn');
    if (btn) this.syncLayoutDot(btn);
    if (this.modal?.overlay.style.display === 'flex') this.followLayout();
  }

  syncLayoutDot(btn: HTMLElement): void {
    return userStatusLine.syncLayoutDot(btn);
  }

  toggleLayoutEditor(anchor: HTMLElement): void {
    return userStatusLine.toggleLayoutEditor(this, anchor);
  }

  showSyncSettingsPopover(target: HTMLElement, byKeyboard = false) {
    return userSyncSettings.showSyncSettingsPopover(this, target, byKeyboard);
  }

  /**
   * Toggles the visibility of the modal.
   * @param {boolean} show True to show, false to hide.
   */
  toggleModal(show: boolean) {
    if (!this.modal) return;
    // The theme and the day's seasonal backdrop, as of this open.
    if (show) {
      applyDashboardTheme(
        this.settings,
        this.modal.isOpen() ? undefined : 'danbooru-grass-modal-window',
      );
    }
    this.modal.toggle(show);
    if (show) {
      // Fire-and-forget: dashboard render should not block the open animation.
      void this.renderDashboard();
    }
  }

  /**
   * Draws `widgets` (the viewer's layout of `USER_WIDGETS`) under the header
   * and the footer after them. Every widget reads the open's resources, loaded
   * before this, and gets the open's manager, the one the resources read the
   * rows with: it holds their one scan (T-501) and drops it when the catch-up
   * or a backfill changes them.
   *
   * The fields backfill (T-403) belongs to the dashboard: the scatter plot
   * starts it and shows its progress; without one (hidden, locked or with
   * no points) it starts once every widget is mounted, and the header's
   * line shows its progress.
   *
   * Returns the dashboard's lifetime, for what the app schedules after paint.
   */
  private async mountDashboard(
    content: HTMLElement,
    open: UserDashboardOpen,
    nsfw: NsfwBus,
    totalUploads: number,
    widgets: readonly UserWidgetDef[],
  ): Promise<WidgetLifetime> {
    const {resources, dataManager} = open;
    const user = this.context.targetUser;
    const dashboardDiv = document.createElement('div');
    content.appendChild(dashboardDiv);

    const lifetime = createWidgetLifetime();
    const backfill = resources.value('needsBackfill')
      ? createDashboardBackfill(onProgress =>
          dataManager.backfillPostMetadata(user, onProgress),
        )
      : null;
    const ctx: UserWidgetContext = {
      signal: lifetime.signal,
      listen: lifetime.listen,
      totalUploads,
      user,
      resource: key => resources.value(key),
      dataManager,
      db: this.db,
      nsfwEnabled: () => nsfw.enabled,
      backfill,
    };
    const {dashboard, mounted} = mountWidgets(
      dashboardDiv,
      widgets,
      ctx,
      lifetime,
      {
        span: widgetSpan,
        prepare: def => prepareShownWidget(resources, def, lifetime.signal),
      },
    );
    this.dashboard = dashboard;
    this.shownWidgets = widgets;
    // Another tab may have saved a layout while this open loaded.
    this.followLayout();
    nsfw.apply = () => dashboard.applyNsfw(nsfw.enabled);
    await mounted;

    if (backfill && !backfill.started) {
      // No scatter plot to show it: the header's line does.
      const run: BackfillRun = onProgress =>
        backfill.run(onProgress).catch((e: unknown) => {
          log.warn('Fields backfill failed', {error: e});
          throw e;
        });
      const line = content.querySelector<HTMLElement>('.di-dash-backfill');
      void (line
        ? showBackfillStatus(line, run)
        : run(() => {}).catch(() => {}));
    }
    dashboardDiv.insertAdjacentHTML('beforeend', dashboardFooterHtml());
    return lifetime;
  }

  quickSyncOrSayWhy(content: HTMLElement, retry: () => void): Promise<boolean> {
    return userSyncViews.quickSyncOrSayWhy(this, content, retry);
  }

  /**
   * Renders the main dashboard content inside the modal.
   * Handles sync checks, header controls, and widget initialization.
   * @return {Promise<void>}
   */
  async renderDashboard() {
    if (this.isRendering) return;
    this.isRendering = true;
    // The previous open's widgets let go of their listeners (and the
    // scatter of its popover on <body>) before this one replaces them.
    this.dashboard?.destroy();
    this.dashboard = null;
    closeLayoutEditor();

    const perfMeta = {
      path: 'unknown' as 'quickSync' | 'syncSkipped' | 'resumeSync' | 'unknown',
      preTotal: 0,
    };
    perfLogger.start('dbi:render:total');

    try {
      const content = document.getElementById(`${this.modalId}-content`);
      if (!content) return;

      const retry = () => void this.renderDashboard();

      // Show Loading State Immediately. The returned callback is the
      // live updater for the spinner's headline + detail lines — wired
      // into the resource load below so the user sees real phases as
      // they happen instead of a static "Analyzing contributions" line.
      let reportProgress = paintLoadingSpinner(content);

      // Pre-check (local sync stats + remote total) drives the path decision
      // below. Quick-sync is taken when total posts ≤ MAX_OPTIMIZED_POSTS and
      // the local DB is incomplete.
      const {preStats, preTotal} = await runPreCheck(
        this.dataManager,
        this.context.targetUser,
      );
      perfMeta.preTotal = preTotal;

      // Zero-upload user: short-circuit before the resource load. Several
      // distribution fetchers (random, hair, fav-copyright) hit
      // /posts/random.json which 404s on a user with no posts.
      if (preTotal === 0 && preStats.count === 0) {
        perfMeta.path = 'syncSkipped';
        this.isFullySynced = true;
        renderZeroUploadsView(content, this.context.targetUser);
        return;
      }

      let didQuickSync = false;
      if (needsQuickSync(preStats.count, preTotal)) {
        perfMeta.path = 'quickSync';
        didQuickSync = true;
        if (!(await this.quickSyncOrSayWhy(content, retry))) return;
        this.isFullySynced = true;
        // A sync ran → force deferred distributions to revalidate (see below).
        this.syncJustRan = true;
        void this.updateHeaderStatus();
        // Restore the generic "Generating Report..." spinner before heavy
        // data fetch. The Quick Sync inner UI replaced the DOM, so capture
        // a fresh updater for the post-sync resource load.
        reportProgress = paintLoadingSpinner(content);
      } else {
        perfMeta.path = 'syncSkipped';
      }

      // Resume gate, decided from the pre-check alone. It used to run after
      // the data load, so a user left short by a failed sync sat through
      // the whole count load before the "Data Synchronization
      // Required" view replaced it. Quick Sync just rewrote the DB, so its
      // pre-check numbers are stale — that path keeps the post-fetch check.
      const threshold = this.settings.getSyncThreshold();
      if (
        !didQuickSync &&
        needsResumeSync(preStats.count, preTotal, threshold)
      ) {
        perfMeta.path = 'resumeSync';
        showResumeSyncGate(content, preStats, preTotal, this);
        return;
      }

      // The pre-check's values, unless a Quick Sync has changed them since.
      const prefetched = didQuickSync
        ? undefined
        : {syncStats: preStats, totalCount: preTotal};
      // Consume the sync flag (set by performPartialSync / quickSync branch /
      // Resume-Sync button). When a sync ran, force the deferred distributions
      // to revalidate post-paint so their per-tag counts converge to fresh
      // regardless of the count-cache TTL.
      const forceDistRevalidate = this.syncJustRan;
      this.syncJustRan = false;
      const user = this.context.targetUser;
      const open = this.dataService.open(user, {
        prefetched,
        forceDistRevalidate,
        report: reportProgress,
      });
      const {resources} = open;
      // The viewer's layout, read once for this open: the widgets it shows,
      // in its order. Nothing saved is the default order, every widget on.
      const widgets = this.layoutWidgets();
      // What the dashboard and its widgets need, traced resource by resource
      // (the spinner counts them). A failure is logged with what asked for it
      // and what was still loading; the window then says so and can retry.
      const loaded = await perfLogger.wrap('dbi:net:fetchData:total', () =>
        loadDashboardResources(resources, widgets, preTotal),
      );
      if (!loaded) {
        renderFailedView(
          content,
          'Could not load the report',
          retry,
          ' What was already synced is kept.',
        );
        return;
      }
      const stats = resources.value('syncStats');
      const total = resources.value('total');

      // 1. Header (title + NSFW toggle + reset btn + stale-data bubble).
      // NSFW state lives in a shared bus so the header can flip `enabled`
      // and the widget bundle (rendered below) can register the fan-out
      // `apply` callback.
      const nsfw: NsfwBus = {enabled: getNsfwEnabled(), apply: null};
      const header = buildDashboardHeader(user, this, nsfw);
      content.appendChild(header);

      // Now clear content and append new data
      content.innerHTML = '';
      content.appendChild(header);

      // Condition: Show Dashboard if Synced OR if we have data and total is
      // unknown. Only reachable as a resume case after Quick Sync (the
      // no-sync path was gated before the load).
      if (needsResumeSync(stats.count, total, threshold)) {
        renderResumeSyncView(content, stats, total, this);
        return; // Stop here, don't render dashboard
      }

      // --- VIEW 2: DASHBOARD (REPORT) ---
      // Show Header Controls
      const headerControls = header.querySelector(
        '#analytics-header-controls',
      ) as HTMLElement;
      if (headerControls) headerControls.style.display = 'flex';

      const lifetime = await this.mountDashboard(
        content,
        open,
        nsfw,
        preTotal,
        widgets,
      );

      // Update header status (ensure it's green if ready)
      void this.updateHeaderStatus();

      schedulePostPaint(open, user, lifetime.signal, forceDistRevalidate);
    } finally {
      perfLogger.end('dbi:render:total', perfMeta);
      this.isRendering = false;
    }
  }
}
