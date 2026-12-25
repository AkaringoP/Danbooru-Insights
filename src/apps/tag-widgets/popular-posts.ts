/**
 * Popular Posts (tag dashboard, v10): one post of the tag at a time, the
 * best scored of the last month (shown first; a tag without any then gives
 * way to the best of all), of all, or a random one,
 * picked from a menu, by rating: G / S and, with NSFW on, Q / E, as the
 * user dashboard's card. The dashboard's
 * Trending(3d) already shows the last three days. One request per choice,
 * kept by the app for the open; 🔄 asks for another random post.
 */
import {accountDayOf} from '../../core/monthly-report';
import {characterLabel, getBestThumbnailUrl} from '../../utils';
import {THUMB_FALLBACK_CLASS} from '../../ui/thumb-fallback';
import {
  popularPostsSearch,
  type PopularPostMode,
  type PopularPostRating,
} from '../tag-analytics-data';
import type {DanbooruPost} from '../../types';

/** The card's choices, kept by the app across redraws of the dashboard. */
export interface PopularPostsState {
  mode: PopularPostMode;
  rating: PopularPostRating;
  /** The viewer picked the mode, so an empty answer stands. */
  picked?: boolean;
}

export interface PopularPostsOptions {
  tagName: string;
  state: PopularPostsState;
  nsfwEnabled: boolean;
  /**
   * One post, `null` when there is none; rejects when it could not be
   * asked. `fresh` asks again instead of reusing the open's answer.
   */
  fetch: (
    mode: PopularPostMode,
    rating: PopularPostRating,
    fresh: boolean,
  ) => Promise<DanbooruPost | null>;
}

const MODES: Array<{value: PopularPostMode; label: string}> = [
  {value: 'month', label: '📅 Popular this month'},
  {value: 'all', label: '🏆 Most popular of all'},
  {value: 'random', label: '🎲 Random post'},
];

const RATING_LABELS: Record<string, string> = {
  g: 'General',
  s: 'Sensitive',
  q: 'Questionable',
  e: 'Explicit',
};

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

function tagLine(
  icon: string,
  label: string,
  tags?: string,
  write = (name: string) => name.replace(/_/g, ' '),
): HTMLElement[] {
  if (!tags) return [];
  const names = tags.split(' ').filter(Boolean);
  const shown = names
    .slice(0, 5)
    .map(name => write(name))
    .join(', ');
  const line = el('div', '');
  line.append(`${icon} `, el('strong', '', `${label}:`));
  line.append(` ${shown}${names.length > 5 ? '…' : ''}`);
  return [line];
}

function detailLine(icon: string, label: string, value: string): HTMLElement {
  const line = el('div', '');
  line.append(`${icon} ${label}: `, el('strong', '', value));
  return line;
}

/** The ratings in the tabs' order; the last two show with NSFW on. */
const RATINGS: readonly PopularPostRating[] = ['g', 's', 'q', 'e'];
const isNsfwRating = (rating: PopularPostRating) =>
  rating === 'q' || rating === 'e';

/** Why the card has no post of `rating` in `mode`. */
function noPostText(mode: PopularPostMode, rating: PopularPostRating): string {
  const kind = RATING_LABELS[rating];
  return mode === 'month'
    ? `No ${kind} posts in the last month.`
    : `No ${kind} posts.`;
}

/**
 * `post` null: the tag has none (`none` says so); `'failed'`: it could not
 * be asked.
 */
function drawPost(
  content: HTMLElement,
  post: DanbooruPost | null | 'failed',
  none: string,
): void {
  content.replaceChildren();
  if (!post || post === 'failed') {
    content.append(
      el(
        'div',
        'di-popular-empty',
        post === 'failed' ? 'Could not load the post. 🔄 tries again.' : none,
      ),
    );
    return;
  }
  const link = `/posts/${post.id}`;
  const layout = el('div', 'di-popular-layout');
  const thumb = el('a', 'di-popular-thumb di-tag-popular-thumb');
  thumb.href = link;
  thumb.target = '_blank';
  thumb.dataset.rating = post.rating;
  // A post whose picture this viewer may not see comes without one.
  const img = el('img', `di-popular-thumb-img ${THUMB_FALLBACK_CLASS}`);
  img.src = getBestThumbnailUrl(post);
  img.alt = `Post #${post.id}`;
  thumb.append(img);

  const info = el('div', 'di-popular-info');
  const title = el('div', 'di-popular-title');
  const titleLink = el('a', 'di-popular-title-link', `Post #${post.id}`);
  titleLink.href = link;
  titleLink.target = '_blank';
  title.append(titleLink);
  const details = el('div', 'di-popular-details');
  details.append(
    el('div', '', `📅 ${accountDayOf(post.created_at) ?? ''}`),
    detailLine('❤️', 'Score', String(post.score ?? 0)),
    detailLine('⭐', 'Favs', String(post.fav_count ?? '?')),
    detailLine('🤔', 'Rating', RATING_LABELS[post.rating] ?? post.rating),
  );
  const tags = el('div', 'di-popular-tags');
  tags.append(
    ...tagLine('🎨', 'Artist', post.tag_string_artist),
    ...tagLine('©️', 'Copyright', post.tag_string_copyright),
    ...tagLine('👤', 'Character', post.tag_string_character, characterLabel),
  );
  if (tags.childElementCount > 0) details.append(tags);
  info.append(title, details);
  layout.append(thumb, info);
  content.append(layout);
}

