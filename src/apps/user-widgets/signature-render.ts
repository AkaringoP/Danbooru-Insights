/**
 * Signature Characters' drawing: the lead tag (or, without one, the user's
 * main character) in a sentence with its picture, three totals, the two lists (three rows each, the whole list in
 * a window of its own) and the map of every tag with a known post count.
 */
import {
  leadTag,
  NEARLY_ALL_MIN_SHARE,
  NEARLY_ALL_MIN_UPLOADS,
  SIGNATURE_KINDS,
  MAP_FILL_MIN_UPLOADS,
  SIGNATURE_MAP_MIN_UPLOADS,
  SIGNATURE_EASES_FROM,
  SIGNATURE_MIN_SHARE,
  SIGNATURE_MIN_UPLOADS,
  SIGNATURE_RULE_WORDS,
  signatureShare,
  type SignatureData,
  type SignatureKind,
  type SignatureKindData,
  type SignatureTag,
} from '../../core/signature-tags';
import {MAIN_MIN_SHARE, MAIN_MIN_UPLOADS} from '../../core/main-character';
import {loadFailedView} from '../../ui/load-failed';
import {fadeIn} from '../../ui/motion';
import {openListDialog} from '../../ui/list-dialog';
import {RANK_TAG_ATTR} from '../../ui/tag-rank-card';
import {isFingerClick} from '../../ui/two-step-tap';
import {formatCount, sharePercent, tagLabel} from '../../utils';
import {drawSignatureMap, type MapDot} from './signature-map';
import {el, sectionHead} from '../../ui/dom';

/** How far from a dot's edge a mouse and a finger still mean it, in px. */
const MOUSE_REACH = 12;
const FINGER_REACH = 24;
/** Rows a list shows in the widget; "Show all" opens the rest. */
const ROWS_SHOWN = 3;
/** Beside a list the map is drawn from this many dots: fewer say nothing it does not. */
const MAP_MIN_DOTS = 3;
/** The frame's padding and border, both sides. */
const FRAME_INSET = 30;

const WORDS: Readonly<
  Record<
    SignatureKind,
    {tab: string; one: string; a: string; many: string; of: string}
  >
> = {
  character: {
    tab: 'Character',
    one: 'character',
    a: 'A character',
    many: 'characters',
    of: 'of',
  },
  copyright: {
    tab: 'Copyright',
    one: 'copyright',
    a: 'A copyright',
    many: 'copyrights',
    of: 'of',
  },
  artist: {
    tab: 'Artist',
    one: 'artist',
    a: 'An artist',
    many: 'artists',
    of: 'by',
  },
};

