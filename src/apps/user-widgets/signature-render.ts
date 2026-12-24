/**
 * Signature Characters' drawing: the lead tag in a sentence with its
 * picture, three totals, the two lists (three rows each until opened) and
 * the map of every tag with a known post count.
 */
import {
  leadTag,
  NEARLY_ALL_MIN_SHARE,
  NEARLY_ALL_MIN_UPLOADS,
  SIGNATURE_KINDS,
  SIGNATURE_MAP_MIN_UPLOADS,
  SIGNATURE_MIN_SHARE,
  SIGNATURE_MIN_UPLOADS,
  type SignatureData,
  type SignatureKind,
  type SignatureKindData,
  type SignatureTag,
} from '../../core/signature-tags';
import {loadFailedView} from '../../ui/load-failed';
import {RANK_TAG_ATTR} from '../../ui/tag-rank-card';
import {drawSignatureMap, type MapDot} from './signature-map';

/** Rows a list shows before "Show all". */
const ROWS_SHOWN = 3;
/** The map is drawn from this many dots: fewer say nothing a list does not. */
const MAP_MIN_DOTS = 3;
/** The frame's padding and border, both sides. */
const FRAME_INSET = 30;

const WORDS: Readonly<
  Record<SignatureKind, {tab: string; one: string; many: string; of: string}>
> = {
  character: {tab: 'Character', one: 'character', many: 'characters', of: 'of'},
  copyright: {tab: 'Copyright', one: 'copyright', many: 'copyrights', of: 'of'},
  artist: {tab: 'Artist', one: 'artist', many: 'artists', of: 'by'},
};

export interface SignatureViewOptions {
  /** The account's name as a search term (`user:<name>`). */
  userName: string;
  /** The account's name as written. */
  userLabel: string;
  /** The account's profile. */
  userHref: string;
  /** Danbooru's class for the account's level (`user-gold`). */
  levelClass: string;
  signal: AbortSignal;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
  /** The first of these posts with an image. */
  loadPicture(postIds: number[]): Promise<{id: number; url: string} | null>;
  /** The user's place among the tag's uploaders, null when not known. */
  loadRank(tag: SignatureTag): Promise<number | null>;
}

/** What the widget shows. */
export type SignatureState =
  | {kind: 'loading'}
  /** The rows cannot stand for the uploads; `updating`: their update runs. */
  | {kind: 'unavailable'; updating: boolean}
  | {kind: 'failed'; retry: () => void}
  | {kind: 'data'; data: SignatureData};

const fmt = (n: number) => n.toLocaleString('en-US');
/** `fate_(series)` → `fate (series)`. */
const tagLabel = (tag: string) => tag.replace(/_/g, ' ');

/** A share as a percentage: whole from 10%, one decimal below. */
export function sharePercent(share: number): string {
  const p = share * 100;
  if (p > 0 && p < 0.1) return '<0.1%';
  if (p >= 10) return `${Math.floor(p)}%`;
  return `${Math.floor(p * 10) / 10}%`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  name: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(name);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A link to the user's uploads of `tag`, which opens the uploader ranking. */
function tagLink(tag: string, userName: string): HTMLAnchorElement {
  const a = el('a', 'di-sig-link', tagLabel(tag));
  a.href = `/posts?tags=${encodeURIComponent(`user:${userName} ${tag}`)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  a.setAttribute(RANK_TAG_ATTR, tag);
  return a;
}

function bar(share: number, className: string): HTMLElement {
  const track = el('span', className);
  const fill = el('i', 'di-sig-fill');
  fill.style.width = `${Math.min(100, share * 100).toFixed(1)}%`;
  track.append(fill);
  return track;
}

/** The title and, with more than the characters to show, the tabs. */
function drawHeader(
  tabs: SignatureKind[],
  kind: SignatureKind,
  onKind: (k: SignatureKind) => void,
): HTMLElement {
  const head = el('div', 'di-sig-head');
  head.append(el('h3', 'di-sig-title', '✍️ Signature Characters'));
  if (tabs.length === 0 || (tabs.length === 1 && tabs[0] === 'character')) {
    return head;
  }
  const box = el('div', 'di-sig-tabs');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Tags shown');
  for (const k of tabs) {
    const b = el('button', 'di-pie-tab' + (k === kind ? ' active' : ''));
    b.type = 'button';
    b.textContent = WORDS[k].tab;
    b.setAttribute('aria-pressed', String(k === kind));
    b.addEventListener('click', () => onKind(k));
    box.append(b);
  }
  head.append(box);
  return head;
}

/** The lead tag: its picture, the share in a sentence, and its facts. */
function drawHero(
  data: SignatureKindData,
  lead: SignatureTag,
  options: SignatureViewOptions,
): HTMLElement {
  const hero = el('div', 'di-sig-hero');
  const picture = el('a', 'di-sig-picture');
  picture.target = '_blank';
  picture.rel = 'noopener';
  hero.append(picture);
  void options
    .loadPicture(data.pictureIds)
    .catch(() => null)
    .then(found => {
      if (options.signal.aborted || !picture.isConnected) return;
      if (!found || !/^https:\/\//.test(found.url)) {
        picture.remove();
        return;
      }
      const img = el('img', 'di-sig-img');
      img.alt = `An upload of ${tagLabel(lead.name)}`;
      img.src = found.url;
      picture.href = `/posts/${found.id}`;
      picture.append(img);
    });

  const text = el('div', 'di-sig-hero-text');
  const sentence = el('p', 'di-sig-lead');
  const user = el('a', `di-sig-user ${options.levelClass}`, options.userLabel);
  user.href = options.userHref;
  sentence.append(
    `of everything Danbooru has ${WORDS[data.kind].of} `,
    tagLink(lead.name, options.userName),
    ' was uploaded by ',
    user,
    '.',
  );
  const facts = el('p', 'di-sig-facts');
  facts.append(
    el('b', 'di-sig-strong', fmt(lead.uploads)),
    ` of ${fmt(lead.posts)} posts`,
  );
  if (lead.first) facts.append(` · first one ${lead.first}`);
  void options
    .loadRank(lead)
    .catch(() => null)
    .then(rank => {
      if (rank === null || options.signal.aborted || !facts.isConnected) return;
      facts.append(` · #${fmt(rank)} uploader of the ${WORDS[data.kind].one}`);
    });
  text.append(
    el('div', 'di-sig-big', sharePercent(lead.share)),
    sentence,
    bar(lead.share, 'di-sig-bar'),
    facts,
  );
  hero.append(text);
  return hero;
}

