/**
 * The profile's status line: the 📊 report button with its preview popover, the
 * sync status beside it, and the ⚙, 🧩 and 📋 buttons.
 */
import {CONFIG} from '../config';
import {resolveEffectiveDashboardTheme} from '../ui/theme-palette';
import {AnalyticsDataManager} from '../core/analytics-data-manager';
import {
  loadDashboardLayout,
  saveDashboardLayout,
} from '../core/dashboard-layout';
import {
  closeLayoutEditor,
  type LayoutEditorState,
  toggleLayoutEditor as toggleEditorAt,
} from '../ui/dashboard-layout-editor';
import {buildRecentSummaryInput} from './user-analytics-data';
import {buildProfileSummary} from '../core/profile-summary';
import {isWidgetLocked} from './dashboard-widget';
import {USER_WIDGETS} from './user-widgets/registry';
import {PREVIEW_HEIGHTS} from './user-widgets/shared/previews/heights';
import type {ProfileCardHeader} from '../ui/profile-card-view';
import {
  createDashboardPreviewPopover,
  RECENT_POSTS_LIMIT,
  ACTIVITY_SEGMENT_LIMIT,
  type PreviewLoading,
} from '../ui/dashboard-preview-popover';
import {showStatusNote} from '../ui/status-note';
import {
  activityTypeIndexUrl,
  suspiciousPostsUrl,
} from '../core/dashboard-preview';
import {createLogger} from '../core/logger';
import {isTouchDevice} from '../ui/two-step-tap';
import {showToast} from '../ui/toast';
import {markUpdateOn} from '../ui/update-notice';
import {actAsButton} from '../ui/keyboard-button';
import {el} from '../ui/dom';
import {
  lastSyncDay,
  STATUS_OK,
  STATUS_DUE,
  STATUS_BUSY,
  STATUS_ERROR,
  syncsBeforeOpening,
} from './user-sync-views';
import type {UserAnalyticsApp} from './user-analytics-app';

const log = createLogger('UserAnalytics');

/** Turns of the preview popover's requests (`RequestGroup`). */
const PREVIEW_TURN = {main: 0, feed: 1, closed: 2};

/**
 * How long Grass must have been loading before the report button shows as
 * waiting. A cached graph paints well within it, so opening a profile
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
const REPORT_BUTTON_TITLE = 'Open the analytics dashboard';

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
 * Shows the report button as waiting while Grass loads: a dimmed
 * `di-grass-locked` button with `aria-disabled`, only once the load has
 * run past {@link GRASS_LOCK_DELAY_MS} so a cached graph does not make it
 * flicker on every profile open. The hover preview stays available.
 */
function wireGrassLock(app: UserAnalyticsApp, btn: HTMLElement): void {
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
    const wait = GRASS_LOCK_DELAY_MS - app.grassGate.loadingForMs();
    if (wait <= 0) {
      show(true);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (app.grassGate.isLoading()) show(true);
    }, wait);
  };
  app.grassGate.subscribe(onChange);
  if (app.grassGate.isLoading()) onChange(true);
}

/**
 * While Grass loads, a report click explains instead of starting a sync.
 * @return true when the click was refused.
 */
