import {CONFIG} from '../config';
import {siteDayLinkHtml} from '../ui/seasonal-backdrop';
import {
  applyDashboardTheme,
  bindDashboardThemeChoice,
  resolveEffectiveDashboardTheme,
} from '../ui/theme-palette';
import {AnalyticsDataManager} from '../core/analytics-data-manager';
import {GrassLoadGate} from '../core/grass-load-gate';
import {
  loadDashboardLayout,
  saveDashboardLayout,
  watchDashboardLayout,
} from '../core/dashboard-layout';
import {type BackfillRun, showBackfillStatus} from '../ui/backfill-status';
import {
  closeLayoutEditor,
  type LayoutEditorState,
  toggleLayoutEditor,
} from '../ui/dashboard-layout-editor';
import type {RateLimitedFetch} from '../core/rate-limiter';
import {
  SettingsManager,
  getNsfwEnabled,
  setNsfwEnabled,
  getCountCacheTtlMin,
  setCountCacheTtlMin,
} from '../core/settings';
import {perfLogger} from '../core/perf-logger';
import {
  UserAnalyticsDataService,
  buildRecentSummaryInput,
  type UserDashboardOpen,
  type UserResources,
} from './user-analytics-data';
import {ResourceLoadError, type ResourceStore} from './dashboard-resources';
import {buildProfileSummary} from '../core/profile-summary';
import type {ProgressState, ReportProgress} from './progress-tracker';
import {escapeHtml, getLevelClass, localDateString} from '../utils';
import {
  createWidgetLifetime,
  isWidgetLocked,
  mountWidgets,
  sameWidgets,
  widgetsInLayout,
  type MountedDashboard,
  type WidgetLifetime,
} from './dashboard-widget';
import {USER_WIDGETS} from './user-widgets/registry';
import {PREVIEW_HEIGHTS} from './user-widgets/shared/previews/heights';
import {
  createDashboardBackfill,
  type UserWidgetContext,
  type UserWidgetDef,
} from './user-widgets/shared/context';
import {dashboardFooterHtml} from '../ui/dashboard-footer';
import {createModal, type ModalHandle} from '../ui/modal';
import {
  applyPopoverChrome,
  placePopoverBeside,
  createClickOutsideHandler,
  DASHBOARD_THEME_SELECT_HTML,
  countRefreshSettingHtml,
  numberSettingHtml,
  PREVIEW_OPEN_SELECT_HTML,
  settingsGroupHtml,
} from '../ui/popover-utils';
import type {ProfileCardHeader} from '../ui/profile-card-view';
import {
  createDashboardPreviewPopover,
  RECENT_POSTS_LIMIT,
  ACTIVITY_SEGMENT_LIMIT,
  type PreviewLoading,
} from '../ui/dashboard-preview-popover';
import {showStatusNote, type StatusNote} from '../ui/status-note';
import {
  activityTypeIndexUrl,
  suspiciousPostsUrl,
} from '../core/dashboard-preview';
import {createLogger} from '../core/logger';
import {isTouchDevice} from '../ui/two-step-tap';
import {showToast} from '../ui/toast';
import {markUpdateOn, updateNoticeGroup} from '../ui/update-notice';
import {actAsButton} from '../ui/keyboard-button';
import type {Database} from '../core/database';
import type {ProfileContext} from '../core/profile-context';
import type {PreviewOpenMode, SyncOutcome, TargetUser} from '../types';

/** Turns of the preview popover's requests (`RequestGroup`). */
const PREVIEW_TURN = {main: 0, feed: 1, closed: 2};

const log = createLogger('UserAnalytics');

/**
 * How long Grass must have been loading before the report button shows as
 * waiting (G-7). A cached graph paints well within it, so opening a profile
 * does not flash the lock; a click is refused during it all the same.
 */
const GRASS_LOCK_DELAY_MS = 400;
/** Class on the report button while it waits for Grass. */
const GRASS_LOCK_CLASS = 'di-grass-locked';
const GRASS_LOCK_MESSAGE =
  'The contribution graph is still loading. Try again in a moment';

/**
 * How long the pointer must rest on 📊 before the preview popover starts to
 * load (a desktop set to open it by a hover). Every move over the icon
 * restarts the wait, so a pointer crossing it on the way elsewhere opens
 * nothing and fetches nothing.
 */
const PREVIEW_HOVER_REST_MS = 400;

/** What 📊 says of itself where no popover opens under the mouse. */
const REPORT_BUTTON_TITLE = 'Open Analytics Report';

/** ProfileContext with a guaranteed non-null targetUser (post-validation). */
type ValidatedProfileContext = ProfileContext & {
  targetUser: NonNullable<ProfileContext['targetUser']>;
};

// ---------------------------------------------------------------------------
// renderDashboard sub-functions. Module-private — broken out from the class
// so each phase of the render pipeline has a clear name and is independently
// testable. The class method still owns orchestration (re-entry guard,
// perfLogger total span, the isRendering flag, branch sequencing).
// ---------------------------------------------------------------------------

/**
 * Paints the "Generating Report..." spinner card into the modal content.
 * Returns a `ReportProgress` callback so the orchestrator (or just a
 * caller that knows what's happening) can swap the headline/detail text
 * as work progresses. The returned callback is a no-op if the spinner
 * DOM has been replaced (e.g. by the mounted widgets) — that's the
 * usual "fetch settled, dashboard rendered" race and is safe.
 */
function paintLoadingSpinner(content: HTMLElement): ReportProgress {
  content.innerHTML = `
        <div id="analytics-loading-report" class="di-dash-center-view">
           <div class="di-spinner"></div>
           <div id="analytics-loading-label" class="di-dash-center-label">Generating Report...</div>
           <div id="analytics-loading-detail" class="di-dash-center-detail di-dash-center-detail--tall">Analyzing contributions and trends</div>
        </div>
      `;
  return (state: ProgressState) => {
    const labelEl = document.getElementById('analytics-loading-label');
    const detailEl = document.getElementById('analytics-loading-detail');
    if (labelEl) labelEl.textContent = state.label;
    if (detailEl) detailEl.textContent = state.detail ?? '';
  };
}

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
 * Zero-uploads view — renders the header + 📭 empty-state message + footer.
 * Hit when `preTotal === 0 && preStats.count === 0`. The full dashboard
 * render is skipped (several distribution fetchers hit /posts/random.json
 * which 404s on a user with no posts).
 */
function renderZeroUploadsView(
  content: HTMLElement,
  user: ValidatedProfileContext['targetUser'],
): void {
  content.innerHTML = '';
  const header = document.createElement('div');
  header.classList.add('di-dash-zero-header');
  header.innerHTML = `
          <h2 class="di-dash-title">Analytics Dashboard</h2>
          <p class="di-dash-subtitle">Detailed statistics and history for <span class="${getLevelClass(user.level_string)}">${escapeHtml(user.name)}</span></p>
        `;
  content.appendChild(header);

  const empty = document.createElement('div');
  empty.classList.add('di-dash-empty');
  empty.innerHTML = `
          <div class="di-dash-emoji">📭</div>
          <h3 class="di-dash-view-title">No uploads to analyze</h3>
          <p>This user has not uploaded any posts yet, so there is nothing to report.</p>
        `;
  content.appendChild(empty);
  content.insertAdjacentHTML('beforeend', dashboardFooterHtml());
}

/**
 * What stands in the window when the report could not be drawn: what failed
 * and a button that tries again.
 */
function renderFailedView(
  content: HTMLElement,
  title: string,
  retry: () => void,
  note = '',
): void {
  content.innerHTML = `
          <div class="di-dash-header"><div>
            <h2 class="di-dash-title">Analytics Dashboard</h2>
          </div></div>
          <div class="di-dash-empty" role="alert">
            <div class="di-dash-emoji">⚠️</div>
            <h3 class="di-dash-view-title">${title}</h3>
            <p>Danbooru did not answer, or refused a request.${note}</p>
            <button type="button" class="di-dash-start-btn di-dash-retry">Try again</button>
          </div>
        `;
  content.querySelector('button')?.addEventListener('click', retry);
}

/** A small account whose posts are not all stored: fetched in one go. */
function needsQuickSync(stored: number, total: number): boolean {
  return total > 0 && total <= CONFIG.MAX_OPTIMIZED_POSTS && stored < total;
}

/** The day of the user's last complete sync on this browser. */
function lastSyncDay(userId: string | null | undefined): string {
  const at = localStorage.getItem(`danbooru_grass_last_sync_${userId}`);
  return at ? localDateString(new Date(at)) : 'never';
}

/**
 * Surface a partial sync. A worker that exhausts its retries stops quietly, so
 * the sync resolves normally with only some pages committed and the UI would
 * otherwise paint a full-success state over partial data. The committed rows
 * are prefix-consistent, so the next open resumes from where this one stopped
 * — the user just needs to know the report isn't complete yet (audit M-2).
 *
 * A run that never started (another tab holds the global sync lock) also
 * reports `complete: false`, but nothing was fetched and nothing changed —
 * telling the user "some posts could not be fetched" would be plainly untrue.
 */
function warnIfSyncIncomplete(outcome: SyncOutcome): void {
  if (outcome.elsewhere) {
    showToast({
      type: 'warn',
      message:
        'Another tab is fetching this user’s posts. Open the report again when it is done.',
    });
    return;
  }
  if (!outcome.started || outcome.complete) return;
  showToast({
    type: 'warn',
    message:
      'Sync incomplete — some posts could not be fetched. It will resume next time you open the report.',
  });
}