export interface SignatureViewOptions {
  /** The account's name as a search term (`user:<name>`). */
  userName: string;
  /** The account's name as written. */
  userLabel: string;
  /** Danbooru's class for the account's level (`user-gold`). */
  levelClass: string;
  signal: AbortSignal;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
  /** The first of these posts with an image. */
  loadPicture(groups: number[][]): Promise<{id: number; url: string} | null>;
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

/** A link to the user's uploads of `tag`, which opens the uploader ranking. */
function tagLink(
  tag: string,
  kind: SignatureKind,
  userName: string,
): HTMLAnchorElement {
  const a = el('a', 'di-sig-link', tagLabel(tag, kind));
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

/** The title and, once there is data, a tab for each kind. */
function drawHeader(
  tabs: SignatureKind[],
  kind: SignatureKind,
  onKind: (k: SignatureKind) => void,
): HTMLElement {
  const head = sectionHead('Signature Characters');
  if (tabs.length === 0) return head;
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

/** The pictures found so far, by the posts asked: a tab shown again asks nothing. */
const pictures = new WeakMap<
  SignatureViewOptions,
  Map<string, Promise<{id: number; url: string} | null>>
>();

function pictureOf(
  groups: number[][],
  options: SignatureViewOptions,
): Promise<{id: number; url: string} | null> {
  let found = pictures.get(options);
  if (!found) pictures.set(options, (found = new Map()));
  const key = groups.join(';');
  let picture = found.get(key);
  if (!picture) {
    picture = options.loadPicture(groups);
    found.set(key, picture);
    // A lookup that failed, or found none, is made again the next time.
    picture.then(
      got => got || found.delete(key),
      () => found.delete(key),
    );
  }
  return picture;
}

/**
 * The lead tag: its picture, the share in a sentence, and its facts. For a
 * main character (`mainOf`: the user's uploads) the share is of those.
 */
function drawHero(
  data: SignatureKindData,
  lead: SignatureTag,
  options: SignatureViewOptions,
  mainOf?: number,
): HTMLElement {
  const share = mainOf ? lead.uploads / mainOf : lead.share;
  const hero = el('div', 'di-sig-hero');
  const picture = el('a', 'di-sig-picture');
  picture.target = '_blank';
  picture.rel = 'noopener';
  hero.append(picture);
  // A picture that did not come is left out: the text beside it says it all.
  void pictureOf(data.pictureIds, options)
    .catch(() => null)
    .then(found => {
      if (options.signal.aborted || !picture.isConnected) return;
      if (!found || !/^https:\/\//.test(found.url)) {
        picture.remove();
        return;
      }
      const img = el('img', 'di-sig-img');
      img.alt = `An upload of ${tagLabel(lead.name, data.kind)}`;
      img.src = found.url;
      picture.href = `/posts/${found.id}`;
      picture.append(img);
    });

  const text = el('div', 'di-sig-hero-text');
  const sentence = el('p', 'di-sig-lead');
  // No link: the profile is the page under the dashboard.
  const user = el(
    'span',
    `di-sig-user ${options.levelClass}`,
    options.userLabel,
  );
  const link = tagLink(lead.name, data.kind, options.userName);
  if (mainOf) {
    sentence.append('of the uploads by ', user, ' are of ', link, '.');
  } else {
    sentence.append(
      `of everything Danbooru has ${WORDS[data.kind].of} `,
      link,
      ' was uploaded by ',
      user,
      '.',
    );
  }
  const facts = el('p', 'di-sig-facts');
  facts.append(
    el('b', 'di-sig-strong', formatCount(lead.uploads)),
    mainOf
      ? ` of ${formatCount(mainOf)} uploads`
      : ` of ${formatCount(lead.posts)} posts`,
  );
  if (lead.first) facts.append(` · first one ${lead.first}`);
  // Without its answer the rank goes unsaid, which claims nothing.
  void options
    .loadRank(lead)
    .catch(() => null)
    .then(rank => {
      if (rank === null || options.signal.aborted || !facts.isConnected) return;
      facts.append(
        ` · #${formatCount(rank)} uploader of the ${WORDS[data.kind].one}`,
      );
    });
  text.append(
    el('div', 'di-sig-big', sharePercent(share)),
    sentence,
    bar(share, 'di-sig-bar'),
    facts,
  );
  hero.append(text);
  return hero;
}

const percentOf = (share: number) => `${Math.round(share * 100)}%`;
const SIGNATURE_RULE = SIGNATURE_RULE_WORDS;
/** A share a rule asks for, to one decimal: "3.3%". */
const neededPercent = (share: number) =>
  `${(share * 100).toFixed(1).replace(/\.0$/, '')}%`;
/** "5% at 10,000 posts, 3.3% at 100,000 and 2.5% at 1,000,000". */
const EASED_SHARES = [10_000, 100_000, 1_000_000]
  .map(
    (posts, i) =>
      `${i === 2 ? 'and ' : ''}${neededPercent(signatureShare(posts))} at ${formatCount(posts)}${i === 0 ? ' posts' : ''}`,
  )
  .join(', ');
/** It names what keeps a tag out: one that meets both rules is a signature. */
const NEARLY_ALL_RULE = `${NEARLY_ALL_MIN_UPLOADS}+ uploads, ${percentOf(NEARLY_ALL_MIN_SHARE)}+ of the posts, not a signature`;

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
      formatCount(data.signature.length),
      `signature ${count(data.signature.length)}`,
      SIGNATURE_RULE,
    );
  }
  if (data.nearlyAll.length > 0) {
    total(formatCount(data.nearlyAll.length), 'mostly theirs', NEARLY_ALL_RULE);
  }
  total(
    formatCount(data.covered),
    'uploads with one of them',
    uploads > 0 ? `${sharePercent(data.covered / uploads)} of all uploads` : '',
  );
  return box;
}