function ratingButton(rating: PopularPostRating): HTMLButtonElement {
  const b = el('button', 'di-tag-popular-tab', rating.toUpperCase());
  b.type = 'button';
  b.title = RATING_LABELS[rating];
  b.dataset.rating = rating;
  return b;
}

/**
 * Draws Popular Posts into `host`. `onNsfwChange` follows the dashboard's
 * NSFW switch (Q and E show only while it is on); `destroy`
 * empties the host and drops any answer still on its way.
 */
export function mountPopularPosts(
  host: HTMLElement,
  opts: PopularPostsOptions,
): {destroy: () => void; onNsfwChange: (enabled: boolean) => void} {
  const {state} = opts;
  let generation = 0;
  if (!opts.nsfwEnabled && isNsfwRating(state.rating)) state.rating = 'g';

  const card = el('div', 'di-card-sm di-tag-popular');
  const head = el('div', 'di-tag-popular-head');
  const select = el('select', 'di-popular-select di-tag-popular-select');
  select.setAttribute('aria-label', 'Post to show');
  for (const m of MODES) {
    const option = el('option', '', m.label);
    option.value = m.value;
    select.append(option);
  }
  select.value = state.mode;
  const refresh = el('button', 'di-tag-popular-icon', '🔄');
  refresh.type = 'button';
  refresh.title = 'Another random post';
  refresh.setAttribute('aria-label', 'Another random post');
  const more = el('a', 'di-tag-popular-icon', '↗');
  more.target = '_blank';
  more.title = 'Search these posts';
  more.setAttribute('aria-label', 'Search these posts');
  const picker = el('div', 'di-tag-popular-picker');
  picker.append(select, refresh, more);

  const tabs = el('div', 'di-tag-popular-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Rating');
  const ratingBtns = RATINGS.map(ratingButton);
  tabs.append(...ratingBtns);
  head.append(picker, tabs);

  const content = el('div', 'di-tag-popular-content');
  card.append(head, content);
  host.replaceChildren(card);

  // The last answer could not be had: 🔄 asks again, whatever the mode.
  let failed = false;
  const sync = (nsfwOn: boolean) => {
    const random = state.mode === 'random';
    refresh.hidden = !random && !failed;
    const label = random ? 'Another random post' : 'Try again';
    refresh.title = label;
    refresh.setAttribute('aria-label', label);
    ratingBtns.forEach((b, i) => {
      b.hidden = isNsfwRating(RATINGS[i]) && !nsfwOn;
      b.setAttribute('aria-pressed', String(RATINGS[i] === state.rating));
    });
    more.href = `/posts?tags=${encodeURIComponent(
      popularPostsSearch(opts.tagName, state.mode, state.rating),
    )}`;
  };

  const show = async (fresh: boolean) => {
    const mine = ++generation;
    content.classList.add('di-tag-popular-content--loading');
    if (!content.firstChild) {
      content.append(el('div', 'di-popular-loading', 'Loading…'));
    }
    const post = await opts
      .fetch(state.mode, state.rating, fresh)
      .catch(() => 'failed' as const);
    if (mine !== generation) return;
    // Only a month that has no post gives way; one that could not be asked
    // stays the choice and is asked again.
    if (!post && state.mode === 'month' && !state.picked) {
      state.mode = select.value = 'all';
      sync(nsfwOn);
      void show(false);
      return;
    }
    content.classList.remove('di-tag-popular-content--loading');
    failed = post === 'failed';
    sync(nsfwOn);
    drawPost(content, post, noPostText(state.mode, state.rating));
  };

  let nsfwOn = opts.nsfwEnabled;
  select.addEventListener('change', () => {
    state.mode = select.value as PopularPostMode;
    state.picked = true;
    sync(nsfwOn);
    void show(false);
  });
  refresh.addEventListener('click', () => void show(true));
  tabs.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const rating = b.dataset.rating as PopularPostRating;
    if (rating === state.rating) return;
    state.rating = rating;
    sync(nsfwOn);
    void show(false);
  });

  sync(nsfwOn);
  void show(false);

  return {
    destroy() {
      generation++;
      host.replaceChildren();
    },
    onNsfwChange(enabled: boolean) {
      nsfwOn = enabled;
      const was = state.rating;
      if (!enabled && isNsfwRating(was)) state.rating = 'g';
      sync(nsfwOn);
      if (was !== state.rating) void show(false);
    },
  };
}