/**
 * Fire SWR-revalidate starters as detached microtasks so they don't block
 * the visible render. setTimeout(0) yields to the browser once — enough
 * for paint to commit before the API requests go out. Failures are
 * logged at WARN since the cached value is still on screen.
 */
function scheduleRevalidateAll(
  starters: Array<[string, (() => Promise<unknown>) | undefined]>,
): void {
  for (const [name, starter] of starters) {
    if (!starter) continue;
    setTimeout(() => {
      starter().catch((e: unknown) => {
        log.warn(`SWR revalidate failed for ${name}`, {error: e});
      });
    }, 0);
  }
}

/**
 * After paint: brings the local rows up to date with the posts changed on
 * Danbooru (T-407), then recounts the pies counted from them and live-patches
 * the open dashboard (`DanbooruInsights:DataUpdated`, as the SWR revalidates
 * do). Within the count TTL, or before the rows hold fields version 2, it
 * sends nothing. The recount only runs while the pies are counted locally —
 * otherwise a forced refresh would mean dozens of counts.
 */
function scheduleChangeCatchUp(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  resources: ResourceStore<UserResources>,
): void {
  setTimeout(() => {
    void (async () => {
      try {
        const {changed} = await dataManager.catchUpChanges(user);
        if (changed === 0) return;
        const uploaderId = parseInt(user.id || '0');
        if (!(await dataManager.getLocalDistributions(uploaderId))) return;
        // Only what this open built: a pie or a card that is not drawn has
        // nothing to patch, and its next open counts afresh.
        const recount: Array<
          [UserResourceKeyOf, string, () => Promise<unknown>]
        > = [
          [
            'status',
            'status_dist',
            () => dataManager.getStatusDistribution(user, null, true),
          ],
          [
            'rating',
            'rating_dist',
            () => dataManager.getRatingDistribution(user, null, true),
          ],
          [
            'character',
            'character_dist',
            () => dataManager.getCharacterDistribution(user, true),
          ],
          [
            'copyright',
            'copyright_dist',
            () => dataManager.getCopyrightDistribution(user, true),
          ],
        ];
        const patch = (contentType: string, data: unknown) =>
          window.dispatchEvent(
            new CustomEvent('DanbooruInsights:DataUpdated', {
              detail: {contentType, data},
            }),
          );
        for (const [key, contentType, run] of recount) {
          if (resources.peek(key) === undefined) continue;
          patch(contentType, await run());
        }
        if (resources.peek('pieTabs') === undefined) return;
        const tabs = await dataManager.prepareLocalPieTabs(user);
        if (!tabs) return;
        patch('artist_dist', tabs.artist);
        patch('source_dist', tabs.source);
      } catch (e: unknown) {
        log.warn('Change catch-up failed', {error: e});
      }
    })();
  }, 0);
}

type UserResourceKeyOf = keyof UserResources & string;

/**
 * Asks for what the dashboard and every widget it will draw need — a locked
 * widget is not drawn and needs nothing — and waits for it.
 * False when some failed: each failure is logged where it happened, the
 * load as a whole with its trace (`dashboard-resources.ts`).
 */
async function loadDashboardResources(
  resources: ResourceStore<UserResources>,
  widgets: readonly UserWidgetDef[],
  totalUploads: number,
): Promise<boolean> {
  const requests: Array<[string, readonly UserResourceKeyOf[]]> = [
    ['dashboard', ['syncStats', 'total', 'needsBackfill']],
    ...widgets
      .filter(w => !isWidgetLocked(w, totalUploads))
      .map((w): [string, readonly UserResourceKeyOf[]] => [w.id, w.needs]),
  ];
  try {
    await resources.load(requests);
    return true;
  } catch (e: unknown) {
    if (e instanceof ResourceLoadError) return false;
    throw e;
  }
}

type Starter = (() => Promise<unknown>) | undefined;

/**
 * The post-paint revalidates of the resources this open built: the pie's
 * (status, rating and the heavy distributions, by piestats key) and the rest.
 * A resource that was not built has none, so a widget that is not drawn
 * costs nothing after paint either.
 */
function builtRevalidators(resources: ResourceStore<UserResources>): {
  pie: Array<[string, Starter]>;
  other: Array<[string, Starter]>;
} {
  return {
    pie: [
      ['status_dist', resources.peek('status')?.startRevalidate],
      ['rating_dist', resources.peek('rating')?.startRevalidate],
      ['copyright_dist', resources.peek('copyright')?.startRevalidate],
      ['character_dist', resources.peek('character')?.startRevalidate],
      ...(resources.peek('pieTabs')?.revalidators ?? []),
    ],
    other: [
      ['topPosts', resources.peek('topPosts')?.startRevalidate],
      ['recentPopular', resources.peek('recentPopular')?.startRevalidate],
      ['milestones1k', resources.peek('milestones1k')?.startRevalidate],
      ['levelChanges', resources.peek('levelChanges')?.startRevalidate],
      ['tagCloudGeneral', resources.peek('tagCloud')?.startRevalidate],
    ],
  };
}

/** Names of the revalidates `resources` can start now. */
function startableRevalidates(
  resources: ResourceStore<UserResources>,
): Set<string> {
  const {pie, other} = builtRevalidators(resources);
  return new Set(
    [...pie, ...other].filter(([, start]) => start).map(([name]) => name),
  );
}

/**
 * Loads what a widget shown on the open dashboard needs (the layout editor
 * turned it on), then schedules the revalidates of the resources that load
 * built, as the first paint does for the rest: the pie's visible tab now and
 * its other tabs when opened, the others at once.
 */
async function prepareShownWidget(
  resources: ResourceStore<UserResources>,
  def: UserWidgetDef,
  signal: AbortSignal,
): Promise<void> {
  const before = startableRevalidates(resources);
  await resources.load([[def.id, def.needs]]);
  const isNew = ([name, start]: [string, Starter]) =>
    start !== undefined && !before.has(name);
  const {pie, other} = builtRevalidators(resources);
  const newPie = pie.filter(isNew);
  if (newPie.length > 0) {
    schedulePieRevalidate(newPie, 'copyright_dist', signal);
  }
  scheduleRevalidateAll(other.filter(isNew));
}

/**
 * What runs once the dashboard is painted: the SWR revalidates of the
 * resources this open built, the change catch-up and, after a sync, the
 * other users' stale rows.
 */
function schedulePostPaint(
  open: UserDashboardOpen,
  user: TargetUser,
  signal: AbortSignal,
  syncJustRan: boolean,
): void {
  // Fire SWR revalidations only now that the dashboard is painted — the
  // cached values are already on screen, so this no longer blocks
  // render.total. Starters are undefined when the cache was within TTL
  // (nothing to do) or the resource was not built, so a fresh open costs
  // nothing here.
  //
  // Pie-relevant distributions go through schedulePieRevalidate: only the
  // visible (copyright) tab revalidates on open; the rest revalidate lazily
  // when the user switches to them. When a revalidate returns changed data
  // it dispatches DataUpdated and the open pie live-patches that tab's
  // proportions/counts/thumbs in place (no reopen needed — audit R2).
  const revalidators = builtRevalidators(open.resources);
  schedulePieRevalidate(
    revalidators.pie,
    // The pie opens on the copyright tab (renderPieWidget's default), so
    // it is the only tab converged eagerly.
    'copyright_dist',
    signal,
  );
  // The rest only warm piestats for the next open (top/recent posts,
  // milestones, level history render from their own widgets; the tag cloud
  // widget refreshes on tab switch).
  scheduleRevalidateAll(revalidators.other);
  // Changed posts since the last catch-up, then the local pies (T-407).
  // On this open's manager: the rows it changes must drop that
  // manager's scan of them (T-501), which the pies here read.
  scheduleChangeCatchUp(open.dataManager, user, open.resources);
  // After a sync: other users' stale rows, now that this is painted.
  if (syncJustRan) {
    scheduleStaleCleanup(open.dataManager, user);
  }
}

/**
 * Other users' stale rows (`cleanupStaleData`) after a sync, once its
 * dashboard is painted (T-503). Inside the sync it held the dashboard back
 * while it deleted, seconds for a large user.
 */
function scheduleStaleCleanup(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
): void {
  if (!user.id) return;
  const currentId = user.id;
  setTimeout(() => {
    void dataManager.cleanupStaleData(currentId);
  }, 0);
}

/**
 * Like scheduleRevalidateAll but for pie-relevant distributions. Each entry is
 * `[cacheKey, starter]`; when a starter resolves with data that differs from
 * what was painted (non-null), it dispatches DanbooruInsights:DataUpdated so
 * the open pie live-patches that tab's proportions/counts/thumbs — no reopen
 * needed (audit R2 follow-up). `null` (unchanged) or an absent starter (cache
 * within TTL) dispatch nothing, so a fresh open costs no repaint.
 *
 * Only the visible tab (`priorityCacheKey`) revalidates on open. Most of the
 * eleven heavy distributions fetch N per-tag counts each on the shared
 * limiter, so firing them all on every post-sync open floods the queue (~250
 * calls for a 46k-post user) to converge tabs the user may never open.
 * Instead each non-priority starter is registered *lazily*: the pie dispatches
 * `PieTabActivated` on a tab switch and we revalidate that tab then — once,
 * with its "Updating…" badge. A tab that is never viewed never revalidates.
 * The lazy listener lives as long as the dashboard (`signal`).
 *
 * Exported for the eager/lazy split's regression tests.
 */
