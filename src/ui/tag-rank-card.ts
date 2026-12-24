/**
 * At a glance's tag cards (v10): a card over a copyright or character link
 * of the summary with the tag's uploader ranking and this user's share of
 * the tag.
 *
 * A mouse resting {@link OPEN_DELAY_MS} on a link opens it (moving onto the
 * card keeps it; leaving both closes it after {@link CLOSE_DELAY_MS}); a
 * keyboard focus on a link opens it at once (`aria-describedby`); on a touch
 * screen the first tap opens it and a second tap, on the link or on the
 * card, follows the link. Escape, a scroll and a tap elsewhere close it.
 *
 * The card is one element (`#di-tag-rank-card`, `role="tooltip"`) put in
 * `cardHost` — the page's `<body>`, or the preview popover, so the pointer
 * on the card is still inside the popover, or the open dialog the link is
 * in, which covers everything outside it — at viewport coordinates
 * (`position: fixed`). It takes the theme of the summary it belongs to.
 * Built with DOM nodes, never HTML strings.
 */
import type {RankLine, TagRankCardData} from '../core/tag-uploader-rank';
import {sharePercent} from '../utils';
import {isTouchDevice, tapAgainHint} from './two-step-tap';

const CARD_ID = 'di-tag-rank-card';
/** The attribute that marks a link as a tag with a card. */
export const RANK_TAG_ATTR = 'data-di-rank-tag';
const OPEN_DELAY_MS = 300;
const CLOSE_DELAY_MS = 150;
const MARGIN = 8;

export interface TagRankCardOptions {
  /** Loads a tag's card (cached by the caller per page). */
  load(tag: string): Promise<TagRankCardData>;
  /** Where the card element goes; `document.body` by default. */
  cardHost?: HTMLElement;
  /** Ends every listener (the widget's lifetime). */
  signal?: AbortSignal;
}

const fmt = (n: number) => n.toLocaleString('en-US');

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function shareLine(data: TagRankCardData): HTMLElement {
  const {tagPosts, userPosts} = data;
  const line = el('div', 'di-trc-card-share');
  if (userPosts !== null && tagPosts) {
    line.append(
      el('strong', '', sharePercent(userPosts / tagPosts)),
      ` of the tag's ${fmt(tagPosts)} posts (${fmt(userPosts)})`,
    );
  } else if (userPosts !== null) {
    line.textContent = `${fmt(userPosts)} posts of the tag`;
  } else if (tagPosts) {
    line.textContent = `${fmt(tagPosts)} posts in all`;
  } else {
    line.textContent = 'Post counts unavailable.';
  }
  return line;
}

function rankRow(
  rank: string,
  name: string,
  posts: number | null,
  topPosts: number,
  mine: boolean,
): HTMLElement {
  const row = el('div', mine ? 'di-trc-row di-trc-row--me' : 'di-trc-row');
  const bar = el('span', 'di-trc-bar');
  const fill = el('span', 'di-trc-bar-fill');
  // Computed: the share of the top uploader's posts.
  const share = posts !== null && topPosts > 0 ? posts / topPosts : 0;
  fill.style.width = `${Math.min(100, share * 100)}%`;
  bar.append(fill);
  row.append(
    el('span', 'di-trc-pos', rank),
    el('span', 'di-trc-name', name),
    bar,
    el('span', 'di-trc-posts', posts === null ? '—' : fmt(posts)),
  );
  return row;
}

function rankLines(lines: RankLine[], topPosts: number): HTMLElement {
  const list = el('div', 'di-trc-rows');
  for (const line of lines) {
    if (line.kind === 'gap') {
      list.append(el('div', 'di-trc-gap', '⋯'));
    } else if (line.kind === 'row') {
      const {rank, name, posts, isUser} = line.row;
      list.append(rankRow(String(rank), name, posts, topPosts, isUser));
    } else {
      const rank = line.limit ? `>${line.limit}` : '—';
      list.append(rankRow(rank, line.name, line.posts, topPosts, true));
    }
  }
  return list;
}

function rankingPart(data: TagRankCardData): HTMLElement {
  const {ranking} = data;
  if (ranking.state === 'ok') {
    if (!ranking.lines.length) {
      return el('div', 'di-trc-card-note', 'No uploads of this tag.');
    }
    return rankLines(ranking.lines, ranking.topPosts);
  }
  return el(
    'div',
    'di-trc-card-note',
    ranking.state === 'locked'
      ? "Danbooru's rankings need a login. Log in to see this one."
      : 'Danbooru could not return this ranking. It is asked again next time.',
  );
}

/** Fills the card with a tag's data (or its loading state). */
export function renderTagRankCard(
  card: HTMLElement,
  title: string,
  data: TagRankCardData | 'loading' | 'error',
): void {
  card.textContent = '';
  card.append(el('div', 'di-trc-card-title', title));
  if (data === 'loading' || data === 'error') {
    card.append(
      el(
        'div',
        'di-trc-card-note',
        data === 'loading' ? 'Loading ranking…' : 'Ranking unavailable.',
      ),
    );
    return;
  }
  card.append(
    shareLine(data),
    el('div', 'di-trc-card-head', 'Top uploaders of the tag'),
    rankingPart(data),
  );
}

function placeCard(card: HTMLElement, anchor: Element): void {
  const a = anchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const {width, height} = card.getBoundingClientRect();
  const left = Math.min(Math.max(MARGIN, a.left), vw - width - MARGIN);
  const below = a.bottom + 6;
  const top =
    below + height <= vh - MARGIN || a.top - height - 6 < MARGIN
      ? below
      : a.top - height - 6;
  card.style.left = `${Math.max(MARGIN, left)}px`;
  card.style.top = `${top}px`;
}