const percentOf = (share: number) => `${Math.round(share * 100)}%`;
const SIGNATURE_RULE = `${SIGNATURE_MIN_UPLOADS}+ uploads, ${percentOf(SIGNATURE_MIN_SHARE)}+ of the posts`;
const NEARLY_ALL_RULE = `${NEARLY_ALL_MIN_UPLOADS}+ uploads, ${percentOf(NEARLY_ALL_MIN_SHARE)}+ of the posts`;

/** How many tags are in each list, and the uploads they are on. */
function drawTotals(data: SignatureKindData, uploads: number): HTMLElement {
  const box = el('div', 'di-sig-totals');
  const total = (value: string, what: string, note: string) => {
    const cell = el('div', 'di-sig-total');
    cell.append(
      el('b', 'di-sig-total-value', value),
      el('span', 'di-sig-total-what', what),
      el('span', 'di-sig-total-note', note),
    );
    box.append(cell);
  };
  const words = WORDS[data.kind];
  const count = (n: number) => (n === 1 ? words.one : words.many);
  if (data.signature.length > 0) {
    total(
      fmt(data.signature.length),
      `signature ${count(data.signature.length)}`,
      SIGNATURE_RULE,
    );
  }
  if (data.nearlyAll.length > 0) {
    total(fmt(data.nearlyAll.length), 'almost all theirs', NEARLY_ALL_RULE);
  }
  total(
    fmt(data.covered),
    'uploads with one of them',
    uploads > 0 ? `${sharePercent(data.covered / uploads)} of all uploads` : '',
  );
  return box;
}

const countsText = (tag: SignatureTag) =>
  `${fmt(tag.uploads)} of ${fmt(tag.posts)}`;

/**
 * The width of the rows' last column on a narrow screen, one for both
 * lists, opened or not: each row is a grid of its own, so a column as wide
 * as its text put the share before it somewhere else in every row. In `ch`,
 * a digit's width: a comma is about half of one, " of " just under three.
 */
function countsWidth(tags: SignatureTag[]): string {
  const widths = tags.map(tag => {
    const text = `${fmt(tag.uploads)}${fmt(tag.posts)}`;
    const commas = text.split(',').length - 1;
    return text.length - commas + commas * 0.6 + 3;
  });
  return `${Math.ceil(Math.max(...widths) * 10) / 10}ch`;
}

/**
 * One list: its name and count, {@link ROWS_SHOWN} rows, and the rest
 * behind "Show all". The first rows carry the numbers their dots have on
 * the map, counted on from `firstNumber`.
 */