export function schedulePieRevalidate(
  entries: Array<[string, (() => Promise<unknown>) | undefined]>,
  priorityCacheKey: string,
  signal: AbortSignal,
): void {
  const fire = (cacheKey: string, starter: () => Promise<unknown>) => {
    // Announce refresh start/end so the pie can show an "Updating…" badge on
    // the current tab (a briefly-stale cached count then reads as pending, not
    // final). Fires regardless of whether the data actually changed.
    const setRefreshing = (active: boolean) =>
      window.dispatchEvent(
        new CustomEvent('DanbooruInsights:PieTabRefreshing', {
          detail: {contentType: cacheKey, active},
        }),
      );
    setRefreshing(true);
    return starter()
      .then(fresh => {
        // Starter resolves with fresh data only when it differs from what
        // was painted; null means unchanged → nothing to repaint.
        if (fresh === null) return;
        window.dispatchEvent(
          new CustomEvent('DanbooruInsights:DataUpdated', {
            detail: {contentType: cacheKey, data: fresh},
          }),
        );
      })
      .catch((e: unknown) => {
        log.warn(`Pie revalidate failed for ${cacheKey}`, {error: e});
      })
      .finally(() => setRefreshing(false));
  };

  // Register the non-priority starters as lazy: fired once, when the pie
  // reports the user switched to that tab. `undefined` starters (cache within
  // TTL, nothing to do) are skipped so switching to an already-fresh tab is a
  // no-op.
  const pending = new Map<string, () => Promise<unknown>>();
  for (const [cacheKey, starter] of entries) {
    if (!starter || cacheKey === priorityCacheKey) continue;
    pending.set(cacheKey, starter);
  }
  const listener = (e: Event) => {
    const detail = (e as CustomEvent).detail as
      | {contentType?: string}
      | undefined;
    const cacheKey = detail?.contentType;
    if (!cacheKey) return;
    const starter = pending.get(cacheKey);
    if (!starter) return; // already fired, or was within TTL — nothing to do
    pending.delete(cacheKey);
    void fire(cacheKey, starter);
  };
  // Goes with the dashboard: the next open's pie has its own starters.
  window.addEventListener('DanbooruInsights:PieTabActivated', listener, {
    signal,
  });

  // Fire only the *visible* tab's revalidate on open. The pie shows one tab at
  // a time; converging just the tab the user is looking at (default: copyright)
  // keeps the post-paint burst to that one distribution instead of all of them.
  setTimeout(() => {
    const priority = entries.find(
      ([k, s]) => k === priorityCacheKey && s !== undefined,
    );
    if (priority && priority[1]) void fire(priority[0], priority[1]);
  }, 0);
}

/**
 * Mutable NSFW bridge between the header (which owns the toggle UI) and
 * the mounted widgets. The header writes `enabled`; renderDashboard sets
 * `apply` to pass the change on to every widget mounted so far.
 */
interface NsfwBus {
  enabled: boolean;
  apply: (() => Promise<void>) | null;
}

/**
 * Builds the dashboard header (title block, NSFW checkbox, full-reset
 * button, stale-data bubble). The deferred (setTimeout 0) wiring stays
 * inside this helper so the closure captures `nsfw` and `app` directly.
 *
 * Returns the header element. Caller is responsible for appending it to
 * the modal content host — the original function appends, clears content,
 * then re-appends; we keep that double-append pattern in the caller so
 * the diff stays minimal.
 */
function buildDashboardHeader(
  user: ValidatedProfileContext['targetUser'],
  app: UserAnalyticsApp,
  nsfw: NsfwBus,
): HTMLElement {
  const header = document.createElement('div');
  header.classList.add('di-dash-header');
  header.innerHTML = `
      <div>
         <h2 class="di-dash-title">Analytics Dashboard</h2>
         <p class="di-dash-subtitle">Detailed statistics and history for <span class="${getLevelClass(user.level_string)}">${escapeHtml(user.name)}</span></p>
         <p class="di-dash-backfill" role="status" hidden></p>
      </div>
      ${siteDayLinkHtml()}
       <div id="analytics-header-controls" class="di-dash-header-controls" style="display:none;">
         <label class="di-dash-nsfw-label">
            <input type="checkbox" id="user-analytics-nsfw-toggle" class="di-dash-nsfw-checkbox" ${nsfw.enabled ? 'checked' : ''}>
            Enable NSFW
         </label>
          <button id="analytics-reset-btn" class="di-dash-reset-btn" title="Full Reset (Delete All Data)" style="
             background: none;
             border: 1px solid var(--di-border-light, #eee);
          ">🗑️</button>
       </div>
    `;
  const dBtn = header.querySelector('#analytics-reset-btn') as HTMLElement;

  // Defer event wiring by one tick — original code did the same so the
  // header is in the DOM by the time the handlers attach. Functionally
  // equivalent to wiring synchronously (querySelector works on detached
  // subtrees too), but keeping the cadence preserves the deferred stale-
  // data bubble which relies on the reset button being in DOM for the
  // `dBtn.parentNode` offset-anchor trick.
  setTimeout(() => {
    const nsfwToggle = header.querySelector(
      '#user-analytics-nsfw-toggle',
    ) as HTMLInputElement;
    if (nsfwToggle) {
      nsfwToggle.onchange = e => {
        nsfw.enabled = (e.target as HTMLInputElement).checked;
        setNsfwEnabled(nsfw.enabled);
        // Pass the change on to the mounted widgets (renderDashboard sets
        // the callback before it mounts them).
        if (nsfw.apply) void nsfw.apply();
      };
    }

    if (dBtn) {
      dBtn.onclick = async () => {
        if (
          confirm(
            '⚠ FULL RESET WARNING ⚠\n\nThis will DELETE all local analytics data for this user and require a full re-sync.\n\nContinue?',
          )
        ) {
          const label = dBtn.innerHTML;
          dBtn.innerHTML = '⌛';
          if (!(await app.dataManager.clearUserData(app.context.targetUser))) {
            dBtn.innerHTML = label;
            showToast({
              type: 'warn',
              message:
                'This user’s posts are being fetched right now. Reset again when that is done.',
            });
            return;
          }
          showToast({type: 'success', message: 'Data cleared.'});
          app.toggleModal(false);
        }
      };
      dBtn.onmouseover = () => {
        dBtn.style.background = '#ffeef0';
        dBtn.style.borderColor = '#d73a49';
      };
      dBtn.onmouseout = () => {
        dBtn.style.background = 'none';
        dBtn.style.borderColor = 'var(--di-border-light, #eee)';
      };
    }

    // Stale Data Check (last sync older than FULL_REFRESH_HINT_DAYS) — shows
    // a transient yellow bubble anchored above the reset button, auto-removed
    // after 10s. Bumped 7d → 30d in v9.7.2: partial syncs now keep counts /
    // popular posts / milestones fresh, so this only nudges users whose
    // older-post metadata may have drifted (a low-urgency, monthly cadence).
    const lastSyncKey = `danbooru_grass_last_sync_${app.context.targetUser.id}`;
    const lastSyncStr = localStorage.getItem(lastSyncKey);
    if (lastSyncStr) {
      const lastSyncDate = new Date(lastSyncStr);
      const now = new Date();
      const diffTime = Math.abs(now.getTime() - lastSyncDate.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays > CONFIG.FULL_REFRESH_HINT_DAYS && dBtn) {
        const bubble = document.createElement('div');
        bubble.innerHTML = 'Full data refresh recommended';
        bubble.classList.add('di-dash-stale-bubble');

        const arrow = document.createElement('div');
        arrow.classList.add('di-dash-stale-arrow');
        bubble.appendChild(arrow);

        (dBtn.parentNode as HTMLElement).style.position = 'relative';
        dBtn.parentNode?.appendChild(bubble);

        setTimeout(() => {
          if (bubble.parentNode) bubble.parentNode.removeChild(bubble);
        }, 10000);
      }
    }
  }, 0);

  return header;
}

/**
 * Sync progress colour while the shared rate limiter is paused by a 429:
 * the sync is waiting, not stuck or failing. Same amber as the preview
 * popover's mintag label — a milder warning than red, readable on light
 * and dark themes.
 */
const RATE_LIMIT_WAIT_COLOR = '#e8950c';
/** The status line's colours, on Danbooru's own page (see styles.ts). Red is
 *  for a sync that failed or stopped short, not for one that is running or
 *  has not been made yet. */
const STATUS_OK = 'var(--di-status-ok, #006e19)';
const STATUS_DUE = 'var(--di-status-due, #8d4f00)';
const STATUS_BUSY = 'var(--di-status-busy, #005ac3)';
const STATUS_ERROR = 'var(--di-status-error, #c00004)';
/** Normal colour of the Resume Sync progress bar. */
const SYNC_BAR_COLOR = '#2da44e';

/**
 * Tint the Resume Sync progress bar amber while requests are paused by a
 * 429, back to green when they resume. Polls every 500 ms (pauses do not
 * emit progress events) and stops on its own once the sync ends or the bar
 * leaves the DOM.
 */
function tintBarWhileRateLimited(
  bar: HTMLElement,
  app: UserAnalyticsApp,
): void {
  const timer = setInterval(() => {
    if (!bar.isConnected || !AnalyticsDataManager.isGlobalSyncing) {
      clearInterval(timer);
      bar.style.background = SYNC_BAR_COLOR;
      return;
    }
    bar.style.background =
      app.rateLimiter.backoffRemainingMs() > 0
        ? RATE_LIMIT_WAIT_COLOR
        : SYNC_BAR_COLOR;
  }, 500);
}

/**
 * The least slack, in uploads, before the dashboard insists on a resume sync:
 * a sync that ended a few posts short of Danbooru's count still opens.
 */