function refuseWhileGrassLoads(app: UserAnalyticsApp): boolean {
  if (!app.grassGate.isLoading()) return false;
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
 * whatever else the page asks for (otherwise a click on the 📊 would wait
 * behind some fifteen requests of the popover it closed).
 */
function previewManagers(app: UserAnalyticsApp) {
  const main = app.rateLimiter.group(PREVIEW_TURN.main);
  const feed = app.rateLimiter.group(PREVIEW_TURN.feed);
  return {
    main: new AnalyticsDataManager(app.db, main.limiter),
    feed: new AnalyticsDataManager(app.db, feed.limiter),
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
export function injectButton(app: UserAnalyticsApp): void {
  // Priority 1: H1 containing the username
  let targetElement = null;
  const h1s = document.querySelectorAll('h1');

  // Heuristic: The user name H1 usually matches the title or context
  for (const h1 of h1s) {
    if (h1.textContent.includes(app.context.targetUser.name)) {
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
    actAsButton(btn, 'Open the analytics dashboard');
    btn.innerHTML = '📊';
    btn.style.margin = '0'; // Reset margin since container has it

    // Hover/click preview popover, in place of a `title` tooltip: data
    // (recent uploads + activity distribution) is fetched real-time via the
    // injected callbacks. Section B (activity) loads in the background.
    const preview = previewManagers(app);
    const previewPopover = createDashboardPreviewPopover({
      anchor: btn,
      fetchPosts: () =>
        preview.main.getRecentPostsPreview(
          app.context.targetUser,
          RECENT_POSTS_LIMIT,
        ),
      fetchActivity: () =>
        preview.feed.getActivityDistribution(
          app.context.targetUser,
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
            activityTypeIndexUrl(type, app.context.targetUser))
          : activityTypeIndexUrl(
              type,
              app.context.targetUser,
              dist.oldestAnchorByType[type],
            ),
      // Background pass: escalate mintagged (orange) → abandoned (red) for
      // uploads whose v2 landed well after v1 (left under-tagged).
      fetchAbandoned: postIds => preview.feed.getAbandonedPostIds(postIds),
      // Newest-200 "At a glance" (1 piestats-cached request; the dashboard
      // card shows the lifetime view instead).
      fetchSummary: () => buildRecentSummary(app, preview.main),
      // A summary tag's uploader ranking (one report, cached per page).
      loadTagRank: tag =>
        preview.main.getTagRankCard(app.context.targetUser.name, tag),
      // The profile card on top: the page's facts at once,
      // the rest from the rows, two reports or four counts.
      onVisibleChange: preview.onVisibleChange,
      rowsVersion: () =>
        app.dataManager.rowsVersion(parseInt(app.context.targetUser.id || '0')),
      // It opens whole, by a hover as by a press: the status line says
      // how far its sections are meanwhile.
      onLoading: progress => notePreviewLoading(app, progress),
      profileCard: {
        header: () => profileCardHeader(app),
        load: async () => {
          const user = app.context.targetUser;
          const total =
            app.totalPostCount ??
            (await app.dataManager.getTotalPostCount(user));
          return preview.main.getProfileCard(user, total, (stored, all) =>
            syncsBeforeOpening(stored, all, app.settings.getSyncThreshold()),
          );
        },
      },
    });
    // Hoist so updateHeaderStatus() can attach the 📋 next to the gear.
    app.previewPopover = previewPopover;

    app.reportBtn = btn;
    app.nameReportButton();

    // A desktop set to it (the default; ⚙ offers the 📋 button in its
    // place) opens the popover once the pointer rests on the icon
    // (PREVIEW_HOVER_REST_MS, debounced on movement): loaded first, the
    // status line saying how far it is, and given up when the pointer
    // leaves before it shows. The setting is read at each event, so a
    // change needs no new wiring. A touch screen has no hover: its way in
    // is the 📋 (isTouchDevice, as the other touch-only paths).
    let hoverTimer: ReturnType<typeof setTimeout> | null = null;
    const dropHoverTimer = () => {
      if (hoverTimer !== null) clearTimeout(hoverTimer);
      hoverTimer = null;
    };
    const waitForRest = () => {
      dropHoverTimer();
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        if (previewByHover(app)) previewPopover.show();
      }, PREVIEW_HOVER_REST_MS);
    };
    btn.addEventListener('mouseenter', () => {
      if (!previewByHover(app)) return;
      // Cursor back on the icon during the grace/fade window: keep the
      // open popover alive instead of letting it close and re-load.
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
      if (previewByHover(app)) previewPopover.scheduleHide();
    });

    btn.onclick = async e => {
      e.preventDefault();
      e.stopPropagation();
      dropHoverTimer();

      // Wait for the initial sync-status check before reading
      // isFullySynced / totalPostCount (avoids racing the first check after
      // a page refresh, which would see the constructor's placeholder).
      if (app.initialStatusCheck) {
        try {
          await app.initialStatusCheck;
        } catch {
          // updateHeaderStatus has logged it; the click goes on without it.
        }
      }

      // Tiny uploaders: the full dashboard adds little over the preview, so
      // skip the heavy sync/modal and show the pinned popover instead.
      const total = app.totalPostCount;
      if (total !== null && total <= CONFIG.MAX_PREVIEW_ONLY_UPLOADS) {
        previewPopover.show({pinned: true});
        return;
      }

      // Grass first: no sync or dashboard while the graph loads.
      if (refuseWhileGrassLoads(app)) return;

      // Normal path: dismiss any hover popover, sync if needed, open modal.
      previewPopover.hide({keepEntry: true});
      if (app.isFullySynced === false) {
        try {
          await app.performPartialSync(btn, false);
        } catch (err) {
          log.error('Auto-sync failed', {error: err});
        }
      }
      app.toggleModal(true);
    };
    wireGrassLock(app, btn);
    container.appendChild(btn);

    // The 📋 mini-report button (a touch screen's, and a desktop's set to
    // it) lives in updateHeaderStatus(), sized to match and sitting right
    // after the ⚙️ sync-settings gear.

    // Status Text (Mobile/Compact friendly)
    const statusText = document.createElement('div');
    statusText.id = `${app.modalId}-header-status`;
    statusText.style.fontSize = '0.5em'; // Relative to H1
    statusText.style.fontWeight = 'normal';
    statusText.style.color = 'var(--di-text-muted, #888)';
    statusText.style.marginLeft = '12px';
    statusText.style.lineHeight = '1.2';
    statusText.innerHTML = ''; // Init empty
    container.appendChild(statusText);

    targetElement.appendChild(container);

    // Initial Status Check: kick off but also expose the promise so the
    // button click handler can await it before deciding whether to trigger
    // an auto-sync. Without this, a click placed before the check resolves
    // sees the constructor's placeholder (isFullySynced = false) and fires
    // performPartialSync even on already-synced users.
    app.initialStatusCheck = app.updateHeaderStatus();
    void app.initialStatusCheck;
  } else {
    log.warn('Could not find H1 to inject analytics button');
  }
}

/** What a sync writes on the status line, while it runs and at its end. */
export interface StatusProgress {
  /** The first row, beside the buttons: the stage and how far it is. */
  head: string;
  /** The second row: what the stage is doing now. */
  sub: string;
  color: string;
  /** The sync still runs: the line is its progress alone, without buttons. */
  running?: boolean;
}

/** The line's two texts. Its buttons sit between them. */
interface StatusTexts {
  head: HTMLElement;
  sub: HTMLElement;
}

/** The hover text of the line while a sync writes on it. */
const SYNC_RUNNING_TITLE = 'The sync stops if this page is closed.';

/**
 * Draws the line anew: the first text with ⚙, 🧩 and 📋 on a row, the
 * second text under them.
 */
function buildStatusFrame(app: UserAnalyticsApp, line: HTMLElement) {
  const refocus = keepButtonFocus(line);
  const row = el('div', 'di-status-row');
  const head = el('span', 'di-status-head');
  row.appendChild(head);

  const settingBtn = el('span', 'di-status-btn', '⚙️');
  settingBtn.title = 'Dashboard settings';
  actAsButton(settingBtn, 'Dashboard settings');
  settingBtn.setAttribute('aria-haspopup', 'dialog');
  settingBtn.onclick = e => {
    e.stopPropagation();
    e.preventDefault();
    // A click from the keyboard (Enter / Space) has no click count.
    app.showSyncSettingsPopover(settingBtn, e.detail === 0);
  };
  row.appendChild(settingBtn);
  markUpdateOn(settingBtn);
  app.settingBtn = settingBtn;
  // A rebuilt line drops the 🧩 the editor hangs from.
  closeLayoutEditor();
  row.appendChild(buildLayoutButton(app));

  const miniReport = app.buildMiniReportButton();
  if (miniReport) row.appendChild(miniReport);

  const sub = el('div', 'di-status-sub');
  line.replaceChildren(row, sub);
  refocus();
  return {head, sub};
}

/** The line's texts as they stand, or a new frame when something else holds it. */
function statusTexts(app: UserAnalyticsApp, line: HTMLElement): StatusTexts {
  const head = line.querySelector<HTMLElement>('.di-status-head');
  const sub = line.querySelector<HTMLElement>('.di-status-sub');
  return head && sub ? {head, sub} : buildStatusFrame(app, line);
}

function writeStatus(
  line: HTMLElement,
  texts: StatusTexts,
  status: StatusProgress,
): void {
  texts.head.textContent = status.head;
  // A non-breaking space: an empty row would let the line shrink.
  texts.sub.textContent = status.sub || '\u00a0';
  line.style.color = status.color;
  // The first text sits in a heading, whose children Danbooru colours
  // itself: the line's colour does not reach it.
  texts.head.style.color = status.color;
  line.classList.toggle('di-status-running', !!status.running);
}

/**
 * Writes the status line beside the profile's name. With `progress`, a
 * sync's two texts, in place; the buttons are away while it runs. Without,
 * how the stored posts stand, on a line drawn anew.
 */
export async function updateHeaderStatus(
  app: UserAnalyticsApp,
  progress: StatusProgress | null,
) {
  const line = document.getElementById(`${app.modalId}-header-status`);
  if (!line) return;

  if (progress) {
    writeStatus(line, statusTexts(app, line), progress);
    line.title = progress.running ? SYNC_RUNNING_TITLE : '';
    return;
  }

  // Reuse the app's manager: it carries the shared rate limiter, so these
  // count queries stay under TabCoordinator's multi-tab split and the 429
  // global backoff. A local `new AnalyticsDataManager(this.db)` would
  // get its own token bucket and fire straight through both.
  const stats = await app.dataManager.getSyncStats(app.context.targetUser);

  // Use Robust Total Fetching
  const total = await app.dataManager.getTotalPostCount(app.context.targetUser);
  app.totalPostCount = total;

  const count = stats.count;

  // Dynamic Sync Threshold
  const tolerance = app.settings.getSyncThreshold();
  // total === 0: user has never uploaded, so vacuously fully synced.
  // Suppresses auto-sync on menu click (would otherwise 404 on /random).
  const isSynced = total === 0 || (await rowsCurrent(app, count, tolerance));
  app.isFullySynced = isSynced; // Store state for auto-sync check

  const lastSync = lastSyncDay(app.context.targetUser.id);
  writeStatus(
    line,
    buildStatusFrame(app, line),
    idleStatus({
      count,
      total,
      isSynced,
      lastSync: stats.lastSync ? lastSync : null,
      stopped: app.syncShort === 'failed',
    }),
  );
  line.title = `Last synced: ${lastSync}`;
}

/** How the stored posts stand, as the line says it between syncs. */
function idleStatus(given: {
  count: number;
  total: number;
  isSynced: boolean;
  /** The day of the last whole sync, null when there was none. */
  lastSync: string | null;
  /** This page's last sync ended short of the total. */
  stopped: boolean;
}): StatusProgress {
  const {count, total, isSynced, lastSync, stopped} = given;
  const reach = `${count.toLocaleString()} / ${total.toLocaleString()}`;
  const unsynced =
    count === 0 ? 'Not synced yet · click 📊' : 'Not fully synced · click 📊';
  const whole = isSynced && lastSync !== null;
  if (total === 0 || whole) {
    return {
      head: total === 0 ? 'No uploads' : `Synced: ${reach}`,
      sub: whole ? `Last sync: ${lastSync}` : unsynced,
      color: STATUS_OK,
    };
  }
  if (stopped && !isSynced) {
    return {
      head: count > 0 ? `Sync stopped at ${reach}` : 'Sync failed',
      sub: count > 0 ? 'Click 📊 to resume' : 'Click 📊 to try again',
      color: STATUS_ERROR,
    };
  }
  return {head: `Synced: ${reach}`, sub: unsynced, color: STATUS_DUE};
}

/**
 * Whether the stored rows are the user's uploads, but for `tolerance`.
 * Enough of them may still be ones no finished sync stands behind; the
 * next 📊 click then syncs first, as for missing ones.
 */
async function rowsCurrent(
  app: UserAnalyticsApp,
  count: number,
  tolerance: number,
): Promise<boolean> {
  const total = app.totalPostCount ?? 0;
  if (count < total - tolerance) return false;
  const user = app.context.targetUser;
  return !(await app.dataManager.needsRepairSync(user, total));
}

/** Writes the preview's loading on the status line; null ends it. */
function notePreviewLoading(
  app: UserAnalyticsApp,
  progress: PreviewLoading | null,
): void {
  if (!progress) {
    app.previewNote?.end();
    app.previewNote = null;
    return;
  }
  const line = document.getElementById(`${app.modalId}-header-status`);
  if (!line) return;
  app.previewNote ??= showStatusNote(line, STATUS_BUSY);
  app.previewNote.set(
    `Loading preview · ${progress.done} / ${progress.total}`,
    progress.waiting ? `Waiting for ${progress.waiting}…` : '',
  );
}

/** What the profile card draws before it loads: the page's facts. */
function profileCardHeader(app: UserAnalyticsApp): ProfileCardHeader {
  const user = app.context.targetUser;
  const total = app.totalPostCount;
  return {
    name: user.name.replace(/_/g, ' '),
    searchName: user.name.replace(/ /g, '_'),
    total,
    nextMilestone:
      total === null ? null : app.dataManager.getNextMilestone(total, 'auto'),
  };
}

async function buildRecentSummary(
  app: UserAnalyticsApp,
  dataManager: AnalyticsDataManager,
) {
  const user = app.context.targetUser;
  const total =
    app.totalPostCount ?? (await app.dataManager.getTotalPostCount(user));
  const input = await buildRecentSummaryInput(dataManager, user, total);
  return buildProfileSummary(input, Date.now(), 'recent');
}

/**
 * Whether a mouse resting on 📊 opens the preview popover: a desktop whose
 * viewer left the setting at its default. Otherwise the 📋 does.
 */
function previewByHover(app: UserAnalyticsApp): boolean {
  return !isTouchDevice() && app.settings.getPreviewOpen() === 'hover';
}

/** 📊 says what it opens where no popover under the mouse does. */
export function nameReportButton(app: UserAnalyticsApp): void {
  if (!app.reportBtn) return;
  if (previewByHover(app)) app.reportBtn.removeAttribute('title');
  else app.reportBtn.title = REPORT_BUTTON_TITLE;
}

/**
 * The 📋 mini-report button, sized to the ⚙️ sync-settings gear and placed
 * after it in the header status row: the preview popover's way in, pinned,
 * on a touch screen and on a desktop set to it in ⚙.
 * Returns null where a hover opens the popover, or
 * before the preview popover has been created.
 */
export function buildMiniReportButton(
  app: UserAnalyticsApp,
): HTMLSpanElement | null {
  if (!app.previewPopover || previewByHover(app)) return null;
  const reportBtn = document.createElement('span');
  reportBtn.className = 'di-status-btn';
  actAsButton(reportBtn, 'Open the preview');
  reportBtn.title = 'Preview';
  reportBtn.textContent = '📋';
  reportBtn.onclick = e => {
    e.stopPropagation();
    e.preventDefault();
    app.previewPopover?.show({pinned: true});
  };
  return reportBtn;
}

/** The 🧩's red dot, while a widget a release added is not yet seen. */
export function syncLayoutDot(btn: HTMLElement): void {
  const fresh = loadDashboardLayout(USER_WIDGETS.map(w => w.id)).fresh.size > 0;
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
export function toggleLayoutEditor(
  app: UserAnalyticsApp,
  anchor: HTMLElement,
): void {
  // One popover of the status line at a time, as ⚙ closes the editor:
  // 🧩's click stops before their outside-click handlers hear it.
  document.getElementById('danbooru-grass-sync-settings')?.remove();
  app.previewPopover?.hide();
  const ids = USER_WIDGETS.map(w => w.id);
  const layout = loadDashboardLayout(ids);
  const total = app.totalPostCount;
  const save = (state: LayoutEditorState) =>
    saveDashboardLayout({
      order: state.order,
      hidden: state.hidden,
      seen: ids,
    });
  save(layout);
  const dark =
    resolveEffectiveDashboardTheme(app.settings.getDarkMode()) === 'dark';
  toggleEditorAt({
    anchor,
    items: USER_WIDGETS.map(w => ({
      id: w.id,
      title: w.title,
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
function buildLayoutButton(app: UserAnalyticsApp): HTMLElement {
  const btn = document.createElement('span');
  btn.className = 'di-status-btn di-status-layout-btn';
  btn.textContent = '🧩';
  btn.title = 'Dashboard widgets';
  actAsButton(btn, 'Choose dashboard widgets');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  app.syncLayoutDot(btn);
  const open = (e: Event) => {
    // As the gear's: the status line sits by the 📊 entry button.
    e.stopPropagation();
    e.preventDefault();
    btn.querySelector('.di-status-layout-dot')?.remove();
    app.toggleLayoutEditor(btn);
  };
  btn.addEventListener('click', open);
  return btn;
}