function drawList(
  title: string,
  rule: string,
  tags: SignatureTag[],
  firstNumber: number,
  userName: string,
  counts: string,
): HTMLElement {
  const section = el('section', 'di-sig-list');
  section.style.setProperty('--di-sig-counts', counts);
  const head = el('h4', 'di-sig-list-title', title);
  head.append(el('span', 'di-sig-list-count', ` · ${fmt(tags.length)}`));
  const top = el('div', 'di-sig-list-head');
  top.append(
    head,
    el('span', 'di-sig-list-rule', `${rule} · by uploads × share`),
  );
  const list = el('ol', 'di-sig-rows');
  tags.forEach((tag, i) => {
    const row = el('li', 'di-sig-row');
    row.hidden = i >= ROWS_SHOWN;
    const no = el(
      'span',
      'di-sig-no',
      i < ROWS_SHOWN ? String(firstNumber + i) : '',
    );
    if (i >= ROWS_SHOWN) no.classList.add('di-sig-no--none');
    const name = el('span', 'di-sig-name');
    name.append(tagLink(tag.name, userName));
    row.append(
      no,
      name,
      bar(tag.share, 'di-sig-rowbar'),
      el('span', 'di-sig-pct', sharePercent(tag.share)),
      el('span', 'di-sig-of', countsText(tag)),
    );
    list.append(row);
  });
  section.append(top, list);
  if (tags.length > ROWS_SHOWN) {
    const more = el('button', 'di-sig-more');
    more.type = 'button';
    const set = (open: boolean) => {
      more.setAttribute('aria-expanded', String(open));
      more.textContent = open
        ? 'Show fewer ▴'
        : `Show all ${fmt(tags.length)} ▾`;
      list
        .querySelectorAll<HTMLElement>('.di-sig-row')
        .forEach((row, i) => (row.hidden = !open && i >= ROWS_SHOWN));
    };
    set(false);
    more.addEventListener('click', () =>
      set(more.getAttribute('aria-expanded') !== 'true'),
    );
    section.append(more);
  }
  return section;
}

/** The tags the two lists show at first: the ones the map numbers. */
function numberedTags(data: SignatureKindData): SignatureTag[] {
  return [
    ...data.signature.slice(0, ROWS_SHOWN),
    ...data.nearlyAll.slice(0, ROWS_SHOWN),
  ];
}

/** What a dot says under the pointer. */
function showTip(tip: HTMLElement, box: HTMLElement, dot: MapDot): void {
  const {tag} = dot;
  tip.replaceChildren(
    el('b', 'di-sig-tip-name', tagLabel(tag.name)),
    el(
      'span',
      'di-sig-tip-value',
      `${fmt(tag.uploads)} of ${fmt(tag.posts)} posts · ${sharePercent(tag.share)}`,
    ),
  );
  tip.hidden = false;
  const left = Math.max(
    0,
    Math.min(box.clientWidth - tip.offsetWidth, dot.x - tip.offsetWidth / 2),
  );
  const above = dot.y - tip.offsetHeight - 12;
  tip.style.left = `${left}px`;
  tip.style.top = `${above >= 0 ? above : dot.y + 14}px`;
}

/**
 * The map under the lists, and on a narrow screen the button that opens
 * it. Drawn at the frame's width, so again when that changes.
 */
function drawMap(
  data: SignatureKindData,
  frame: HTMLElement,
  options: SignatureViewOptions,
): HTMLElement | null {
  const total =
    data.signature.length + data.nearlyAll.length + data.others.length;
  if (total < MAP_MIN_DOTS) return null;
  const section = el('section', 'di-sig-map di-sig-map--closed');
  const words = WORDS[data.kind];
  const toggle = el('button', 'di-sig-map-toggle');
  toggle.type = 'button';
  const key = el(
    'p',
    'di-sig-map-key',
    `The ${fmt(total)} ${total === 1 ? words.one : words.many} with ${SIGNATURE_MAP_MIN_UPLOADS}+ uploads, by their posts on Danbooru ` +
      'and the share uploaded here · numbers are the rows above · ',
  );
  const swatch = (className: string, text: string) => {
    const item = el('span', 'di-sig-key');
    item.append(el('i', `di-sig-swatch ${className}`), text);
    return item;
  };
  key.append(
    swatch('di-sig-swatch--on', 'in a list'),
    swatch('di-sig-swatch--off', 'not in one'),
  );
  const box = el('div', 'di-sig-map-box');
  const tip = el('div', 'di-sig-tip');
  tip.hidden = true;

  let dots: MapDot[] = [];
  const draw = () => {
    const width = Math.max(240, frame.clientWidth - FRAME_INSET);
    const map = drawSignatureMap(data, numberedTags(data), width);
    dots = map.dots;
    tip.hidden = true;
    box.replaceChildren(map.svg, tip);
  };
  const over = (e: Event) => {
    const hit = (e.target as Element | null)?.closest?.('[data-dot]');
    const dot = hit ? dots[Number(hit.getAttribute('data-dot'))] : undefined;
    if (dot) showTip(tip, box, dot);
    else tip.hidden = true;
  };
  box.addEventListener('mouseover', over);
  box.addEventListener('click', over);
  box.addEventListener('mouseleave', () => (tip.hidden = true));

  const set = (open: boolean) => {
    section.classList.toggle('di-sig-map--closed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide the map ▴' : 'Show the map ▾';
    if (open) draw();
  };
  toggle.addEventListener('click', () =>
    set(toggle.getAttribute('aria-expanded') !== 'true'),
  );
  toggle.setAttribute('aria-expanded', 'false');
  toggle.textContent = 'Show the map ▾';
  section.append(toggle, key, box);
  // Drawn once the frame is in the page: its width is the map's.
  queueMicrotask(draw);
  let pending = 0;
  options.listen(window, 'resize', () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      if (section.isConnected) draw();
    });
  });
  return section;
}