const RESUME_SYNC_TOLERANCE = 10;

/**
 * Whether the local DB is too far behind the remote total to paint the
 * dashboard. `threshold` is the viewer's "Open without syncing", which goes
 * before the least slack when it is more. `total === 0 && count === 0`
 * (nothing known at all) also lands here; the zero-uploads view normally
 * catches a real zero-upload user first.
 */
function needsResumeSync(
  count: number,
  total: number,
  threshold: number,
): boolean {
  const slack = Math.max(RESUME_SYNC_TOLERANCE, threshold);
  // With nothing stored there is no report to open, whatever the threshold.
  return (
    (total > 0 && (count === 0 || count < total - slack)) ||
    (total === 0 && count === 0)
  );
}

/**
 * Paint the dashboard header followed by the resume-sync view, replacing
 * whatever spinner `content` currently holds.
 */
function showResumeSyncGate(
  content: HTMLElement,
  stats: {count: number},
  total: number,
  app: UserAnalyticsApp,
): void {
  const nsfw: NsfwBus = {enabled: getNsfwEnabled(), apply: null};
  const header = buildDashboardHeader(app.context.targetUser, app, nsfw);
  content.innerHTML = '';
  content.appendChild(header);
  renderResumeSyncView(content, stats, total, app);
}

/**
 * Renders the "Data Synchronization Required" view. Hit when the local DB
 * is materially behind the remote total — drives a full `syncAllPosts`
 * worker-pool run on button click, with progress mirrored from the
 * AnalyticsDataManager singleton's shared progress channel.
 *
 * The caller is responsible for early-returning after this; the function
 * does not touch the modal's other DOM nor trigger a re-render itself
 * (the click handler re-invokes `app.renderDashboard()` after sync).
 */
function renderResumeSyncView(
  content: HTMLElement,
  stats: {count: number},
  total: number,
  app: UserAnalyticsApp,
): void {
  const syncDiv = document.createElement('div');
  syncDiv.classList.add('di-dash-resume');

  let msg = `We have <strong>${stats.count.toLocaleString()}</strong> uploads synced, but the user has <strong>${total?.toLocaleString() || 'more'}</strong>.`;
  if (total === 0 && stats.count > 0)
    msg = `We have <strong>${stats.count.toLocaleString()}</strong> uploads synced. The total could not be loaded.`;
  if (stats.count === 0)
    msg = `To generate the report, we need to fetch all post metadata for <strong>${escapeHtml(app.context.targetUser.name)}</strong>.`;

  syncDiv.innerHTML = `
        <div class="di-dash-emoji">💾</div>
        <h3 class="di-dash-view-title">Data Synchronization Required</h3>
        <p>${msg}</p>
        <p class="di-dash-resume-note">
           This one-time process might take a while depending on the post count.<br>
           You can close this report and it goes on, as long as this page stays open.
        </p>
        <button id="analytics-start-sync" class="di-dash-start-btn" style="
          background-color: var(--di-link, #007bff); color: white; cursor: pointer;
          box-shadow: 0 1px 3px var(--di-shadow-light, rgba(0,0,0,0.1));
        ">${stats.count > 0 ? 'Resume Sync' : 'Start Data Fetch'}</button>

        <div id="analytics-main-progress" class="di-dash-progress" style="display:none;">
           <div class="di-dash-progress-row">
              <span>Fetching metadata...</span>
              <span id="analytics-main-percent">0%</span>
           </div>
           <div class="di-dash-main-track">
              <div id="analytics-main-bar" class="di-dash-main-bar" style="width:0%; background:${SYNC_BAR_COLOR};"></div>
           </div>
           <div id="analytics-main-count" class="di-dash-progress-count"></div>
        </div>
      `;

  content.appendChild(syncDiv);

  const btn = syncDiv.querySelector(
    '#analytics-start-sync',
  ) as HTMLButtonElement;

  // Helper: grab the four progress-bar elements freshly each time (the
  // background-sync and click handlers query them independently).
  const progressEls = () => ({
    progressDiv: syncDiv.querySelector(
      '#analytics-main-progress',
    ) as HTMLElement,
    bar: syncDiv.querySelector('#analytics-main-bar') as HTMLElement,
    percent: syncDiv.querySelector('#analytics-main-percent') as HTMLElement,
    countText: syncDiv.querySelector('#analytics-main-count') as HTMLElement,
  });

  const showProgress = (c: number, max: number) => {
    const {bar, percent, countText} = progressEls();
    const p = max > 0 ? Math.round((c / max) * 100) : 0;
    bar.style.width = `${p}%`;
    percent.textContent = max > 0 ? `${p}%` : 'Scanning...';
    countText.textContent = `${c.toLocaleString()} / ${max > 0 ? max.toLocaleString() : '?'}`;
  };

  // If a sync is already running (e.g. user opened the modal during a
  // background sync), restore the progress UI and subscribe to the global
  // broadcast so this view stays in sync.
  if (AnalyticsDataManager.isGlobalSyncing) {
    btn.innerHTML = 'Fetching in background...';
    btn.disabled = true;
    btn.style.backgroundColor = '#94d3a2'; // Light green/disabled
    btn.style.cursor = 'not-allowed';

    const {progressDiv, bar, percent, countText} = progressEls();
    progressDiv.style.display = 'block';

    const {current, total: progressTotal} = AnalyticsDataManager.syncProgress;
    if (progressTotal > 0) {
      const p = Math.round((current / progressTotal) * 100);
      bar.style.width = `${p}%`;
      percent.textContent = `${p}%`;
      countText.textContent = `${current} / ${progressTotal}`;
    }

    AnalyticsDataManager.onProgressCallback = showProgress;
    tintBarWhileRateLimited(bar, app);
  }

  btn.onclick = async () => {
    btn.innerHTML = 'Fetching...';
    btn.disabled = true;
    btn.style.opacity = '0.7';
    const {progressDiv, bar} = progressEls();
    progressDiv.style.display = 'block';

    // syncAllPosts marks the sync as running at once, so the tint loop
    // started right after it sees it.
    const pending = app.dataManager.syncAllPosts(
      app.context.targetUser,
      showProgress,
    );
    tintBarWhileRateLimited(bar, app);
    const outcome = await pending;
    warnIfSyncIncomplete(outcome);

    // A sync ran → force the deferred distributions to revalidate on
    // re-render. Skipped when the global lock turned this into a no-op.
    if (outcome.started) app.markSyncCompleted();
    void app.updateHeaderStatus();
    void app.renderDashboard();
  };
}

/**
 * Quick-sync view + execution. Replaces `content`'s spinner with a progress
 * bar, drives `dataManager.quickSyncAllPosts` to completion, then leaves
 * the caller to restore the generic "Generating Report..." spinner before
 * the heavier resource load.
 */
async function runQuickSync(
  content: HTMLElement,
  dataManager: AnalyticsDataManager,
  user: ValidatedProfileContext['targetUser'],
): Promise<void> {
  content.innerHTML = `
          <div class="di-dash-center-view">
            <div class="di-spinner"></div>
            <div class="di-dash-center-label">Syncing Data...</div>
            <div id="analytics-quick-sync-msg" class="di-dash-center-detail">Fetching posts...</div>
            <div class="di-dash-quick-track">
              <div id="analytics-quick-sync-bar" class="di-dash-quick-bar" style="width:0%;"></div>
            </div>
          </div>
        `;

  const qBar = content.querySelector(
    '#analytics-quick-sync-bar',
  ) as HTMLElement;
  const qMsg = content.querySelector(
    '#analytics-quick-sync-msg',
  ) as HTMLElement;

  await dataManager.quickSyncAllPosts(
    user,
    (c: number, t: number, msg?: string) => {
      if (qBar && t > 0) qBar.style.width = `${Math.round((c / t) * 100)}%`;
      if (qMsg && msg && msg !== 'PREPARING') qMsg.textContent = msg;
    },
  );
}

/**
 * For a line about to be rebuilt: the returned function puts the focus back
 * on the new copy of the button that had it, found by its name.
 */
