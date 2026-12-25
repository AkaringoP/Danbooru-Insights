import {escapeHtml} from '../utils';
import {
  APP_VERSION,
  APP_REPO_URL,
  APP_AUTHOR,
  APP_AUTHOR_URL,
} from '../version';

/**
 * Returns the HTML markup for the small credit footer shown at the bottom
 * of both UserAnalyticsApp and TagAnalyticsApp dashboards. Kept as a single
 * helper so any tweak (wording, link, styling) propagates to both apps.
 *
 * @param note An extra line under the credits, as plain text (escaped
 *     here) — e.g. the tag dashboard's time zone note.
 */
export function dashboardFooterHtml(note?: string): string {
  const noteHtml = note
    ? `<div class="di-dashboard-footer-note">${escapeHtml(note)}</div>`
    : '';
  return `
    <div class="di-dashboard-footer">
      <a href="${APP_REPO_URL}" target="_blank" rel="noopener" class="di-dashboard-footer-link">
        DanbooruInsights v${APP_VERSION}
      </a>
      <span class="di-dashboard-footer-sep">·</span>
      <span>made by <a href="${APP_AUTHOR_URL}" target="_blank" rel="noopener" class="di-dashboard-footer-link">${APP_AUTHOR}</a></span>
      ${noteHtml}
    </div>
  `;
}
