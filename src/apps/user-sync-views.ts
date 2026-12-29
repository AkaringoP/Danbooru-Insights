/**
 * The user's syncs as the page shows them: whether one is needed, its progress
 * on the status line or in the window, and what is said when it stopped short.
 */
import {CONFIG} from '../config';
import {AnalyticsDataManager} from '../core/analytics-data-manager';
import {getNsfwEnabled} from '../core/settings';
import {escapeHtml, localDateString} from '../utils';
import {createLogger} from '../core/logger';
import {showToast} from '../ui/toast';
import type {SyncOutcome} from '../types';
import {
  type ValidatedProfileContext,
  renderFailedView,
  type NsfwBus,
  buildDashboardHeader,
} from './user-dashboard-header';
import type {UserAnalyticsApp} from './user-analytics-app';

const log = createLogger('UserAnalytics');

/** A small account whose posts are not all stored: fetched in one go. */
export function needsQuickSync(stored: number, total: number): boolean {
  return total > 0 && total <= CONFIG.MAX_OPTIMIZED_POSTS && stored < total;
}

/** The day of the user's last complete sync on this browser. */
export function lastSyncDay(userId: string | null | undefined): string {
  const at = localStorage.getItem(`danbooru_grass_last_sync_${userId}`);
  return at ? localDateString(new Date(at)) : 'never';
}

/**
 * Surface a partial sync. A worker that exhausts its retries stops quietly, so
 * the sync resolves normally with only some pages committed and the UI would
 * otherwise paint a full-success state over partial data. The committed rows
 * are prefix-consistent, so the next open resumes from where this one stopped
 * so the user just needs to know the report isn't complete yet.
 *
 * A run that never started (another tab holds the global sync lock) also
 * reports `complete: false`, but nothing was fetched and nothing changed:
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
      'Sync incomplete: some posts could not be fetched. It will resume next time you open the report.',
  });
}

/**
 * Sync progress colour while the shared rate limiter is paused by a 429:
 * the sync is waiting, not stuck or failing. Same amber as the preview
 * popover's mintag label: a milder warning than red, readable on light
 * and dark themes.
 */
const RATE_LIMIT_WAIT_COLOR = '#e8950c';

/** The status line's colours, on Danbooru's own page (see styles.ts). Red is
 *  for a sync that failed or stopped short, not for one that is running or
 *  has not been made yet. */
export const STATUS_OK = 'var(--di-status-ok, #006e19)';

export const STATUS_DUE = 'var(--di-status-due, #8d4f00)';

