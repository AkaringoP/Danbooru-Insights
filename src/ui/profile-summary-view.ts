/**
 * "At a glance" rendering, shared by two hosts:
 *  - the dashboard card ({@link mountProfileSummaryCard}) — a full-width card
 *    above the summary grid, built from every synced upload;
 *  - the preview popover's top section — the newest-200 view (the popover
 *    calls {@link renderSummaryText} into its own container).
 *
 * Built with DOM nodes (textContent / setAttribute), never HTML strings, so
 * tag names and titles cannot inject markup.
 */
import type {ProfileSummary, SummaryDetail, SummaryPart} from '../types';
import {RANK_TAG_ATTR} from './tag-rank-card';

const CARD_CLASS = 'di-ps-card';

function renderPart(part: SummaryPart): Node {
  if (!part.href && !part.title && !part.severity) {
    return document.createTextNode(part.text);
  }
  const el = document.createElement(part.href ? 'a' : 'span');
  el.textContent = part.text;
  if (part.title) el.setAttribute('title', part.title);
  if (part.href) {
    el.setAttribute('href', part.href);
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener');
    if (part.tag) el.setAttribute(RANK_TAG_ATTR, part.tag);
    el.className = part.severity
      ? `di-ps-flag di-ps-tone--${part.severity}`
      : part.category
        ? `di-ps-link di-ps-tag--${part.category}`
        : 'di-ps-link';
  } else if (part.severity) {
    el.className = `di-ps-tone--${part.severity}`;
  }
  return el;
}

/**
 * Replaces `container`'s content with the summary lines (one per line, an
 * empty line between them when the summary is `spaced`).
 */
export function renderSummaryText(
  container: HTMLElement,
  summary: ProfileSummary,
): void {
  container.textContent = '';
  summary.lines.forEach((line, i) => {
    for (let breaks = i ? (summary.spaced ? 2 : 1) : 0; breaks > 0; breaks--) {
      container.appendChild(document.createElement('br'));
    }
    for (const part of line) container.appendChild(renderPart(part));
  });
}

/** The card's menu of how much it says, and what a choice does. */
export interface SummaryDetailMenu {
  value: SummaryDetail;
  options: ReadonlyArray<{value: SummaryDetail; label: string}>;
  change(next: SummaryDetail): void;
}

/** A native menu at the card's top right: it opens as the system's own. */
function detailSelect(menu: SummaryDetailMenu): HTMLSelectElement {
  const select = document.createElement('select');
  select.className = 'di-ps-detail';
  select.setAttribute('aria-label', 'How much At a glance says');
  for (const {value, label} of menu.options) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.selected = value === menu.value;
    select.append(option);
  }
  select.addEventListener('change', () => {
    const chosen = menu.options.find(o => o.value === select.value);
    if (chosen) menu.change(chosen.value);
  });
  return select;
}

/**
 * Inserts the dashboard card as the first child of `parent` (above the
 * summary grid). Returns the card, or null for an empty summary. With
 * `menu`, the card's head carries the choice of how much it says.
 */
export function mountProfileSummaryCard(
  parent: HTMLElement,
  summary: ProfileSummary,
  menu?: SummaryDetailMenu,
): HTMLElement | null {
  if (!summary.lines.length) return null;
  const card = document.createElement('div');
  card.className = CARD_CLASS;

  const icon = document.createElement('div');
  icon.className = 'di-ps-icon';
  icon.textContent = '🔎';
  const body = document.createElement('div');
  body.className = 'di-ps-body';
  const label = document.createElement('div');
  label.className = 'di-ps-label';
  label.textContent = 'At a glance';
  const text = document.createElement('div');
  text.className = 'di-ps-text';
  renderSummaryText(text, summary);

  const head = document.createElement('div');
  head.className = 'di-ps-head';
  head.append(label);
  if (menu) head.append(detailSelect(menu));
  body.append(head, text);
  card.append(icon, body);
  parent.insertBefore(card, parent.firstChild);
  return card;
}

/** Re-renders an already-mounted dashboard card in place. */
export function updateProfileSummaryCard(
  root: ParentNode,
  summary: ProfileSummary,
): void {
  const text = root.querySelector<HTMLElement>(`.${CARD_CLASS} .di-ps-text`);
  if (text && summary.lines.length) renderSummaryText(text, summary);
}
