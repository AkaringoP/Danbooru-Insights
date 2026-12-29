/**
 * The tag dashboard's header: the tag's name and dates on the left, the
 * controls of the whole dashboard on the right.
 */
import {accountDayOf} from '../core/monthly-report';
import type {TagAnalyticsMeta} from '../types';
import {siteDayLinkHtml} from '../ui/seasonal-backdrop';
import {markUpdateOn} from '../ui/update-notice';
import {escapeHtml} from '../utils';

const UPDATE_ID = 'tag-analytics-update-btn';
const SETTINGS_ID = 'tag-analytics-settings-btn';
const RESET_ID = 'tag-analytics-reset-btn';
const NOTE_ID = 'di-tag-refreshing';

const controlHtml = (id: string, icon: string, title: string): string =>
  `<button type="button" id="${id}" class="di-dash-btn" title="${title}" aria-label="${title}">${icon}</button>`;

/** The header's markup; {@link wireTagHeader} gives its buttons their work. */
export function tagHeaderHtml(
  tagData: TagAnalyticsMeta,
  categoryLabel: string,
): string {
  const day = (at: string | number | undefined) =>
    (at && accountDayOf(at)) || 'N/A';
  return `
      <div class="di-tag-header">
          <div class="di-tag-header-about">
              <h2 class="di-tag-title" data-category="${tagData.category}">${escapeHtml(tagData.name.replace(/_/g, ' '))}</h2>
              <div class="di-tag-header-meta">
                  <span class="di-category-badge">${categoryLabel}</span>
                  <span class="di-tag-header-date">Created: ${day(tagData.created_at)}</span>
                  <span class="di-tag-header-date di-tag-header-date-updated" id="tag-updated-at">Updated: ${day(tagData.updatedAt)}</span>
                  <span id="${NOTE_ID}" class="di-tag-refreshing" role="status"></span>
              </div>
          </div>
          ${siteDayLinkHtml()}
          <div class="di-tag-header-controls">
              <label class="di-tag-header-nsfw">
                  <input type="checkbox" id="tag-analytics-nsfw-toggle">
                  Enable NSFW
              </label>
              ${controlHtml(UPDATE_ID, '🔄', 'Get the newest posts')}
              ${controlHtml(SETTINGS_ID, '⚙️', 'Tag dashboard settings')}
              ${controlHtml(RESET_ID, '🗑️', "Reset this tag's data")}
          </div>
      </div>
    `;
}

export interface TagHeaderActions {
  update: () => void;
  settings: (button: HTMLElement) => void;
  reset: () => void;
}

export function wireTagHeader(actions: TagHeaderActions): void {
  const on = (id: string, work: (button: HTMLElement) => void) => {
    const button = document.getElementById(id);
    if (!button) return;
    button.onclick = e => {
      // A click outside the settings popover closes it.
      e.stopPropagation();
      work(button);
    };
  };
  on(UPDATE_ID, actions.update);
  on(SETTINGS_ID, actions.settings);
  on(RESET_ID, actions.reset);
  const settings = document.getElementById(SETTINGS_ID);
  if (settings) markUpdateOn(settings);
}

/**
 * Says beside the dates how the newest data comes along ('' for nothing),
 * and keeps 🔄 from being asked twice.
 */
export function showTagUpdateNote(text: string, busy: boolean): void {
  const note = document.getElementById(NOTE_ID);
  if (note) note.textContent = text;
  const button = document.getElementById(UPDATE_ID);
  if (button instanceof HTMLButtonElement) button.disabled = busy;
}
