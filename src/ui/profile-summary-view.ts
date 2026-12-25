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

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A small arrow pointing down: the sign of a menu. */
function chevron(): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'di-ps-detail-arrow');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M2.5 4.5 6 8l3.5-3.5');
  svg.append(path);
  return svg;
}

/**
 * An arrow at the card's top right that opens the list of lengths under
 * it. The list closes on a choice, Escape (which stops here: the dashboard
 * stays open), a press elsewhere, and a focus that leaves it; ↑ ↓ Home End
 * move among its items.
 */
function detailMenu(menu: SummaryDetailMenu): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'di-ps-detail';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'di-ps-detail-btn';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.append(chevron());
  const list = document.createElement('div');
  list.className = 'di-ps-detail-menu';
  list.setAttribute('role', 'menu');
  list.setAttribute('aria-label', 'How much At a glance says');
  list.hidden = true;

  let value = menu.value;
  const items = menu.options.map(option => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'di-ps-detail-item';
    item.setAttribute('role', 'menuitemradio');
    item.dataset.value = option.value;
    item.textContent = option.label;
    return item;
  });
  const mark = () => {
    const chosen = menu.options.find(o => o.value === value);
    button.setAttribute(
      'aria-label',
      `How much At a glance says: ${chosen?.label ?? value}`,
    );
    for (const item of items) {
      item.setAttribute('aria-checked', String(item.dataset.value === value));
    }
  };

  let opened: AbortController | null = null;
  const close = (refocus: boolean) => {
    if (!opened) return;
    opened.abort();
    opened = null;
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  };
  const open = () => {
    opened = new AbortController();
    const listening = {signal: opened.signal, capture: true};
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    (items.find(item => item.dataset.value === value) ?? items[0])?.focus();
    // Captured: the key that closes the list must not close the dashboard,
    // and a press elsewhere is seen whatever it lands on.
    document.addEventListener(
      'keydown',
      e => {
        // The card went with its dashboard while the list was open (the
        // browser's back): the key is not the list's any more.
        if (!wrap.isConnected) return close(false);
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
      },
      listening,
    );
    document.addEventListener(
      'pointerdown',
      e => {
        if (!wrap.contains(e.target as Node)) close(false);
      },
      listening,
    );
  };
  // A press on the arrow or on an item must not move the focus: Safari
  // gives it to no button but to the dashboard's window behind, and the
  // `focusout` below then closed the list before the click chose anything.
  wrap.addEventListener('mousedown', e => e.preventDefault());
  // The focus was on an item, which is hidden now: back to the arrow.
  button.addEventListener('click', () => (opened ? close(true) : open()));
  wrap.addEventListener('focusout', e => {
    const next = e.relatedTarget as Node | null;
    if (next && !wrap.contains(next)) close(false);
  });
  list.addEventListener('keydown', e => {
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === 'ArrowDown'
        ? (at + 1) % items.length
        : e.key === 'ArrowUp'
          ? (at + items.length - 1) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    items[to].focus();
  });
  for (const item of items) {
    item.addEventListener('click', () => {
      const chosen = menu.options.find(o => o.value === item.dataset.value);
      close(true);
      if (!chosen || chosen.value === value) return;
      value = chosen.value;
      mark();
      menu.change(chosen.value);
    });
  }
  mark();
  list.append(...items);
  wrap.append(button, list);
  return wrap;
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
  if (menu) head.append(detailMenu(menu));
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