/**
 * Wires the tag cards to the links marked {@link RANK_TAG_ATTR} inside
 * `container` (delegated, so a redrawn summary keeps them). Returns a
 * `destroy` that removes the card and every listener.
 */
export function attachTagRankCards(
  container: HTMLElement,
  options: TagRankCardOptions,
): {destroy(): void} {
  const ac = new AbortController();
  const signal = ac.signal;
  options.signal?.addEventListener('abort', () => ac.abort(), {once: true});
  const touch = isTouchDevice();
  let card: HTMLElement | null = null;
  let anchor: HTMLAnchorElement | null = null;
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = () => {
    if (openTimer !== null) clearTimeout(openTimer);
    if (closeTimer !== null) clearTimeout(closeTimer);
    openTimer = closeTimer = null;
  };

  const close = () => {
    clearTimers();
    anchor?.removeAttribute('aria-describedby');
    anchor = null;
    card?.remove();
    card = null;
  };

  const ensureCard = (): HTMLElement => {
    if (card) return card;
    card = el('div', 'di-trc-card');
    card.id = CARD_ID;
    card.setAttribute('role', 'tooltip');
    card.addEventListener('mouseenter', () => clearTimers());
    card.addEventListener('mouseleave', () => scheduleClose());
    if (touch) {
      // "Tap again to open" holds on the card too. The press must not take
      // the focus from the link, whose `focusout` would close the card
      // before the click lands on it.
      card.addEventListener('mousedown', e => e.preventDefault());
      card.addEventListener('click', () => anchor?.click());
    }
    return card;
  };

  /** Draws the card's state; a touch screen learns what the next tap does. */
  const draw = (
    node: HTMLElement,
    title: string,
    data: TagRankCardData | 'loading' | 'error',
  ) => {
    renderTagRankCard(node, title, data);
    if (touch) node.append(tapAgainHint());
  };

  const open = (link: HTMLAnchorElement) => {
    clearTimers();
    if (anchor === link && card) return;
    anchor?.removeAttribute('aria-describedby');
    anchor = link;
    const node = ensureCard();
    const theme = container.closest('[data-di-theme]');
    if (theme?.getAttribute('data-di-theme') === 'dark') {
      node.setAttribute('data-di-theme', 'dark');
    } else node.removeAttribute('data-di-theme');
    const tag = link.getAttribute(RANK_TAG_ATTR) ?? '';
    const title = link.textContent ?? tag;
    draw(node, title, 'loading');
    (link.closest('dialog') ?? options.cardHost ?? document.body).appendChild(
      node,
    );
    placeCard(node, link);
    link.setAttribute('aria-describedby', CARD_ID);
    options.load(tag).then(
      data => {
        if (anchor !== link || !card) return;
        draw(card, title, data);
        placeCard(card, link);
      },
      () => {
        if (anchor !== link || !card) return;
        draw(card, title, 'error');
      },
    );
  };

  const scheduleClose = () => {
    if (openTimer !== null) clearTimeout(openTimer);
    openTimer = null;
    if (!card || closeTimer !== null) return;
    closeTimer = setTimeout(close, CLOSE_DELAY_MS);
  };

  const linkOf = (target: EventTarget | null): HTMLAnchorElement | null => {
    if (!(target instanceof Element)) return null;
    const link = target.closest<HTMLAnchorElement>(`a[${RANK_TAG_ATTR}]`);
    return link && container.contains(link) ? link : null;
  };

  const opts = {signal};
  if (!touch) {
    container.addEventListener(
      'mouseover',
      e => {
        const link = linkOf(e.target);
        if (!link) return;
        if (closeTimer !== null) clearTimeout(closeTimer);
        closeTimer = null;
        if (anchor === link) return;
        if (openTimer !== null) clearTimeout(openTimer);
        openTimer = setTimeout(() => open(link), OPEN_DELAY_MS);
      },
      opts,
    );
    container.addEventListener(
      'mouseout',
      e => {
        const link = linkOf(e.target);
        if (!link || link.contains(e.relatedTarget as Node | null)) return;
        scheduleClose();
      },
      opts,
    );
  } else {
    container.addEventListener(
      'click',
      e => {
        const link = linkOf(e.target);
        if (!link || anchor === link) return;
        e.preventDefault();
        open(link);
      },
      opts,
    );
    document.addEventListener(
      'click',
      e => {
        const target = e.target as Node | null;
        if (!card || card.contains(target) || anchor?.contains(target)) return;
        close();
      },
      {signal, capture: true},
    );
  }
  container.addEventListener(
    'focusin',
    e => {
      const link = linkOf(e.target);
      if (link?.matches(':focus-visible')) open(link);
    },
    opts,
  );
  container.addEventListener(
    'focusout',
    e => {
      if (linkOf(e.target) && anchor === e.target) close();
    },
    opts,
  );
  // In the capture phase, and the key stops here: the dashboard and the
  // pinned preview popover close on Escape too (listeners on `document`),
  // and the key that dismisses a card must not also close what it is in.
  document.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || !card) return;
      // Prevented too: a dialog the link is in closes by itself on it.
      e.preventDefault();
      e.stopPropagation();
      close();
    },
    {signal, capture: true},
  );
  window.addEventListener(
    'scroll',
    () => {
      if (card) close();
    },
    {signal, capture: true, passive: true},
  );
  signal.addEventListener('abort', close, {once: true});
  return {destroy: () => ac.abort()};
}
