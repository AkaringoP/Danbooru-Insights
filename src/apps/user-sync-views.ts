/**
 * The user's syncs as the page shows them: whether one is needed, its progress
 * on the status line or in the window, and what is said when it stopped short.
 */
import {CONFIG} from '../config';
import {AnalyticsDataManager} from '../core/analytics-data-manager';
import {getNsfwEnabled} from '../core/settings';
import {escapeHtml, localDateString} from '../utils';
import {createLogger} from '../core/logger';
import type {SyncOutcome} from '../types';
import {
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
 * Keeps how the sync ended short, for the status line and the view that
 * asks for a sync to say it. A worker that exhausts its retries stops
 * quietly: the sync resolves with only some pages committed, and the rows
 * it did commit are prefix-consistent, so the next run resumes from them.
 *
 * A run that never started in this tab (it already runs one) is not short:
 * nothing was fetched and nothing changed.
 */
function noteSyncEnd(app: UserAnalyticsApp, outcome: SyncOutcome): void {
  if (outcome.elsewhere) app.syncShort = 'elsewhere';
  else if (outcome.started) app.syncShort = outcome.complete ? null : 'failed';
}

/** What a sync reports of itself: how far it is and its last message. */
interface SyncProgress {
  current: number;
  total: number;
  /** `PREPARING` once the posts are in, else what the fetch is doing. */
  message: string;
}

/** The message of a sync whose posts are in and whose counts are refreshed. */
const PREPARING = 'PREPARING';

/** The stage that fetches the posts, as the line and the views name it. */
const FETCH_STAGE = 'Syncing uploads';

/** `1,000 / 8,000`. */
function reach(current: number, total: number): string {
  return `${current.toLocaleString()} / ${total.toLocaleString()}`;
}

/** A running sync in words, the same on the status line and in the window. */
interface SyncTexts {
  /** The stage, as a view's title has it. */
  stage: string;
  /** The stage on the status line, where a phone has little room. */
  brief: string;
  /** How far the fetch is, `1,000 / 8,000 (12%)`; empty outside it. */
  count: string;
  /** What the stage is doing now. */
  sub: string;
  /** The fetch ended before the last post. */
  short: boolean;
}

/** A stage with how far it is, where it has a count. */
const withCount = (stage: string, count: string) =>
  count ? `${stage} · ${count}` : stage;

/** The words for where a sync stands. */
function syncTexts(progress: SyncProgress, waiting: boolean): SyncTexts {
  const {current, total, message} = progress;
  const fetched = total > 0 && current >= total;
  if (message === PREPARING || fetched) {
    const stage = fetched
      ? 'Preparing the dashboard'
      : `Sync stopped at ${reach(current, total)}`;
    return {
      stage,
      brief: stage,
      count: '',
      sub: 'Counting statuses and ratings…',
      short: !fetched,
    };
  }
  const fetching = {stage: FETCH_STAGE, brief: 'Syncing', short: false};
  if (total === 0) return {...fetching, count: '', sub: 'Counting uploads…'};
  const percent = Math.floor((current / total) * 100);
  return {
    ...fetching,
    count: `${reach(current, total)} (${percent}%)`,
    // Amber on the line and the bar while a 429 has the shared limiter
    // paused: the sync waits, it is not stuck.
    sub: waiting
      ? "Waiting for Danbooru's rate limit…"
      : `${message || 'Fetching posts'}…`,
  };
}

/** The status line's colours, on Danbooru's own page (see styles.ts). Red is
 *  for a sync that failed or stopped short, not for one that is running or
 *  has not been made yet. */
export const STATUS_OK = 'var(--di-status-ok, #006e19)';

export const STATUS_DUE = 'var(--di-status-due, #8d4f00)';

export const STATUS_BUSY = 'var(--di-status-busy, #005ac3)';

export const STATUS_ERROR = 'var(--di-status-error, #c00004)';

/**
 * Repaints a view's progress every 500 ms while the sync runs: a pause for
 * a 429 emits no progress, and the view says it is waiting. Stops on its
 * own once the sync ends or `alive` is false.
 */
function repaintWhileSyncing(alive: () => boolean, paint: () => void): void {
  const timer = setInterval(() => {
    if (!alive() || !AnalyticsDataManager.isGlobalSyncing) {
      clearInterval(timer);
      return;
    }
    paint();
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

/** Under the view's words while a sync can run with the report closed. */
const GOES_ON_NOTE =
  'You can close this report and it goes on, as long as this page stays open.';

/** The view's words before a sync runs, by what is stored and how the last one ended. */
function resumeWords(
  count: number,
  total: number,
  app: UserAnalyticsApp,
): {title: string; msg: string; note: string; button: string} {
  const stored = `<strong>${count.toLocaleString()}</strong>`;
  if (app.syncShort === 'elsewhere') {
    return {
      title: 'Another tab is syncing this user',
      msg: 'The report opens here once that sync is done.',
      note: '',
      button: 'Check again',
    };
  }
  if (app.syncShort === 'failed' && count === 0) {
    return {
      title: 'Sync failed',
      msg: 'No posts could be fetched.',
      note: GOES_ON_NOTE,
      button: 'Try again',
    };
  }
  if (count === 0) {
    return {
      title: 'Data Synchronization Required',
      msg: `To generate the report, we need to fetch all post metadata for <strong>${escapeHtml(app.context.targetUser.name)}</strong>.`,
      note: `This one-time process might take a while depending on the post count.<br>${GOES_ON_NOTE}`,
      button: 'Start Data Fetch',
    };
  }
  const note = `This might take a while, depending on how many are missing.<br>${GOES_ON_NOTE}`;
  if (app.syncShort === 'failed') {
    return {
      title: `Sync stopped at ${reach(count, total)}`,
      msg: 'Some posts could not be fetched. What was fetched is kept.',
      note,
      button: 'Resume Sync',
    };
  }
  return {
    title: 'Data Synchronization Required',
    msg:
      total === 0
        ? `We have ${stored} uploads synced. The total could not be loaded.`
        : `We have ${stored} uploads synced, but the user has <strong>${total.toLocaleString()}</strong>.`,
    note,
    button: 'Resume Sync',
  };
}

/**
 * Renders the view that asks for a sync before the report: the local DB is
 * materially behind the remote total. Its button runs `syncAllPosts`; a
 * sync that already runs (started from the status line) is taken up as it
 * is. While one runs the view is only its progress, in the words of
 * {@link syncTexts}: the title and the counts cannot disagree with it.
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
  const words = resumeWords(stats.count, total, app);

  syncDiv.innerHTML = `
        <h3 class="di-dash-view-title">${escapeHtml(words.title)}</h3>
        <p class="di-dash-resume-msg">${words.msg}</p>
        <p class="di-dash-resume-note">${words.note}</p>
        <button id="analytics-start-sync" class="di-dash-start-btn">${words.button}</button>

        <div id="analytics-main-progress" class="di-dash-progress" hidden>
           <div class="di-dash-progress-row">
              <span id="analytics-main-stage"></span>
              <span id="analytics-main-percent"></span>
           </div>
           <div class="di-dash-main-track">
              <div id="analytics-main-bar" class="di-dash-main-bar" style="width:0%;"></div>
           </div>
           <div id="analytics-main-count" class="di-dash-progress-count"></div>
        </div>
      `;

  content.appendChild(syncDiv);

  const $ = (selector: string) =>
    syncDiv.querySelector(selector) as HTMLElement;
  const btn = $('#analytics-start-sync') as HTMLButtonElement;
  const bar = $('#analytics-main-bar');

  let last: SyncProgress = {current: 0, total: 0, message: ''};
  const paint = () => {
    const waiting = app.rateLimiter.backoffRemainingMs() > 0;
    const {current, total: max} = last;
    const texts = syncTexts(last, waiting);
    // The bar under it says how far the fetch is.
    $('.di-dash-view-title').textContent = texts.stage;
    $('#analytics-main-stage').textContent = texts.sub;
    const percent = max > 0 ? Math.round((current / max) * 100) : 0;
    bar.style.width = `${percent}%`;
    bar.classList.toggle('di-dash-main-bar--waiting', waiting);
    $('#analytics-main-percent').textContent = max > 0 ? `${percent}%` : '';
    $('#analytics-main-count').textContent = max > 0 ? reach(current, max) : '';
  };
  const showProgress = (current: number, max: number, message = '') => {
    last = {current, total: max, message};
    paint();
  };
  /** The view becomes the sync's progress: its words would be of before. */
  const showRunning = () => {
    // A hidden button would drop the focus on the page behind the window.
    if (document.activeElement === btn) {
      btn.closest<HTMLElement>('[role="dialog"]')?.focus({preventScroll: true});
    }
    btn.hidden = true;
    $('.di-dash-resume-msg').hidden = true;
    $('.di-dash-resume-note').textContent = GOES_ON_NOTE;
    $('#analytics-main-progress').hidden = false;
    paint();
    repaintWhileSyncing(() => bar.isConnected, paint);
  };

  // If a sync is already running (e.g. user opened the modal during a
  // background sync), restore the progress UI and subscribe to the global
  // broadcast so this view stays in sync.
  if (AnalyticsDataManager.isGlobalSyncing) {
    last = {...AnalyticsDataManager.syncProgress};
    AnalyticsDataManager.onProgressCallback = showProgress;
    showRunning();
  }

  btn.onclick = async () => {
    // syncAllPosts marks the sync as running at once, so the repaint loop
    // started right after it sees it.
    const pending = app.dataManager.syncAllPosts(
      app.context.targetUser,
      showProgress,
    );
    showRunning();
    const outcome = await pending;
    noteSyncEnd(app, outcome);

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
 * the caller to restore the spinner before the heavier resource load.
 */
async function runQuickSync(
  content: HTMLElement,
  app: UserAnalyticsApp,
): Promise<void> {
  const start = syncTexts({current: 0, total: 0, message: ''}, false);
  content.innerHTML = `
          <div class="di-dash-center-view">
            <div class="di-spinner"></div>
            <div id="analytics-quick-sync-label" class="di-dash-center-label">${start.stage}</div>
            <div id="analytics-quick-sync-msg" class="di-dash-center-detail">${start.sub}</div>
            <div class="di-dash-quick-track">
              <div id="analytics-quick-sync-bar" class="di-dash-quick-bar" style="width:0%;"></div>
            </div>
          </div>
        `;

  const $ = (id: string) => content.querySelector(id) as HTMLElement | null;
  const qBar = $('#analytics-quick-sync-bar');
  const qLabel = $('#analytics-quick-sync-label');
  const qMsg = $('#analytics-quick-sync-msg');

  await app.dataManager.quickSyncAllPosts(
    app.context.targetUser,
    (current: number, total: number, message = '') => {
      const texts = syncTexts(
        {current, total, message},
        app.rateLimiter.backoffRemainingMs() > 0,
      );
      if (qBar && total > 0) {
        qBar.style.width = `${Math.round((current / total) * 100)}%`;
      }
      if (qLabel) qLabel.textContent = withCount(texts.stage, texts.count);
      if (qMsg) qMsg.textContent = texts.sub;
    },
  );
}

/** Holds the button pressed while its sync runs. */
function holdButton(btn: HTMLElement | null): {
  release(): void;
  failed(): void;
} {
  const label = btn ? btn.innerHTML : '';
  const enable = (on: boolean) => {
    if (!btn) return;
    (btn as HTMLButtonElement).disabled = !on;
    btn.style.cursor = on ? 'pointer' : 'wait';
  };
  enable(false);
  return {
    release() {
      if (btn) btn.innerHTML = label;
      enable(true);
    },
    failed() {
      if (!btn) return;
      btn.innerHTML = 'ERR';
      enable(true);
      // 'ERR' stays for a moment, then the button's own label comes back:
      // without this it would read "ERR" until a reload. A run started
      // meanwhile has labelled the button itself, and is left alone.
      setTimeout(() => {
        if (btn.innerHTML === 'ERR') btn.innerHTML = label;
      }, 2000);
    },
  };
}

/**
 * Fetches what is missing, the quick way for a small account. Null for an
 * account without uploads: there is nothing to sync, and the dashboard's
 * random-post fetch would 404 on /random for a user with no posts.
 */
async function syncMissing(
  app: UserAnalyticsApp,
  onProgress: (current: number, total: number, message?: string) => void,
): Promise<SyncOutcome | null> {
  const user = app.context.targetUser;
  const total = await app.dataManager.getTotalPostCount(user);
  if (total === 0) return null;
  if (total > CONFIG.MAX_OPTIMIZED_POSTS) {
    return app.dataManager.syncAllPosts(user, onProgress);
  }
  // quickSync throws on any fetch failure, so coming back from it means it
  // completed; only the worker-pool sync can finish partially.
  await app.dataManager.quickSyncAllPosts(user, onProgress);
  return {complete: true, started: true};
}

/**
 * Syncs from the status line, which says how far it is: the 📊 pressed
 * while posts are missing.
 * @param {HTMLElement} btn The button pressed, held while the sync runs.
 * @param {boolean} shouldRender Whether to open the report after the sync.
 */
export async function performPartialSync(
  app: UserAnalyticsApp,
  btn: HTMLElement | null,
  shouldRender: boolean,
): Promise<void> {
  if (AnalyticsDataManager.isGlobalSyncing) return;

  const button = holdButton(btn);
  const state: SyncProgress = {current: 0, total: 0, message: ''};
  // A pause for a 429 emits no progress: the line is written on a timer.
  const render = () => {
    const waiting = app.rateLimiter.backoffRemainingMs() > 0;
    const texts = syncTexts(state, waiting);
    const color = texts.short
      ? STATUS_ERROR
      : waiting
        ? STATUS_DUE
        : STATUS_BUSY;
    const head = withCount(texts.brief, texts.count);
    void app.updateHeaderStatus({head, sub: texts.sub, color});
  };
  render();
  const timer = setInterval(render, 500);

  try {
    const outcome = await syncMissing(app, (current, total, message = '') =>
      Object.assign(state, {current, total, message}),
    );
    clearInterval(timer);
    if (outcome) {
      noteSyncEnd(app, outcome);
      // A sync ran → the deferred pie distributions' per-tag counts may
      // have moved. Flag it so the next renderDashboard forces their
      // revalidate (past the count-cache TTL) and the live-patch converges
      // them to fresh. A run blocked by the global lock fetched nothing, so
      // there is nothing to converge and the TTL should keep its say.
      if (outcome.started) app.syncJustRan = true;
    } else {
      app.isFullySynced = true;
    }
    await writeSyncEnd(app, outcome);
    button.release();
    if (shouldRender) app.toggleModal(true);
  } catch (e) {
    clearInterval(timer);
    log.error('Sync failed', {error: e});
    app.syncShort = 'failed';
    button.failed();
    void app.updateHeaderStatus({
      head: 'Sync failed',
      sub: 'Click 📊 to try again',
      color: STATUS_ERROR,
    });
  }
}

/**
 * The status line after a sync: a whole one says its count in green at
 * once, any other is counted again, which never claims "Synced" over a
 * part of the posts.
 */
async function writeSyncEnd(
  app: UserAnalyticsApp,
  outcome: SyncOutcome | null,
): Promise<void> {
  if (!outcome?.complete) {
    void app.updateHeaderStatus();
    return;
  }
  const {count} = await app.dataManager.getSyncStats(app.context.targetUser);
  void app.updateHeaderStatus({
    head: `Synced: ${reach(count, count)}`,
    sub: '',
    color: STATUS_OK,
  });
}

/** Runs the Quick Sync; one that failed says so, with a retry, and is false. */
export async function quickSyncOrSayWhy(
  app: UserAnalyticsApp,
  content: HTMLElement,
  retry: () => void,
): Promise<boolean> {
  try {
    await runQuickSync(content, app);
    return true;
  } catch (e: unknown) {
    log.error('Quick sync failed', {error: e});
    renderFailedView(content, "Could not fetch this user's posts", retry);
    void app.updateHeaderStatus();
    return false;
  }
}