const countsText = (tag: SignatureTag) =>
  `${formatCount(tag.uploads)} of ${formatCount(tag.posts)}`;

/**
 * The width of the rows' last column on a narrow screen, one for both
 * lists, opened or not: each row is a grid of its own, so a column as wide
 * as its text put the share before it somewhere else in every row. In `ch`,
 * a digit's width: a comma is about half of one, " of " just under three.
 */
function countsWidth(tags: SignatureTag[]): string {
  const widths = tags.map(tag => {
    const text = `${formatCount(tag.uploads)}${formatCount(tag.posts)}`;
    const commas = text.split(',').length - 1;
    return text.length - commas + commas * 0.6 + 3;
  });
  return `${Math.ceil(Math.max(...widths) * 10) / 10}ch`;
}

/** One of the two lists. */
interface TagList {
  title: string;
  rule: string;
  tags: SignatureTag[];
  kind: SignatureKind;
  /** The number of its first row's dot on the map. */
  firstNumber: number;
  /** The width of its rows' last column ({@link countsWidth}). */
  counts: string;
}

/** A list's name and count, and what puts a tag in it. */
function listHead(list: TagList): HTMLElement {
  const title = el('h4', 'di-sig-list-title', list.title);
  title.append(
    el('span', 'di-sig-list-count', ` · ${formatCount(list.tags.length)}`),
  );
  const head = el('div', 'di-sig-list-head');
  head.append(
    title,
    el('span', 'di-sig-list-rule', `${list.rule} · by uploads × share`),
  );
  return head;
}

/** `tags` as rows, each with what `number` gives for its place. */
function listRows(
  tags: SignatureTag[],
  list: TagList,
  userName: string,
  number: (i: number) => HTMLElement,
): HTMLElement {
  const rows = el('ol', 'di-sig-rows');
  rows.style.setProperty('--di-sig-counts', list.counts);
  tags.forEach((tag, i) => {
    const row = el('li', 'di-sig-row');
    const name = el('span', 'di-sig-name');
    name.append(tagLink(tag.name, list.kind, userName));
    row.append(
      number(i),
      name,
      bar(tag.share, 'di-sig-rowbar'),
      el('span', 'di-sig-pct', sharePercent(tag.share)),
      el('span', 'di-sig-of', countsText(tag)),
    );
    rows.append(row);
  });
  return rows;
}

/**
 * A list in the widget: {@link ROWS_SHOWN} rows, with the numbers their
 * dots have on the map, and "Show all", which opens the whole list in a
 * window. Opened in place, a list of some two hundred rows pushed the rest
 * of the dashboard away, and closing it left the viewer in the widgets
 * under it.
 */