export const STATUS_BUSY = 'var(--di-status-busy, #005ac3)';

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
export function needsResumeSync(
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

/** Whether the dashboard, opened now, would sync before it shows anything. */
export function syncsBeforeOpening(
  stored: number,
  total: number,
  threshold: number,
): boolean {
  return (
    needsQuickSync(stored, total) || needsResumeSync(stored, total, threshold)
  );
}

/**
 * Paint the dashboard header followed by the resume-sync view, replacing
 * whatever spinner `content` currently holds.
 */
export function showResumeSyncGate(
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
 * is materially behind the remote total. Drives a full `syncAllPosts`
 * worker-pool run on button click, with progress mirrored from the
 * AnalyticsDataManager singleton's shared progress channel.
 *
 * The caller is responsible for early-returning after this; the function
 * does not touch the modal's other DOM nor trigger a re-render itself
 * (the click handler re-invokes `app.renderDashboard()` after sync).
 */
export function renderResumeSyncView(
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
 * Performs a partial sync/update.
 * @param {HTMLElement} btn Optional button element to update UI.
 * @param {boolean} shouldRender Whether to re-render the dashboard after sync (default: true).
 */
// Over the limit since before the rule: complexity 18. Global-sync
// coordination + UI button state machine + error UX. Decomposition
// candidate.
// eslint-disable-next-line complexity
export async function performPartialSync(
  app: UserAnalyticsApp,
  btn: HTMLElement | null,
  shouldRender: boolean,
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
    const waiting = app.rateLimiter.backoffRemainingMs() > 0;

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

    void app.updateHeaderStatus(headerHtml + subHtml, containerColor);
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
    const syncTotal = await app.dataManager.getTotalPostCount(
      app.context.targetUser,
    );
    // 0 uploads: nothing to sync, and the dashboard's random-post fetch
    // would 404 on /random for a user with no posts.
    if (syncTotal === 0) {
      if (animInterval) clearInterval(animInterval);
      app.isFullySynced = true;
      void app.updateHeaderStatus();
      if (btn) {
        btn.innerHTML = originalText;
        (btn as HTMLButtonElement).disabled = false;
        btn.style.cursor = 'pointer';
      }
      if (shouldRender) app.toggleModal(true);
      return;
    }
    // quickSync throws on any fetch failure, so reaching the code below on
    // that path means it completed; only the worker-pool sync can finish
    // partially.
    let syncOutcome: SyncOutcome = {complete: true, started: true};
    if (syncTotal <= MAX_QUICK_SYNC_POSTS) {
      await app.dataManager.quickSyncAllPosts(
        app.context.targetUser,
        onProgress,
      );
    } else {
      syncOutcome = await app.dataManager.syncAllPosts(
        app.context.targetUser,
        onProgress,
      );
      warnIfSyncIncomplete(syncOutcome);
    }

    // A sync ran → the deferred pie distributions' per-tag counts may have
    // moved. Flag it so the next renderDashboard forces their revalidate
    // (past the count-cache TTL) and the live-patch converges them to fresh.
    // A run blocked by the global lock fetched nothing, so there is nothing
    // to converge and the TTL should keep its say.
    if (syncOutcome.started) app.syncJustRan = true;

    if (animInterval) clearInterval(animInterval);

    // Final Status (Green), but never claim "Synced" over a partial run
    // the toast just flagged; the no-arg form recomputes an honest
    // count-based status instead.
    if (shouldRender) {
      if (syncOutcome.complete) {
        const finalStats = await app.dataManager.getSyncStats(
          app.context.targetUser,
        );
        void app.updateHeaderStatus(
          `Synced: ${finalStats.count.toLocaleString()} / ${finalStats.count.toLocaleString()}`,
          STATUS_OK,
        );
      } else {
        void app.updateHeaderStatus();
      }
    }

    if (btn) {
      btn.innerHTML = originalText;
      (btn as HTMLButtonElement).disabled = false;
      btn.style.cursor = 'pointer';
    }
    if (shouldRender) {
      app.toggleModal(true);
    }
  } catch (e) {
    if (animInterval) clearInterval(animInterval);
    log.error('Sync failed', {error: e});
    if (btn) {
      btn.innerHTML = 'ERR';
      (btn as HTMLButtonElement).disabled = false;
      btn.style.cursor = 'pointer';
      // Leave 'ERR' visible briefly, then restore the button's normal
      // label, otherwise it's stuck reading "ERR" until a reload. Skip if
      // a retry already re-labelled the button ("Fetching…"), so the
      // timer can't clobber a run that started in the meantime.
      setTimeout(() => {
        if (btn?.innerHTML === 'ERR') btn.innerHTML = originalText;
      }, 2000);
    }
    void app.updateHeaderStatus(
      'Sync failed. Click 📊 to try again.',
      STATUS_ERROR,
    );
  }
}

/** Runs the Quick Sync; one that failed says so, with a retry, and is false. */
export async function quickSyncOrSayWhy(
  app: UserAnalyticsApp,
  content: HTMLElement,
  retry: () => void,
): Promise<boolean> {
  try {
    await runQuickSync(content, app.dataManager, app.context.targetUser);
    return true;
  } catch (e: unknown) {
    log.error('Quick sync failed', {error: e});
    renderFailedView(content, "Could not fetch this user's posts", retry);
    void app.updateHeaderStatus();
    return false;
  }
}