/** A kind without a tag in either list: what it takes, and the nearest tag. */
function drawNone(
  data: SignatureKindData,
  options: SignatureViewOptions,
): HTMLElement {
  const words = WORDS[data.kind];
  const box = el('div', 'di-sig-none');
  box.append(
    el('p', 'di-sig-none-title', `No signature ${words.many} yet.`),
    el(
      'p',
      'di-sig-none-rule',
      `A ${words.one} becomes one at ${SIGNATURE_MIN_UPLOADS} uploads that are ` +
        `${percentOf(SIGNATURE_MIN_SHARE)} or more of its posts on Danbooru, or at ` +
        `${NEARLY_ALL_MIN_UPLOADS} uploads that are ${percentOf(NEARLY_ALL_MIN_SHARE)} or more.`,
    ),
  );
  if (data.closest) {
    const t = data.closest;
    const closest = el('p', 'di-sig-none-closest');
    closest.append(
      'The closest is ',
      tagLink(t.name, options.userName),
      `: ${fmt(t.uploads)} of ${fmt(t.posts)} posts (${sharePercent(t.share)}).`,
    );
    box.append(closest);
  }
  return box;
}

/** One kind's content, inside the frame. */
function drawKind(
  data: SignatureKindData,
  uploads: number,
  frame: HTMLElement,
  options: SignatureViewOptions,
): void {
  const words = WORDS[data.kind];
  const lead = leadTag(data);
  const parts: HTMLElement[] = [];
  if (lead) {
    parts.push(drawHero(data, lead, options), drawTotals(data, uploads));
    const counts = countsWidth([...data.signature, ...data.nearlyAll]);
    if (data.signature.length > 0) {
      parts.push(
        drawList(
          `Signature ${words.many}`,
          SIGNATURE_RULE,
          data.signature,
          1,
          options.userName,
          counts,
        ),
      );
    }
    if (data.nearlyAll.length > 0) {
      parts.push(
        drawList(
          'Almost all theirs',
          NEARLY_ALL_RULE,
          data.nearlyAll,
          Math.min(ROWS_SHOWN, data.signature.length) + 1,
          options.userName,
          counts,
        ),
      );
    }
  } else {
    parts.push(drawNone(data, options));
  }
  const map = drawMap(data, frame, options);
  if (map) parts.push(map);
  frame.replaceChildren(...parts);
}

function note(text: string): HTMLElement {
  return el('p', 'di-sig-note', text);
}

/**
 * Draws the widget into `host`, in place of what it held. The tab chosen
 * is kept on the host between drawings of the same data.
 */
export function renderSignature(
  host: HTMLElement,
  state: SignatureState,
  options: SignatureViewOptions,
): void {
  host.classList.add('di-sig');
  const frame = el('div', 'di-sig-frame');
  if (state.kind !== 'data') {
    if (state.kind === 'loading') {
      frame.append(note('Counting…'));
      frame.setAttribute('aria-busy', 'true');
    } else if (state.kind === 'failed') {
      frame.append(loadFailedView('the signature characters', state.retry));
    } else {
      frame.append(
        note(
          state.updating
            ? 'Shown once the stored posts are updated.'
            : 'Shown once the stored posts are complete and up to date.',
        ),
      );
    }
    host.replaceChildren(
      drawHeader([], 'character', () => {}),
      frame,
    );
    return;
  }

  const {data} = state;
  const kinds = SIGNATURE_KINDS.filter(k => data.kinds[k]);
  const tabs = kinds.filter(k => leadTag(data.kinds[k]!));
  let kind: SignatureKind = tabs[0] ?? kinds[0] ?? 'character';
  const draw = () => {
    const shown = data.kinds[kind];
    host.replaceChildren(
      drawHeader(tabs, kind, k => {
        if (k === kind) return;
        kind = k;
        draw();
      }),
      frame,
    );
    if (shown) drawKind(shown, data.uploads, frame, options);
    else frame.replaceChildren(note('No uploads with tags to count yet.'));
  };
  draw();
}