function drawList(
  list: TagList,
  host: HTMLElement,
  options: SignatureViewOptions,
): HTMLElement {
  const {tags} = list;
  const section = el('section', 'di-sig-list');
  section.append(
    listHead(list),
    listRows(tags.slice(0, ROWS_SHOWN), list, options.userName, i =>
      el('span', 'di-sig-no', String(list.firstNumber + i)),
    ),
  );
  if (tags.length > ROWS_SHOWN) {
    const all = el(
      'button',
      'di-sig-more',
      `Show all ${formatCount(tags.length)}`,
    );
    all.type = 'button';
    all.setAttribute('aria-haspopup', 'dialog');
    all.addEventListener('click', () =>
      openListDialog({
        host,
        label: list.title,
        head: [listHead(list)],
        body: listRows(tags, list, options.userName, i =>
          el('span', 'di-sig-place', String(i + 1)),
        ),
        signal: options.signal,
      }),
    );
    section.append(all);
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
function showTip(
  tip: HTMLElement,
  box: HTMLElement,
  dot: MapDot,
  kind: SignatureKind,
): void {
  const {tag} = dot;
  tip.replaceChildren(
    el('b', 'di-sig-tip-name', tagLabel(tag.name, kind)),
    el(
      'span',
      'di-sig-tip-value',
      `${formatCount(tag.uploads)} of ${formatCount(tag.posts)} posts · ${sharePercent(tag.share)}`,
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

/** Which tags the map holds, and how they are placed. */
function mapSubject(data: SignatureKindData, total: number): string {
  const {one, many} = WORDS[data.kind];
  if (total === 0) return `No ${one} with ${MAP_FILL_MIN_UPLOADS}+ uploads · `;
  // Filled with tags of fewer uploads (`mapCandidates`).
  const filled = data.others.some(t => t.uploads < SIGNATURE_MAP_MIN_UPLOADS);
  const which = total > 1 && (data.capped || filled) ? 'most uploaded ' : '';
  const least = filled ? MAP_FILL_MIN_UPLOADS : SIGNATURE_MAP_MIN_UPLOADS;
  return (
    `The ${formatCount(total)} ${which}${total === 1 ? one : many} with ${least}+ uploads, ` +
    'by their posts on Danbooru and the share uploaded here · '
  );
}

/**
 * The map under the lists, and on a narrow screen the button that opens
 * it. Drawn at the frame's width, so again when that changes.
 */
function drawMap(
  data: SignatureKindData,
  frame: HTMLElement,
  view: SignatureView,
): HTMLElement | null {
  view.map = null;
  const total =
    data.signature.length + data.nearlyAll.length + data.others.length;
  const listed = !!leadTag(data);
  if (listed && total < MAP_MIN_DOTS) return null;
  const section = el('section', 'di-sig-map');
  const words = WORDS[data.kind];
  const toggle = el('button', 'di-sig-map-toggle');
  toggle.type = 'button';
  const key = el(
    'p',
    'di-sig-map-key',
    `${mapSubject(data, total)}${listed ? 'numbers are the rows above · ' : ''}`,
  );
  const swatch = (className: string, text: string) => {
    const item = el('span', 'di-sig-key');
    item.append(el('i', `di-sig-swatch ${className}`), text);
    return item;
  };
  if (listed) {
    key.append(
      swatch('di-sig-swatch--on', 'in a list'),
      swatch('di-sig-swatch--off', 'not in one'),
    );
  } else {
    // Every dot is a grey one: what the reader looks for is the area.
    key.append(swatch('di-sig-swatch--area', `signature ${words.one}`));
  }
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
  // The dot under the pointer, else the nearest one within reach of its
  // edge: the grey dots are 6px across, too small to hit, a finger's more so.
  const dotAt = (e: MouseEvent, reach: number): MapDot | undefined => {
    const hit = (e.target as Element | null)?.closest?.('[data-dot]');
    if (hit) return dots[Number(hit.getAttribute('data-dot'))];
    const at = box.getBoundingClientRect();
    const x = e.clientX - at.left;
    const y = e.clientY - at.top;
    let nearest: MapDot | undefined;
    let least = reach;
    for (const dot of dots) {
      const away = Math.hypot(dot.x - x, dot.y - y) - dot.r;
      if (away <= least) {
        least = away;
        nearest = dot;
      }
    }
    return nearest;
  };
  const over = (dot: MapDot | undefined) => {
    if (dot) showTip(tip, box, dot, data.kind);
    else tip.hidden = true;
  };
  box.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch') over(dotAt(e, MOUSE_REACH));
  });
  box.addEventListener('click', e =>
    over(dotAt(e, isFingerClick(e) ? FINGER_REACH : MOUSE_REACH)),
  );
  box.addEventListener('mouseleave', () => (tip.hidden = true));

  const mark = (open: boolean) => {
    section.classList.toggle('di-sig-map--closed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide the map ▴' : 'Show the map ▾';
  };
  toggle.addEventListener('click', () => {
    view.mapOpen = !view.mapOpen;
    mark(view.mapOpen);
    if (view.mapOpen) draw();
  });
  // As the viewer left it: a new drawing (another tab, the counts again)
  // does not close the map being read.
  mark(view.mapOpen);
  section.append(toggle, key, box);
  // Drawn once the frame is in the page: its width is the map's.
  queueMicrotask(draw);
  view.map = {
    box,
    redraw: () => {
      if (section.isConnected) draw();
    },
    close: () => {
      const open = !tip.hidden;
      tip.hidden = true;
      return open;
    },
  };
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
      `${words.a} becomes one at ${SIGNATURE_MIN_UPLOADS} uploads that are ` +
        `${percentOf(SIGNATURE_MIN_SHARE)} or more of its posts on Danbooru, or at ` +
        `${NEARLY_ALL_MIN_UPLOADS} uploads that are ${percentOf(NEARLY_ALL_MIN_SHARE)} or more. ` +
        `${words.a} of more than ${formatCount(SIGNATURE_EASES_FROM)} posts needs less than ` +
        `${percentOf(SIGNATURE_MIN_SHARE)}: ${EASED_SHARES}.`,
    ),
  );
  if (data.closest) {
    const t = data.closest;
    const closest = el('p', 'di-sig-none-closest');
    closest.append(
      'The closest is ',
      tagLink(t.name, data.kind, options.userName),
      `: ${formatCount(t.uploads)} of ${formatCount(t.posts)} posts (${sharePercent(t.share)}).`,
    );
    box.append(closest);
  }
  return box;
}

/** What makes a main character, and why it is not a signature one. */
function drawMainNote(main: SignatureTag): HTMLElement {
  const box = el('div', 'di-sig-none di-sig-main');
  box.append(
    el('p', 'di-sig-none-title', 'Their main character'),
    el(
      'p',
      'di-sig-none-rule',
      `${MAIN_MIN_UPLOADS}+ uploads, ${percentOf(MAIN_MIN_SHARE)}+ of all their uploads. ` +
        `A signature character of ${formatCount(main.posts)} posts on Danbooru takes ` +
        `${neededPercent(signatureShare(main.posts))} of them; here it is ${sharePercent(main.share)}.`,
    ),
  );
  return box;
}

/** One kind's content, inside the frame. */
function drawKind(
  data: SignatureKindData,
  uploads: number,
  host: HTMLElement,
  frame: HTMLElement,
  options: SignatureViewOptions,
  view: SignatureView,
): void {
  const words = WORDS[data.kind];
  const lead = leadTag(data);
  const parts: HTMLElement[] = [];
  if (lead) {
    parts.push(drawHero(data, lead, options), drawTotals(data, uploads));
    const counts = countsWidth([...data.signature, ...data.nearlyAll]);
    const lists: TagList[] = [
      {
        title: `Signature ${words.many}`,
        rule: SIGNATURE_RULE,
        tags: data.signature,
        kind: data.kind,
        firstNumber: 1,
        counts,
      },
      {
        title: 'Mostly theirs',
        rule: NEARLY_ALL_RULE,
        tags: data.nearlyAll,
        kind: data.kind,
        firstNumber: Math.min(ROWS_SHOWN, data.signature.length) + 1,
        counts,
      },
    ];
    for (const list of lists) {
      if (list.tags.length > 0) parts.push(drawList(list, host, options));
    }
  } else if (data.main) {
    parts.push(
      drawHero(data, data.main, options, uploads),
      drawMainNote(data.main),
    );
  } else {
    parts.push(drawNone(data, options));
  }
  const map = drawMap(data, frame, view);
  if (map) parts.push(map);
  frame.replaceChildren(...parts);
}

function note(text: string): HTMLElement {
  return el('p', 'di-sig-note', text);
}

/**
 * Puts the header and the frame in `host`, in place of the last ones. A
 * list's window stays open: a drawing can come while it is read (the end
 * of the stored posts' update).
 */
function fill(host: HTMLElement, head: HTMLElement, frame: HTMLElement): void {
  for (const child of [...host.children]) {
    if (!(child instanceof HTMLDialogElement)) child.remove();
  }
  host.prepend(head, frame);
}

/** What a host's drawings share: the tab chosen, and the map on screen. */
interface SignatureView {
  /** The widget's lifetime the listeners below were bound to. */
  signal: AbortSignal;
  kind: SignatureKind | null;
  /** Whether the viewer opened the map (a narrow screen hides it at first). */
  mapOpen: boolean;
  map: {
    box: HTMLElement;
    redraw(): void;
    /** Closes the dot's tip; whether it was open. */
    close(): boolean;
  } | null;
}
const views = new WeakMap<HTMLElement, SignatureView>();

/**
 * The host's view, made at the widget's first drawing with its listeners:
 * one set a widget, whatever is drawn in it later.
 */
function viewOf(host: HTMLElement, options: SignatureViewOptions) {
  const known = views.get(host);
  if (known?.signal === options.signal) return known;
  const view: SignatureView = {
    signal: options.signal,
    kind: null,
    mapOpen: false,
    map: null,
  };
  views.set(host, view);
  let pending = 0;
  options.listen(window, 'resize', () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => view.map?.redraw());
  });
  // A press elsewhere or a scroll closes a dot's tip, as the other charts'
  // (the dashboard scrolls a box of its own, hence the capture).
  const away = (e: Event) => {
    const target = e.target instanceof Node ? e.target : null;
    if (!(target && view.map?.box.contains(target))) view.map?.close();
  };
  const outside = {signal: options.signal, capture: true, passive: true};
  document.addEventListener('pointerdown', away, outside);
  window.addEventListener('scroll', away, outside);
  return view;
}

