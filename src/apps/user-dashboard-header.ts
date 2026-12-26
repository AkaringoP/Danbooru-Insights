/**
 * The user dashboard's header, and what stands in the window while there is no
 * report to show: the spinner, an account without uploads, a load that failed.
 */
import {CONFIG} from '../config';
import {siteDayLinkHtml} from '../ui/seasonal-backdrop';
import {setNsfwEnabled} from '../core/settings';
import type {ProgressState, ReportProgress} from './progress-tracker';
import {escapeHtml, getLevelClass} from '../utils';
import {dashboardFooterHtml} from '../ui/dashboard-footer';
import {showToast} from '../ui/toast';
import type {ProfileContext} from '../core/profile-context';
import type {UserAnalyticsApp} from './user-analytics-app';

/** ProfileContext with a guaranteed non-null targetUser (post-validation). */
export type ValidatedProfileContext = ProfileContext & {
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
export function paintLoadingSpinner(content: HTMLElement): ReportProgress {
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
 * Zero-uploads view — renders the header + 📭 empty-state message + footer.
 * Hit when `preTotal === 0 && preStats.count === 0`. The full dashboard
 * render is skipped (several distribution fetchers hit /posts/random.json
 * which 404s on a user with no posts).
 */
export function renderZeroUploadsView(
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
export function renderFailedView(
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

/**
 * Mutable NSFW bridge between the header (which owns the toggle UI) and
 * the mounted widgets. The header writes `enabled`; renderDashboard sets
 * `apply` to pass the change on to every widget mounted so far.
 */
export interface NsfwBus {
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
export function buildDashboardHeader(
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