function keepButtonFocus(line: HTMLElement): () => void {
  const active = document.activeElement;
  const name = line.contains(active) && active?.getAttribute('aria-label');
  return () => {
    if (!name) return;
    line
      .querySelector<HTMLElement>(`[aria-label="${name}"]`)
      ?.focus({preventScroll: true});
  };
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
  private initialStatusCheck: Promise<void> | null = null;

  /** Total upload count from the last updateHeaderStatus(); drives the
   *  ≤MAX_PREVIEW_ONLY_UPLOADS click→popover shortcut. null until first check. */
  private totalPostCount: number | null = null;

  /** Set by any sync path and consumed by the next renderDashboard. When true,
   *  the deferred pie distributions revalidate post-paint regardless of the
   *  count-cache TTL, so their per-tag counts converge to fresh after a sync
   *  (they are no longer force-refreshed on the blocking path — audit R2). */
  private syncJustRan = false;
  /** The open dashboard's widgets, destroyed when the next render starts. */
  private dashboard: MountedDashboard<UserWidgetContext, UserWidgetDef> | null =
    null;
  /** The widgets the open dashboard was last given, in order. */
  private shownWidgets: readonly UserWidgetDef[] = [];

  /** The dashboard hover/pinned preview popover, created once in
   *  injectButton(). Hoisted to an instance field so updateHeaderStatus()
   *  can put the 📋 mini-report button next to the ⚙️ gear. */
  private previewPopover: ReturnType<
    typeof createDashboardPreviewPopover
  > | null = null;

  /** The status line's ⚙ now: a rebuilt line has a new one. */
  private settingBtn: HTMLElement | null = null;
  /** The profile's 📊. */
  private reportBtn: HTMLElement | null = null;

  /** Grass's loading state; the report waits for it (G-7). */
  private readonly grassGate: GrassLoadGate;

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

  /**
   * Shows the report button as waiting while Grass loads (G-7): a dimmed
   * `di-grass-locked` button with `aria-disabled`, only once the load has
   * run past {@link GRASS_LOCK_DELAY_MS} so a cached graph does not make it
   * flicker on every profile open. The hover preview stays available.
   */
  private wireGrassLock(btn: HTMLElement): void {
    const label = btn.getAttribute('aria-label') ?? '';
    let timer: ReturnType<typeof setTimeout> | null = null;
    const show = (locked: boolean) => {
      btn.classList.toggle(GRASS_LOCK_CLASS, locked);
      if (locked) {
        btn.setAttribute('aria-disabled', 'true');
        btn.setAttribute('aria-label', `${label} (${GRASS_LOCK_MESSAGE})`);
      } else {
        btn.removeAttribute('aria-disabled');
        btn.setAttribute('aria-label', label);
      }
    };
    const onChange = (loading: boolean) => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (!loading) {
        show(false);
        return;
      }
      const wait = GRASS_LOCK_DELAY_MS - this.grassGate.loadingForMs();
      if (wait <= 0) {
        show(true);
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        if (this.grassGate.isLoading()) show(true);
      }, wait);
    };
    this.grassGate.subscribe(onChange);
    if (this.grassGate.isLoading()) onChange(true);
  }

  /**
   * While Grass loads, a report click explains instead of starting a sync.
   * @return true when the click was refused.
   */
  private refuseWhileGrassLoads(): boolean {
    if (!this.grassGate.isLoading()) return false;
    // Keyed: clicking again while it shows keeps the one toast up.
    showToast({
      type: 'info',
      message: `${GRASS_LOCK_MESSAGE}.`,
      key: 'grass-lock',
    });
    return true;
  }

  /**
   * The preview popover's own managers, their requests taking their turn by
   * what is on screen: the sections on top first, the activity strip and the
   * abandoned check after them, and, once it is closed, all of them after
   * whatever else the page asks for (a click on the 📊 used to wait behind
   * some fifteen requests of the popover it closed).
   */
  private previewManagers() {
    const main = this.rateLimiter.group(PREVIEW_TURN.main);
    const feed = this.rateLimiter.group(PREVIEW_TURN.feed);
    return {
      main: new AnalyticsDataManager(this.db, main.limiter),
      feed: new AnalyticsDataManager(this.db, feed.limiter),
      onVisibleChange: (visible: boolean) => {
        main.setPriority(visible ? PREVIEW_TURN.main : PREVIEW_TURN.closed);
        feed.setPriority(visible ? PREVIEW_TURN.feed : PREVIEW_TURN.closed);
      },
    };
  }

  /**
   * Injects the entry button next to the username.
   * Tries multiple heuristics to find the correct location.
   */
  injectButton(): void {
    // Priority 1: H1 containing the username
    let targetElement = null;
    const h1s = document.querySelectorAll('h1');

    // Heuristic: The user name H1 usually matches the title or context
    for (const h1 of h1s) {
      if (h1.textContent.includes(this.context.targetUser.name)) {
        targetElement = h1;
        break;
      }
    }

    // Fallback: Just the first H1 if name match fails (e.g. slight difference)
    if (!targetElement && h1s.length > 0) {
      targetElement = h1s[0];
    }

    if (targetElement) {
      // Container for button + status
      const container = document.createElement('span');
      container.className = 'di-profile-status';
      // Inline: Danbooru Profile Customizer finds the span by it.
      container.style.display = 'inline-flex';
      container.style.alignItems = 'center';
      container.style.marginLeft = '10px';
      container.style.verticalAlign = 'middle';

      // Button
      const btn = document.createElement('span');
      btn.className = 'di-analytics-entry-btn';
      actAsButton(btn, 'Open user analytics report');
      btn.innerHTML = '📊';
      btn.style.margin = '0'; // Reset margin since container has it

      // Hover/click preview popover. Replaces the old `title` tooltip: data
      // (recent uploads + activity distribution) is fetched real-time via the
      // injected callbacks. Section B (activity) loads in the background.
      const preview = this.previewManagers();
      const previewPopover = createDashboardPreviewPopover({
        anchor: btn,
        fetchPosts: () =>
          preview.main.getRecentPostsPreview(
            this.context.targetUser,
            RECENT_POSTS_LIMIT,
          ),
        fetchActivity: () =>
          preview.feed.getActivityDistribution(
            this.context.targetUser,
            ACTIVITY_SEGMENT_LIMIT,
          ),
        // `suspicious` links to the exact flagged posts (id: list of the
        // suspicious uploads + the posts suspicious comments sit on); falls
        // back to the name-scoped deleted-uploads search when none resolved.
        // Other types append `#<prefix>_<oldestId>` to scroll to the oldest
        // in-window row (the boundary of what the strip analysed).
        activityHref: (type, dist) =>
          type === 'suspicious'
            ? (suspiciousPostsUrl(dist.suspiciousPostIds) ??
              activityTypeIndexUrl(type, this.context.targetUser))
            : activityTypeIndexUrl(
                type,
                this.context.targetUser,
                dist.oldestAnchorByType[type],
              ),
        // Background pass: escalate mintagged (orange) → abandoned (red) for
        // uploads whose v2 landed well after v1 (left under-tagged).
        fetchAbandoned: postIds => preview.feed.getAbandonedPostIds(postIds),
        // Newest-200 "At a glance" (1 piestats-cached request; the dashboard
        // card shows the lifetime view instead).
        fetchSummary: () => this.buildRecentSummary(preview.main),
        // A summary tag's uploader ranking (one report, cached per page).
        loadTagRank: tag =>
          preview.main.getTagRankCard(this.context.targetUser.name, tag),
        // The profile card on top (v10 stage 4): the page's facts at once,
        // the rest from the rows, two reports or four counts.
        onVisibleChange: preview.onVisibleChange,
        // It opens whole, by a hover as by a press: the status line says
        // how far its sections are meanwhile.
        onLoading: progress => this.notePreviewLoading(progress),
        profileCard: {
          header: () => this.profileCardHeader(),
          load: async () => {
            const user = this.context.targetUser;
            const total =
              this.totalPostCount ??
              (await this.dataManager.getTotalPostCount(user));
            return preview.main.getProfileCard(user, total);
          },
        },
      });
      // Hoist so updateHeaderStatus() can attach the 📋 next to the gear.
      this.previewPopover = previewPopover;

      this.reportBtn = btn;
      this.nameReportButton();

      // A desktop set to it (the default; ⚙ offers the 📋 button in its
      // place) opens the popover once the pointer rests on the icon
      // (PREVIEW_HOVER_REST_MS, debounced on movement): loaded first, the
      // status line saying how far it is, and given up when the pointer
      // leaves before it shows. The setting is read at each event, so a
      // change needs no new wiring. A touch screen has no hover: its way in
      // is the 📋 (isTouchDevice, as the other touch-only paths, R-08).
      let hoverTimer: ReturnType<typeof setTimeout> | null = null;
      const dropHoverTimer = () => {
        if (hoverTimer !== null) clearTimeout(hoverTimer);
        hoverTimer = null;
      };
      const waitForRest = () => {
        dropHoverTimer();
        hoverTimer = setTimeout(() => {
          hoverTimer = null;
          if (this.previewByHover()) previewPopover.show();
        }, PREVIEW_HOVER_REST_MS);
      };
      btn.addEventListener('mouseenter', () => {
        if (!this.previewByHover()) return;
        // Cursor back on the icon during the grace/fade window: keep the
        // open popover alive instead of letting it close and re-load (R-04).
        previewPopover.keepOpen();
        waitForRest();
      });
      // Moving restarts the wait, until it opens: moves after that leave
      // the open popover alone.
      btn.addEventListener('mousemove', () => {
        if (hoverTimer !== null) waitForRest();
      });
      btn.addEventListener('mouseleave', () => {
        dropHoverTimer();
        if (this.previewByHover()) previewPopover.scheduleHide();
      });

      btn.onclick = async e => {
        e.preventDefault();
        e.stopPropagation();
        dropHoverTimer();

        // Wait for the initial sync-status check before reading
        // isFullySynced / totalPostCount (avoids racing the first check after
        // a page refresh, which would see the constructor's placeholder).
        if (this.initialStatusCheck) {
          try {
            await this.initialStatusCheck;
          } catch {
            // Ignored — errors are already logged in updateHeaderStatus.
          }
        }

        // Tiny uploaders: the full dashboard adds little over the preview, so
        // skip the heavy sync/modal and show the pinned popover instead.
        const total = this.totalPostCount;
        if (total !== null && total <= CONFIG.MAX_PREVIEW_ONLY_UPLOADS) {
          previewPopover.show({pinned: true});
          return;
        }

        // Grass first (G-7): no sync or dashboard while the graph loads.
        if (this.refuseWhileGrassLoads()) return;

        // Normal path: dismiss any hover popover, sync if needed, open modal.
        previewPopover.hide({keepEntry: true});
        if (this.isFullySynced === false) {
          try {
            await this.performPartialSync(btn, false);
          } catch (err) {
            log.error('Auto-sync failed', {error: err});
          }
        }
        this.toggleModal(true);
      };
      this.wireGrassLock(btn);
      container.appendChild(btn);

      // The 📋 mini-report button (a touch screen's, and a desktop's set to
      // it) lives in updateHeaderStatus(), sized to match and sitting right
      // after the ⚙️ sync-settings gear.

      // Status Text (Mobile/Compact friendly)
      const statusText = document.createElement('div');
      statusText.id = `${this.modalId}-header-status`;
      statusText.style.fontSize = '0.5em'; // Relative to H1
      statusText.style.fontWeight = 'normal';
      statusText.style.color = 'var(--di-text-muted, #888)';
      statusText.style.marginLeft = '12px';
      statusText.style.lineHeight = '1.2';
      statusText.innerHTML = ''; // Init empty
      container.appendChild(statusText);

      targetElement.appendChild(container);

      // Initial Status Check — kick off but also expose the promise so the
      // button click handler can await it before deciding whether to trigger
      // an auto-sync. Without this, a click placed before the check resolves
      // sees the constructor's placeholder (isFullySynced = false) and fires
      // performPartialSync even on already-synced users.
      this.initialStatusCheck = this.updateHeaderStatus();
      void this.initialStatusCheck;
    } else {
      log.warn('Could not find H1 to inject analytics button');
    }
  }

  /**
   * Performs a partial sync/update.
   * @param {HTMLElement} btn Optional button element to update UI.
   * @param {boolean} shouldRender Whether to re-render the dashboard after sync (default: true).
   */
  // T-26 baseline: complexity 18. Global-sync coordination + UI button
  // state machine + error UX. Decomposition candidate.
  // eslint-disable-next-line complexity
  async performPartialSync(
    btn: HTMLElement | null = null,
    shouldRender: boolean = true,
  ): Promise<void> {
    if (AnalyticsDataManager.isGlobalSyncing) return;

    const originalText = btn ? btn.innerHTML : '';

    // State for Animation
    let animInterval = null;
    let dotCount = 0;
    const state = {
      current: 0,
      total: 0,
      phase: 'FETCHING', // 'FETCHING' or 'PREPARING'
      message: '',
    };

    if (btn) {
      (btn as HTMLButtonElement).disabled = true;
      btn.style.cursor = 'wait';
    }

    // Animation Loop
    const render = () => {
      dotCount = (dotCount % 3) + 1;
      const dotStr = '.'.repeat(dotCount);
      const percent =
        state.total > 0 ? Math.floor((state.current / state.total) * 100) : 0;

      let headerHtml = '';
      let subHtml = '';
      let containerColor = STATUS_BUSY;
      // Amber while a 429 has the shared limiter paused: waiting, not failing.
      const waiting = this.rateLimiter.backoffRemainingMs() > 0;

      if (state.phase === 'PREPARING') {
        containerColor = 'inherit';
        // Green only when every post landed; a sync that stopped short still
        // reaches PREPARING (stats refresh runs over the partial data).
        const countColor = waiting
          ? RATE_LIMIT_WAIT_COLOR
          : state.current >= state.total
            ? STATUS_OK
            : STATUS_ERROR;
        headerHtml = `<div style="color:${countColor}; font-weight:bold;">Synced: ${state.current.toLocaleString()} / ${state.total.toLocaleString()} (${percent}%)</div>`;
        subHtml = `<div style="font-size:0.8em; margin-top:2px;">${state.message && state.message !== 'PREPARING' ? state.message : 'Preparing report'}${dotStr}</div>`;
      } else {
        containerColor = waiting ? RATE_LIMIT_WAIT_COLOR : STATUS_BUSY;
        headerHtml = `<div style="font-weight:bold;">Synced: ${state.current.toLocaleString()} / ${state.total.toLocaleString()} (${percent}%)</div>`;
        subHtml = `<div style="font-size:0.8em; color:var(--di-text-muted, #888); margin-top:2px;">${waiting ? `Waiting for Danbooru's rate limit${dotStr}` : state.message || `Fetching data${dotStr}`}</div>`;
      }

      void this.updateHeaderStatus(headerHtml + subHtml, containerColor);
    };

    // Start Animation
    render();
    animInterval = setInterval(render, 500);

    const onProgress = (current: number, total: number, msg?: string) => {
      state.current = current;
      state.total = total;
      if (msg) state.message = msg;

      const isComplete = total > 0 && current >= total;
      if (msg === 'PREPARING' || isComplete) {
        state.phase = 'PREPARING';
      } else {
        state.phase = 'FETCHING';
      }
    };

    try {
      const MAX_QUICK_SYNC_POSTS = CONFIG.MAX_OPTIMIZED_POSTS;
      const syncTotal = await this.dataManager.getTotalPostCount(
        this.context.targetUser,
      );
      // 0 uploads: nothing to sync, and the dashboard's random-post fetch
      // would 404 on /random for a user with no posts.
      if (syncTotal === 0) {
        if (animInterval) clearInterval(animInterval);
        this.isFullySynced = true;
        void this.updateHeaderStatus();
        if (btn) {
          btn.innerHTML = originalText;
          (btn as HTMLButtonElement).disabled = false;
          btn.style.cursor = 'pointer';
        }
        if (shouldRender) this.toggleModal(true);
        return;
      }
      // quickSync throws on any fetch failure, so reaching the code below on
      // that path means it completed; only the worker-pool sync can finish
      // partially.
      let syncOutcome: SyncOutcome = {complete: true, started: true};
      if (syncTotal <= MAX_QUICK_SYNC_POSTS) {
        await this.dataManager.quickSyncAllPosts(
          this.context.targetUser,
          onProgress,
        );
      } else {
        syncOutcome = await this.dataManager.syncAllPosts(
          this.context.targetUser,
          onProgress,
        );
        warnIfSyncIncomplete(syncOutcome);
      }

      // A sync ran → the deferred pie distributions' per-tag counts may have
      // moved. Flag it so the next renderDashboard forces their revalidate
      // (past the count-cache TTL) and the live-patch converges them to fresh.
      // A run blocked by the global lock fetched nothing, so there is nothing
      // to converge and the TTL should keep its say.
      if (syncOutcome.started) this.syncJustRan = true;

      if (animInterval) clearInterval(animInterval);

      // Final Status (Green) — but never claim "Synced" over a partial run
      // the toast just flagged; the no-arg form recomputes an honest
      // count-based status instead.
      if (shouldRender) {
        if (syncOutcome.complete) {
          const finalStats = await this.dataManager.getSyncStats(
            this.context.targetUser,
          );
          void this.updateHeaderStatus(
            `Synced: ${finalStats.count.toLocaleString()} / ${finalStats.count.toLocaleString()}`,
            STATUS_OK,
          );
        } else {
          void this.updateHeaderStatus();
        }
      }

      if (btn) {
        btn.innerHTML = originalText;
        (btn as HTMLButtonElement).disabled = false;
        btn.style.cursor = 'pointer';
      }
      if (shouldRender) {
        this.toggleModal(true);
      }
    } catch (e) {
      if (animInterval) clearInterval(animInterval);
      log.error('Sync failed', {error: e});
      if (btn) {
        btn.innerHTML = 'ERR';
        (btn as HTMLButtonElement).disabled = false;
        btn.style.cursor = 'pointer';
        // Leave 'ERR' visible briefly, then restore the button's normal
        // label — otherwise it's stuck reading "ERR" until a reload. Skip if
        // a retry already re-labelled the button ("Fetching…"), so the
        // timer can't clobber a run that started in the meantime.
        setTimeout(() => {
          if (btn?.innerHTML === 'ERR') btn.innerHTML = originalText;
        }, 2000);
      }
      void this.updateHeaderStatus(
        'Sync failed. Click 📊 to try again.',
        STATUS_ERROR,
      );
    }
  }

  /** Flags that a sync completed outside performPartialSync (e.g. the
   *  Resume-Sync view button) so the next renderDashboard forces the deferred
   *  distributions to revalidate. */
  markSyncCompleted(): void {
    this.syncJustRan = true;
  }

  /**
   * Updates the status text in the modal header.
   * @param {string|null} [progressText=null] Text to display (e.g. "Fetching...").
   * @param {string|null} [customColor=null] CSS color for the text.
   * @return {Promise<void>}
   */
  async updateHeaderStatus(
    progressText: string | null = null,
    customColor: string | null = null,
  ) {
    const el = document.getElementById(`${this.modalId}-header-status`);
    if (!el) return;

    if (progressText) {
      // Real-time update during sync
      el.innerHTML = progressText;
      el.style.color = customColor || STATUS_BUSY;
      return;
    }

    // Reuse the app's manager: it carries the shared rate limiter, so these
    // count queries stay under TabCoordinator's multi-tab split and the 429
    // global backoff (H-1). A local `new AnalyticsDataManager(this.db)` would
    // get its own token bucket and fire straight through both.
    const stats = await this.dataManager.getSyncStats(this.context.targetUser);

    // Use Robust Total Fetching
    const total = await this.dataManager.getTotalPostCount(
      this.context.targetUser,
    );
    this.totalPostCount = total;

    const count = stats.count;

    // Dynamic Sync Threshold
    const tolerance = this.settings.getSyncThreshold();
    // total === 0: user has never uploaded — vacuously fully synced.
    // Suppresses auto-sync on menu click (would otherwise 404 on /random).
    const isSynced = total === 0 || (await this.rowsCurrent(count, tolerance));
    this.isFullySynced = isSynced; // Store state for auto-sync check

    // Update UI
    const statusColor =
      total === 0 || (stats.lastSync && isSynced) ? STATUS_OK : STATUS_DUE;
    const refocus = keepButtonFocus(el);
    el.innerHTML = '';
    el.style.color = statusColor;
    el.title = `Last synced: ${lastSyncDay(this.context.targetUser.id)}`;

    // Row 1: Synced Count + Settings Button
    const row1 = document.createElement('div');
    row1.style.display = 'flex';
    row1.style.alignItems = 'center';

    const text1 = document.createElement('span');
    text1.textContent =
      total === 0
        ? 'No uploads'
        : `Synced: ${count.toLocaleString()} / ${total.toLocaleString()}`;
    text1.style.color = statusColor; // Force color
    text1.style.fontWeight = 'bold'; // Optional: Make it pop a bit more if needed, but user didn't ask. I'll stick to color.
    row1.appendChild(text1);

    // Settings Button (Gear)
    const settingBtn = document.createElement('span');
    settingBtn.innerHTML = '⚙️';
    settingBtn.className = 'di-status-btn';
    settingBtn.title = 'Settings';
    actAsButton(settingBtn, 'Settings');
    settingBtn.setAttribute('aria-haspopup', 'dialog');
    settingBtn.onclick = e => {
      e.stopPropagation();
      e.preventDefault();
      // A click from the keyboard (Enter / Space) has no click count.
      this.showSyncSettingsPopover(settingBtn, e.detail === 0);
    };
    row1.appendChild(settingBtn);
    markUpdateOn(settingBtn);
    this.settingBtn = settingBtn;
    // A rebuilt line drops the 🧩 the editor hangs from.
    closeLayoutEditor();
    row1.appendChild(this.buildLayoutButton());

    const miniReport = this.buildMiniReportButton();
    if (miniReport) row1.appendChild(miniReport);

    el.appendChild(row1);
    refocus();

    // Row 2: Date / Status Text
    const row2 = document.createElement('div');
    if (stats.lastSync && isSynced) {
      row2.innerHTML = `<span style="font-size:1em; font-weight:normal; color:${STATUS_OK};">Last sync: ${lastSyncDay(this.context.targetUser.id)}</span>`;
    } else {
      row2.textContent =
        count === 0 ? 'Not synced yet · click 📊' : 'Not fully synced';
    }
    el.appendChild(row2);
  }

  /**
   * Whether the stored rows are the user's uploads, but for `tolerance`.
   * Enough of them may still be ones no finished sync stands behind; the
   * next 📊 click then syncs first, as for missing ones.
   */
  private async rowsCurrent(
    count: number,
    tolerance: number,
  ): Promise<boolean> {
    const total = this.totalPostCount ?? 0;
    if (count < total - tolerance) return false;
    const user = this.context.targetUser;
    return !(await this.dataManager.needsRepairSync(user, total));
  }

  /** The preview's loading note on the status line, while one is shown. */
  private previewNote: StatusNote | null = null;

  /** Writes the preview's loading on the status line; null ends it. */
  private notePreviewLoading(progress: PreviewLoading | null): void {
    if (!progress) {
      this.previewNote?.end();
      this.previewNote = null;
      return;
    }
    const line = document.getElementById(`${this.modalId}-header-status`);
    if (!line) return;
    this.previewNote ??= showStatusNote(line, STATUS_BUSY);
    this.previewNote.set(
      `Loading preview · ${progress.done}/${progress.total}`,
      progress.waiting ? `Waiting for ${progress.waiting}…` : '',
    );
  }

  /** What the profile card draws before it loads: the page's facts. */
  private profileCardHeader(): ProfileCardHeader {
    const user = this.context.targetUser;
    const total = this.totalPostCount;
    return {
      name: user.name.replace(/_/g, ' '),
      searchName: user.name.replace(/ /g, '_'),
      total,
      nextMilestone:
        total === null
          ? null
          : this.dataManager.getNextMilestone(total, 'auto'),
    };
  }

  private async buildRecentSummary(dataManager: AnalyticsDataManager) {
    const user = this.context.targetUser;
    const total =
      this.totalPostCount ?? (await this.dataManager.getTotalPostCount(user));
    const input = await buildRecentSummaryInput(dataManager, user, total);
    return buildProfileSummary(input, Date.now(), 'recent');
  }

  /**
   * Whether a mouse resting on 📊 opens the preview popover: a desktop whose
   * viewer left the setting at its default. Otherwise the 📋 does.
   */
  private previewByHover(): boolean {
    return !isTouchDevice() && this.settings.getPreviewOpen() === 'hover';
  }

  /** 📊 says what it opens where no popover under the mouse does. */
  private nameReportButton(): void {
    if (!this.reportBtn) return;
    if (this.previewByHover()) this.reportBtn.removeAttribute('title');
    else this.reportBtn.title = REPORT_BUTTON_TITLE;
  }

  /**
   * The 📋 mini-report button, sized to the ⚙️ sync-settings gear and placed
   * after it in the header status row: the preview popover's way in, pinned,
   * on a touch screen and on a desktop set to it in ⚙ (v10.2.1; until then
   * a touch screen's only). Returns null where a hover opens the popover, or
   * before the preview popover has been created.
   */
  private buildMiniReportButton(): HTMLSpanElement | null {
    if (!this.previewPopover || this.previewByHover()) return null;
    const reportBtn = document.createElement('span');
    reportBtn.className = 'di-status-btn';
    actAsButton(reportBtn, 'Open quick mini-report');
    reportBtn.title = 'Quick mini-report';
    reportBtn.textContent = '📋';
    reportBtn.onclick = e => {
      e.stopPropagation();
      e.preventDefault();
      this.previewPopover?.show({pinned: true});
    };
    return reportBtn;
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

  /** The 🧩's red dot, while a widget a release added is not yet seen. */
  private syncLayoutDot(btn: HTMLElement): void {
    const fresh =
      loadDashboardLayout(USER_WIDGETS.map(w => w.id)).fresh.size > 0;
    const dot = btn.querySelector('.di-status-layout-dot');
    if (!fresh) {
      dot?.remove();
    } else if (!dot) {
      const added = document.createElement('span');
      added.className = 'di-status-layout-dot';
      added.setAttribute('aria-hidden', 'true');
      btn.append(added);
    }
  }

  /**
   * Opens the dashboard layout editor below `anchor` (the status line's 🧩),
   * or closes it. It is set before the dashboard opens, so the next open
   * loads only the widgets shown. Opening it marks every widget seen (no NEW
   * mark next time) and saves the layout as it stands; a change is saved at
   * once.
   *
   * A widget is shown locked by the upload count the status line last had;
   * before the first status check, none is.
   */
  private toggleLayoutEditor(anchor: HTMLElement): void {
    // One popover of the status line at a time, as ⚙ closes the editor:
    // 🧩's click stops before their outside-click handlers hear it.
    document.getElementById('danbooru-grass-sync-settings')?.remove();
    this.previewPopover?.hide();
    const ids = USER_WIDGETS.map(w => w.id);
    const layout = loadDashboardLayout(ids);
    const total = this.totalPostCount;
    const save = (state: LayoutEditorState) =>
      saveDashboardLayout({
        order: state.order,
        hidden: state.hidden,
        seen: ids,
      });
    save(layout);
    const dark =
      resolveEffectiveDashboardTheme(this.settings.getDarkMode()) === 'dark';
    toggleLayoutEditor({
      anchor,
      items: USER_WIDGETS.map(w => ({
        id: w.id,
        title: w.title,
        icon: w.icon,
        description: w.description,
        picture: dark ? w.preview.dark : w.preview.light,
        width: w.width,
        height: PREVIEW_HEIGHTS[w.id],
        lockedMessage:
          total !== null && isWidgetLocked(w, total)
            ? w.lock?.message
            : undefined,
      })),
      state: layout,
      fresh: layout.fresh,
      dark,
      onChange: save,
    });
  }

  /**
   * The status line's 🧩, beside ⚙: opens the layout editor. A red dot
   * while a widget a release added is unseen.
   */
  private buildLayoutButton(): HTMLElement {
    const btn = document.createElement('span');
    btn.className = 'di-status-btn di-status-layout-btn';
    btn.textContent = '🧩';
    btn.title = 'Dashboard widgets';
    actAsButton(btn, 'Choose dashboard widgets');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    this.syncLayoutDot(btn);
    const open = (e: Event) => {
      // As the gear's: the status line sits by the 📊 entry button.
      e.stopPropagation();
      e.preventDefault();
      btn.querySelector('.di-status-layout-dot')?.remove();
      this.toggleLayoutEditor(btn);
    };
    btn.addEventListener('click', open);
    return btn;
  }

  /**
   * Shows the Sync Settings Popover.
   * @param {HTMLElement} target The settings button element.
   * @param {boolean} byKeyboard Opened with Enter / Space: the focus moves
   *     into the popover, and back to the button when it closes. A mouse
   *     open leaves the focus alone (an input given the focus draws its
   *     ring).
   */
  showSyncSettingsPopover(target: HTMLElement, byKeyboard = false) {
    // Toggle: if already open, close and return
    const existing = document.getElementById('danbooru-grass-sync-settings');
    if (existing) {
      existing.remove();
      return;
    }
    closeLayoutEditor();

    // The page's own settings, not a second copy: the dashboard reads this
    // one when it opens, and a save through another would be undone by the
    // next save through this one (each writes the whole object).
    const settingsManager = this.settings;
    const currentVal = settingsManager.getSyncThreshold();
    const currentCountTtl = getCountCacheTtlMin();

    const popover = document.createElement('div');
    popover.id = 'danbooru-grass-sync-settings';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Settings');
    // Sync dashboard theme (popover is appended to body, outside dashboard containers)
    if (
      resolveEffectiveDashboardTheme(settingsManager.getDarkMode()) === 'dark'
    ) {
      popover.setAttribute('data-di-theme', 'dark');
    }
    applyPopoverChrome(popover, {width: '260px'});

    const syncSettings = settingsGroupHtml(
      'Sync',
      numberSettingHtml({
        id: 'sync-thresh-input',
        label: 'Open without syncing',
        value: currentVal,
        min: 0,
        unit: 'uploads',
        hint: 'The report opens at once while no more than this many uploads are missing. With more missing, it syncs first; an account of 1,200 uploads or fewer always does.',
      }) + countRefreshSettingHtml(currentCountTtl),
    );
    // A touch screen has the 📋 alone: nothing to choose there.
    const previewSettings = isTouchDevice() ? '' : PREVIEW_OPEN_SELECT_HTML;
    const currentPreviewOpen = settingsManager.getPreviewOpen();
    popover.innerHTML = `
      ${syncSettings}
      ${previewSettings}
      ${DASHBOARD_THEME_SELECT_HTML}
      <div class="di-popover-actions">
        <button id="popover-cancel-btn" class="di-popover-btn di-popover-btn-cancel">Cancel</button>
        <button id="popover-save-btn" class="di-popover-btn di-popover-btn-save" disabled>Save</button>
      </div>
    `;

    popover.querySelector('.di-popover-actions')?.before(updateNoticeGroup());

    document.body.appendChild(popover);
    placePopoverBeside(popover, target);

    const syncThreshInput = popover.querySelector(
      '#sync-thresh-input',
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

    const previewSelect = popover.querySelector<HTMLSelectElement>(
      '#preview-open-select',
    );
    if (previewSelect) previewSelect.value = currentPreviewOpen;
    const previewChanged = () =>
      !!previewSelect && previewSelect.value !== currentPreviewOpen;

    const checkDirty = (): void => {
      const isDirty =
        syncThreshInput.value !== String(currentVal) ||
        countTtlInput.value !== String(currentCountTtl) ||
        previewChanged() ||
        themeChoice.changed();
      saveBtn.disabled = !isDirty;
    };
    syncThreshInput.addEventListener('input', checkDirty);
    countTtlInput.addEventListener('input', checkDirty);
    previewSelect?.addEventListener('change', checkDirty);
    const themeChoice = bindDashboardThemeChoice(
      popover,
      settingsManager,
      checkDirty,
    );

    const closeHandler = createClickOutsideHandler(
      popover,
      () => closePopover(),
      {ignore: target},
    );
    setTimeout(() => document.addEventListener('click', closeHandler), 0);

    const closePopover = (): void => {
      const hadFocus = popover.contains(document.activeElement);
      popover.remove();
      document.removeEventListener('click', closeHandler);
      // The status line may have been rebuilt meanwhile, with a new ⚙.
      if (hadFocus) (target.isConnected ? target : this.settingBtn)?.focus();
    };
    popover.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      // The dashboard's Escape (ui/modal.ts) is not open under it, but the
      // page may have its own.
      e.stopPropagation();
      closePopover();
    });
    if (byKeyboard) syncThreshInput.focus();

    cancelBtn.onclick = closePopover;

    saveBtn.onclick = () => {
      const syncThreshVal = parseInt(syncThreshInput.value, 10);
      const countTtlVal = parseInt(countTtlInput.value, 10);
      if (isNaN(syncThreshVal) || syncThreshVal < 0) {
        showToast({
          type: 'warn',
          message: '“Open without syncing” must be 0 or more.',
        });
        return;
      }
      if (isNaN(countTtlVal) || countTtlVal < 1) {
        showToast({
          type: 'warn',
          message: '“Refresh counts after” must be 1 minute or more.',
        });
        return;
      }

      let needsHeaderRefresh = false;
      if (syncThreshVal !== currentVal) {
        settingsManager.setSyncThreshold(syncThreshVal);
        needsHeaderRefresh = true;
      }
      if (countTtlVal !== currentCountTtl) {
        setCountCacheTtlMin(countTtlVal);
      }
      if (previewSelect && previewChanged()) {
        // The status line is drawn again with or without its 📋.
        settingsManager.setPreviewOpen(previewSelect.value as PreviewOpenMode);
        this.previewPopover?.hide();
        this.nameReportButton();
        needsHeaderRefresh = true;
      }
      themeChoice.save();

      closePopover();
      if (needsHeaderRefresh) {
        void this.updateHeaderStatus();
      }
    };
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
   * Shows a secondary modal (popover) on top of the dashboard.
   * @param {string} title The title of the modal.
   * @param {string} contentHtml The HTML content to display.
   * @param {string|null} [helpHtml=null] Optional HTML content for the help tooltip.
   */
  showSubModal(
    title: string,
    contentHtml: string,
    helpHtml: string | null = null,
  ) {
    let subOverlay = document.getElementById(`${this.modalId}-sub-overlay`);

    // Remove existing if any (simplifies logic)
    if (subOverlay) {
      subOverlay.remove();
    }

    subOverlay = document.createElement('div');
    subOverlay.id = `${this.modalId}-sub-overlay`;

    // Styles are inline for simplicity or we can inject them.
    // Replicating overlay style with higher z-index
    Object.assign(subOverlay.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      backgroundColor: 'rgba(0, 0, 0, 0.4)',
      backdropFilter: 'blur(2px)',
      zIndex: '11000', // Higher than main modal (10000)
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      opacity: '0',
      transition: 'opacity 0.2s ease',
      cursor: 'default', // reset cursor
    });

    const subWindow = document.createElement('div');
    Object.assign(subWindow.style, {
      backgroundColor: 'var(--di-bg, #fff)',
      borderRadius: '12px',
      boxShadow: '0 10px 25px var(--di-shadow, rgba(0,0,0,0.2))',
      width: '90%',
      maxWidth: '800px', // Smaller than main dashboard
      maxHeight: '90vh',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      transform: 'scale(0.95)',
      transition: 'transform 0.2s ease',
    });

    // Header
    const header = document.createElement('div');
    Object.assign(header.style, {
      padding: '15px 20px',
      borderBottom: '1px solid var(--di-border-light, #eee)',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: 'var(--di-card-bg, #f9f9f9)',
      position: 'relative',
    });

    // Simple Title Wrapper
    const titleWrapper = document.createElement('div');
    titleWrapper.style.display = 'flex';
    titleWrapper.style.alignItems = 'center';
    titleWrapper.innerHTML = `<h3 class="di-dash-submodal-title">${title}</h3>`;

    // Help Button if helpHtml exists
    if (helpHtml) {
      const helpBtn = document.createElement('div');
      helpBtn.innerHTML = '❓';
      Object.assign(helpBtn.style, {
        marginLeft: '10px',
        cursor: 'help',
        fontSize: '14px',
        color: 'var(--di-text-muted, #888)', // Replaces opacity to prevent child inheritance issues
        position: 'relative',
      });

      // Hover Tooltip logic for Help
      const tooltip = document.createElement('div');
      Object.assign(tooltip.style, {
        position: 'absolute',
        top: '100%',
        left: '0', // Adjust if needed
        width: '550px',
        background: '#000',
        color: '#fff',
        padding: '10px',
        borderRadius: '4px',
        fontSize: '12px',
        zIndex: '11001',
        display: 'none',
        boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
        marginTop: '5px',
      });
      tooltip.innerHTML = helpHtml;
      helpBtn.appendChild(tooltip);

      helpBtn.onmouseover = () => (tooltip.style.display = 'block');
      helpBtn.onmouseout = () => (tooltip.style.display = 'none');

      titleWrapper.appendChild(helpBtn);
    }

    header.appendChild(titleWrapper);

    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '&times;';
    Object.assign(closeBtn.style, {
      background: 'none',
      border: 'none',
      fontSize: '1.5em',
      lineHeight: '1',
      cursor: 'pointer',
      color: 'var(--di-text-secondary, #666)',
    });
    closeBtn.onclick = () => closeSubModal();
    header.appendChild(closeBtn);
    subWindow.appendChild(header);

    // Content
    const contentDiv = document.createElement('div');
    Object.assign(contentDiv.style, {
      padding: '20px',
      overflowY: 'auto',
    });
    contentDiv.innerHTML = contentHtml;
    subWindow.appendChild(contentDiv);

    subOverlay.appendChild(subWindow);
    document.body.appendChild(subOverlay);

    // Animation Entry
    requestAnimationFrame(() => {
      subOverlay.style.opacity = '1';
      subWindow.style.transform = 'scale(1)';
    });

    // Close logic
    const closeSubModal = () => {
      subOverlay.style.opacity = '0';
      subWindow.style.transform = 'scale(0.95)';
      setTimeout(() => {
        if (subOverlay.parentElement) subOverlay.remove();
      }, 200);
    };

    subOverlay.addEventListener('click', e => {
      if (e.target === subOverlay) closeSubModal();
    });
  }

  /**
   * Renders the main dashboard content inside the modal.
   * Handles sync checks, header controls, and widget initialization.
   * @return {Promise<void>}
   */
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

  /** Runs the Quick Sync; one that failed says so, with a retry, and is false. */
  private async quickSyncOrSayWhy(
    content: HTMLElement,
    retry: () => void,
  ): Promise<boolean> {
    try {
      await runQuickSync(content, this.dataManager, this.context.targetUser);
      return true;
    } catch (e: unknown) {
      log.error('Quick sync failed', {error: e});
      renderFailedView(content, "Could not fetch this user's posts", retry);
      void this.updateHeaderStatus();
      return false;
    }
  }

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