/**
 * Draws the widget into `host`, in place of what it held. The tab chosen
 * is kept between the drawings of a widget: new data (the end of the stored
 * posts' update) is shown on the tab that was being read.
 */
export function renderSignature(
  host: HTMLElement,
  state: SignatureState,
  options: SignatureViewOptions,
): void {
  host.classList.add('di-sig');
  const view = viewOf(host, options);
  const frame = el('div', 'di-sig-frame');
  if (state.kind !== 'data') {
    view.map = null;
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
    fill(
      host,
      drawHeader([], 'character', () => {}),
      frame,
    );
    return;
  }

  const {data} = state;
  const kinds = SIGNATURE_KINDS.filter(k => data.kinds[k]);
  // Every kind has its tab, for its map; the first one with a lead tag (or a
  // main character) is the one opened.
  const first = kinds.find(k => leadTag(data.kinds[k]!) ?? data.kinds[k]!.main);
  let kind: SignatureKind =
    view.kind && kinds.includes(view.kind)
      ? view.kind
      : (first ?? kinds[0] ?? 'character');
  const draw = (chosen = false) => {
    const shown = data.kinds[kind];
    fill(
      host,
      drawHeader(kinds, kind, k => {
        if (k === kind) return;
        kind = view.kind = k;
        draw(true);
      }),
      frame,
    );
    if (shown) drawKind(shown, data.uploads, host, frame, options, view);
    else {
      view.map = null;
      frame.replaceChildren(note('No uploads with tags to count yet.'));
    }
    // The tab clicked was drawn anew: the keyboard stays on it.
    if (chosen) {
      host
        .querySelector<HTMLElement>('.di-sig-tabs [aria-pressed="true"]')
        ?.focus();
      fadeIn(frame);
    }
  };
  draw();
}
