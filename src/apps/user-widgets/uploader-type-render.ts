/**
 * Uploader Type's drawing: the type in a sentence, the measures it is made
 * of, each on a line of its own, and the plane two of them make with the
 * other uploaders on it as dots, each a way to its profile. An account with enough of both
 * kinds of uploads has two planes, and tabs over the chart to change them.
 */
import {
  crowdAround,
  sideOf,
  similarUploaders,
  spreadCircles,
  type MeasureSide,
  type TypeDot,
  type TypeMeasure,
  type TypePlane,
  type TypePlaneName,
  type UploaderType,
  type UploaderTypeName,
} from '../../core/uploader-type';
import {
  PLANE_MIN_UPLOADS,
  RARE_ARTIST_POSTS,
  RARE_POSTS,
} from '../../core/uploader-type-rules';
import {UPLOADER_TYPE_SAMPLE} from '../../core/uploader-type-sample';
import {loadFailedView} from '../../ui/load-failed';
import {
  isFingerClick,
  isTouchDevice,
  tapAgainHint,
} from '../../ui/two-step-tap';
import {getLevelClass} from '../../utils';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PLOT_HEIGHT = 340;
/** Room for the vertical axis' name, and for the type names. */
const LEFT = 22;
const TOP = 24;
const BOTTOM = 40;
const RIGHT = 2;
/** The account's dot: one size, to be found among the others' many. */
const OWN_RADIUS = 8;
/** A tap this near a dot's edge (px) shows it: the small ones are 3 px. */
const REACH = 24;
/** Dots this much farther (px) than the nearest are as likely a tap's aim. */
const FINGER_APART = 6;
/** Kept free (px) at the window's edge, where the dashboard's × is. */
const LIST_MARGIN = 52;
/** A mouse resting this long (ms) on a level of the key is told its numbers. */
const KEY_REST = 300;
/** A mouse shows the nearest, and lights those, within its own size (px). */
const MOUSE = 12;
/** Dots lying on each other are drawn at most this far (px) from their place. */
const SPREAD = 10;
/** Less than this of the other kind goes unsaid in a measure's words. */
const FEW_OTHERS = 0.1;
/** The window widths the widget is one column at (`styles.ts`). */
const STACKED = '(max-width: 1000px)';

/**
 * What each side of a measure means: a sentence is a focus and a rare, so
 * that an account about the middle of one is not called either end of it.
 */
const MEANING: Readonly<
  Record<TypePlaneName, Record<'focus' | 'rare', Record<MeasureSide, string>>>
> = {
  works: {
    focus: {
      low: 'many copyrights',
      middle: 'about average focus on one copyright',
      high: 'focused on one copyright',
    },
    rare: {
      low: 'few rare characters',
      middle: 'an average number of rare characters',
      high: 'more rare characters than most',
    },
  },
  original: {
    focus: {
      low: 'many artists',
      middle: 'about average focus on one artist',
      high: 'focused on one artist',
    },
    rare: {
      low: 'few little-known ones',
      middle: 'an average number of little-known ones',
      high: 'more little-known ones than most',
    },
  },
};

/** What each plane calls its uploads, its two measures and their ends. */
const WORDS = {
  works: {
    tab: 'Franchise',
    kind: 'franchise uploads',
    across: 'Many copyrights ↔ One copyright',
    up: 'Few ↔ Many rare characters',
    focusEnds: ['Many copyrights', 'One copyright'],
    rareEnds: ['Few rare characters', 'Many rare characters'],
    tipFocus: 'of one copyright',
    leanFocus: 'focused on one copyright',
    leanRare: 'rare characters',
    tipRare: 'with a rare character',
  },
  original: {
    tab: 'Original',
    kind: 'original uploads',
    across: 'Many artists ↔ One artist',
    up: 'Few ↔ Many little-known artists',
    focusEnds: ['Many artists', 'One artist'],
    rareEnds: ['Few little-known artists', 'Many little-known artists'],
    tipFocus: 'by one artist',
    leanFocus: 'focused on one artist',
    leanRare: 'little-known artists',
    tipRare: 'by a little-known artist',
  },
} as const;

export interface UploaderTypeOptions {
  /** The uploaders drawn on each plane. */
  dots: Readonly<Record<TypePlaneName, readonly TypeDot[]>>;
  /** How many of each plane's compared uploaders have each user level. */
  levels: Readonly<Record<TypePlaneName, ReadonlyMap<string, number>>>;
  userName: string;
  /** The account's user id: it is not among the uploaders it is compared with. */
  userId: number;
  /** The other uploaders' names by id, those known so far. */
  names: ReadonlyMap<number, string>;
  userLabel: string;
  levelClass: string;
  /**
   * On the account's own dashboard: the address of Danbooru's DMail form,
   * filled in to ask not to be drawn on other people's charts.
   */
  ask?: string;
  /** Ends what is listened to outside the widget. */
  signal: AbortSignal;
}

export type UploaderTypeState =
  | {kind: 'loading'}
  | {kind: 'none'; updating: boolean}
  /**
   * The original works would have a plane, but their artists are not stored
   * yet: `updating` while the stored posts' update that adds them runs.
   */
  | {kind: 'unread'; updating: boolean}
  /** Neither kind has the uploads for a plane. */
  | {kind: 'few'}
  | {kind: 'failed'; retry: () => void}
  | {kind: 'data'; data: UploaderType};

/** The class that carries a type's colour (`--di-utype`, `--di-utype-text`). */
const typeClass = (type: UploaderTypeName) => `di-utype--${type.toLowerCase()}`;

/**
 * The classes that carry a level's colour. Danbooru draws Builder,
 * Contributor and Approver in one purple; here each has its own.
 */
const levelClasses = (level: string) =>
  `${getLevelClass(level)} di-utype-lv--${level.toLowerCase()}`;

/** Danbooru's levels an uploader can have, the highest first. */
const LEVELS = [
  'Superadmin',
  'Admin',
  'Moderator',
  'Approver',
  'Contributor',
  'Builder',
  'Platinum',
  'Gold',
  'Member',
];

const fmt = (n: number) => n.toLocaleString('en-US');
const percent = (share: number) =>
  share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`;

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

function svgNode<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
  className: string,
  text?: string,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.setAttribute('class', className);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** "higher than 8 in 10 uploaders", from a place among them. */
export function placeWords(place: number): string {
  // The band the sentence above calls "about average".
  if (sideOf(place) === 'middle') return 'near the middle of the uploaders';
  const tenths = Math.round(Math.max(place, 1 - place) * 10);
  const than = place > 0.5 ? 'higher than' : 'lower than';
  return tenths >= 10
    ? `${than} almost every uploader`
    : `${than} ${tenths} in 10 uploaders`;
}

function drawMeasure(
  m: TypeMeasure,
  rest: Array<string | Node>,
  ends: readonly [string, string],
): HTMLElement {
  const box = el('div', 'di-utype-axis');
  const value = el('p', 'di-utype-value');
  value.append(el('b', 'di-utype-share', percent(m.share)), ' ', ...rest);
  const track = el('div', 'di-utype-track');
  const mark = el('i', 'di-utype-mark');
  mark.style.left = `${(m.place * 100).toFixed(1)}%`;
  track.append(mark);
  const endsRow = el('div', 'di-utype-ends');
  endsRow.append(el('span', '', ends[0]), el('span', '', ends[1]));
  box.append(
    value,
    track,
    endsRow,
    el(
      'p',
      'di-utype-note',
      `${placeWords(m.place)} (typical: ${percent(m.typical)})`,
    ),
  );
  return box;
}

/** A link to the account's uploads with `tag`, those counted here. */
function tagLink(
  tag: string,
  {period}: UploaderType,
  options: UploaderTypeOptions,
): HTMLElement {
  const link = el('a', 'di-utype-link', tag.replace(/_/g, ' '));
  const {from, to} = UPLOADER_TYPE_SAMPLE.period;
  const query =
    `user:${options.userName} ${tag}` +
    (period === 'year' ? ` date:${from}..${to}` : '');
  link.href = `/posts?tags=${encodeURIComponent(query)}`;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

/** The part of the uploads that are of the other kind. */
const otherShare = (data: UploaderType, plane: TypePlane) =>
  1 - plane.uploads / data.uploads;

/** What the shares of the two kinds are of. */
const allOf = ({period}: UploaderType) =>
  period === 'year' ? "that year's uploads" : 'all uploads';

/** Which of the account's uploads place it: the others' year's, or all. */
function periodWords({period}: UploaderType): string {
  const {from, to} = UPLOADER_TYPE_SAMPLE.period;
  return period === 'year'
    ? `Uploads from ${from} to ${to}.`
    : `Uploads of all time: there are too few from ${from} to ${to}.`;
}

/** What the shares of a plane's one copyright and rare tags are said of. */
function measureWords(
  data: UploaderType,
  plane: TypePlane,
  options: UploaderTypeOptions,
): {focus: Array<string | Node>; rare: string} {
  const original = plane.plane === 'original';
  // One plane, with hardly any of the other kind: its share is one of all.
  // With two, the words say which uploads the tab is about.
  const uploads =
    data.planes.length === 1 && otherShare(data, plane) < FEW_OTHERS
      ? 'uploads'
      : `${original ? 'original' : 'franchise'} uploads`;
  const one = original ? 'one artist' : 'one copyright';
  return {
    focus: [
      `of the ${uploads} are ${original ? 'by' : 'of'} `,
      plane.tag ? tagLink(plane.tag, data, options) : one,
    ],
    rare: original
      ? `of the ${uploads} are by an artist with under ${RARE_ARTIST_POSTS} posts`
      : `of those with a character have one with under ${RARE_POSTS} posts`,
  };
}

const withArticle = (type: UploaderTypeName) =>
  `${/^[AE]/.test(type) ? 'an' : 'a'} ${type}`;

/** "a Curator", and what it is close to. */
function typeWords({type, near}: TypePlane): string {
  const own = withArticle(type);
  if (near.length > 2) return `${own}, close to the middle`;
  const other = near.find(name => name !== type);
  return other ? `${own}, close to ${withArticle(other)}` : own;
}

/**
 * For an account about the middle of a measure: the type it is much like,
 * and how it differs from it, which makes its own. Null elsewhere.
 */
function leanWords(plane: TypePlane): string | null {
  const {type, near, focus, rare} = plane;
  if (near.length < 2) return null;
  const {leanFocus, leanRare} = WORDS[plane.plane];
  const differs: string[] = [];
  if (sideOf(focus.place) === 'middle') {
    differs.push(
      `slightly ${focus.place > 0.5 ? 'more' : 'less'} ${leanFocus}`,
    );
  }
  if (sideOf(rare.place) === 'middle') {
    differs.push(
      `with slightly ${rare.place > 0.5 ? 'more' : 'fewer'} ${leanRare}`,
    );
  }
  const like =
    near.length > 2
      ? 'all four types'
      : withArticle(near.find(name => name !== type)!);
  return `Similar to ${like}, but ${differs.join(' and ')}.`;
}

function drawWords(
  data: UploaderType,
  plane: TypePlane,
  options: UploaderTypeOptions,
  point: (id: number | null) => void,
  tipId: string,
): HTMLElement {
  const words = el('div', 'di-utype-words');
  // No link: the profile is the page under the dashboard.
  const user = el('span', `di-utype-user ${options.levelClass}`);
  user.textContent = options.userLabel;
  const lead = el('p', 'di-utype-lead');
  const {focus: focusMeaning, rare: rareMeaning} = MEANING[plane.plane];
  const meaning =
    `${focusMeaning[sideOf(plane.focus.place)]}, and ` +
    rareMeaning[sideOf(plane.rare.place)];
  // With two planes, the sentence says which uploads it is about.
  const others = data.planes.filter(other => other !== plane);
  lead.append(
    user,
    others.length
      ? `'s ${WORDS[plane.plane].kind}: ${meaning}.`
      : `: ${meaning}.`,
  );
  words.append(
    el('div', 'di-utype-big', plane.type),
    lead,
    el('p', 'di-utype-note', periodWords(data)),
  );
  const lean = leanWords(plane);
  if (lean) words.append(el('p', 'di-utype-note', lean));
  for (const other of others) {
    words.append(
      el(
        'p',
        'di-utype-note',
        `Their ${WORDS[other.plane].kind} ` +
          `(${percent(other.uploads / data.uploads)} of ${allOf(data)}) ` +
          `make them ${typeWords(other)}.`,
      ),
    );
  }
  const {focus, rare} = measureWords(data, plane, options);
  words.append(
    drawMeasure(plane.focus, focus, WORDS[plane.plane].focusEnds),
    drawMeasure(plane.rare, [rare], WORDS[plane.plane].rareEnds),
  );
  const similar = drawSimilar(plane, options, point, tipId);
  if (similar) words.append(similar);
  return words;
}

interface PlacedDot extends TypeDot {
  /** The dot's centre and circle on the chart. */
  cx: number;
  cy: number;
  circle: SVGCircleElement;
}

interface PlaneDots {
  readonly dots: readonly TypeDot[];
  readonly similar: readonly TypeDot[];
}
/** Worked out once a plane: finding the similar ones reads every uploader. */
const planeDots = new WeakMap<
  UploaderTypeOptions,
  WeakMap<TypePlane, PlaneDots>
>();

/**
 * The dots of a plane, the largest first: those drawn at random, and the
 * similar uploaders the words list, which are always there.
 */
function dotsOn(plane: TypePlane, options: UploaderTypeOptions): PlaneDots {
  let ofOptions = planeDots.get(options);
  if (!ofOptions) planeDots.set(options, (ofOptions = new WeakMap()));
  let found = ofOptions.get(plane);
  if (!found) {
    const drawn = options.dots[plane.plane];
    const similar = similarUploaders(plane, options.userId);
    const there = new Set(drawn.map(dot => dot.id));
    const dots = [...drawn, ...similar.filter(dot => !there.has(dot.id))];
    found = {dots: dots.sort((a, b) => b.uploads - a.uploads), similar};
    ofOptions.set(plane, found);
  }
  return found;
}

const uploaderName = (id: number, options: UploaderTypeOptions) =>
  options.names.get(id) ?? `User #${id}`;

/**
 * The uploaders nearest to the account on the chart, each a link to its
 * profile; a mouse on one, or a keyboard's focus, shows its dot (`point`).
 */
function drawSimilar(
  plane: TypePlane,
  options: UploaderTypeOptions,
  point: (id: number | null) => void,
  tipId: string,
): HTMLElement | null {
  const {similar} = dotsOn(plane, options);
  if (!similar.length) return null;
  const box = el('div', 'di-utype-similar');
  const list = el('ul', 'di-utype-similar-list');
  for (const dot of similar) {
    const row = el('li', 'di-utype-similar-row');
    const user = el('a', `di-utype-similar-user ${getLevelClass(dot.level)}`);
    user.href = `/users/${dot.id}`;
    user.target = '_blank';
    user.rel = 'noopener';
    user.dataset.diUtypeUser = String(dot.id);
    user.textContent = uploaderName(dot.id, options);
    user.addEventListener('pointerenter', e => {
      if (e.pointerType !== 'touch') point(dot.id);
    });
    user.addEventListener('pointerleave', () => point(null));
    // The tip holds the numbers: a screen reader hears them with the name.
    user.addEventListener('focus', () => {
      if (!user.matches(':focus-visible')) return;
      point(dot.id);
      user.setAttribute('aria-describedby', tipId);
    });
    user.addEventListener('blur', () => {
      user.removeAttribute('aria-describedby');
      point(null);
    });
    const words = WORDS[plane.plane];
    const who = el('div', 'di-utype-similar-who');
    who.append(
      user,
      el('span', 'di-utype-similar-level', dot.level),
      el(
        'span',
        'di-utype-similar-count',
        `≈${fmt(dot.uploads)} uploads that year`,
      ),
    );
    // Its two measures, to read against the account's own above.
    const numbers = el(
      'div',
      'di-utype-similar-nums',
      `${percent(dot.focusShare)} ${words.focusEnds[1].toLowerCase()} · ` +
        `${percent(dot.rareShare)} ${words.leanRare}`,
    );
    row.append(
      el('i', `di-utype-similar-dot ${levelClasses(dot.level)}`),
      who,
      numbers,
    );
    list.append(row);
  }
  const title = el('p', 'di-utype-similar-title', 'Similar uploaders');
  title.append(
    el(
      'span',
      'di-utype-similar-whose',
      `the nearest ${plane.type}${similar.length === 1 ? '' : 's'} on the chart`,
    ),
  );
  box.append(
    title,
    list,
    el('p', 'di-utype-note di-utype-crowd', crowdWords(plane, options.userId)),
  );
  return box;
}

/**
 * How many uploaders stand as near as the listed ones, against how many
 * most have near them; short, for one line of the words' column (300px).
 */
function crowdWords(plane: TypePlane, own: number): string {
  const {near, usual, side} = crowdAround(plane, own);
  const who = near === 1 ? '1 uploader' : `${fmt(near)} uploaders`;
  const against =
    side === 'high'
      ? `more than most (${fmt(usual)})`
      : side === 'low'
        ? `fewer than most (${fmt(usual)})`
        : 'about as many as most';
  return `${who} this near, ${against}.`;
}

/**
 * Writes the names that came in since wherever an uploader is named: the
 * similar ones, and a tip or a list that is open.
 */
export function nameUploaders(
  host: HTMLElement,
  names: ReadonlyMap<number, string>,
): void {
  for (const user of host.querySelectorAll<HTMLElement>(
    '[data-di-utype-user]',
  )) {
    const name = names.get(Number(user.dataset.diUtypeUser));
    if (name) user.textContent = name;
  }
}

function drawPlane(
  data: TypePlane,
  options: UploaderTypeOptions,
  width: number,
): {svg: SVGSVGElement; dots: PlacedDot[]} {
  const w = width - LEFT - RIGHT;
  const x = (place: number) => LEFT + place * w;
  const y = (place: number) => TOP + (1 - place) * PLOT_HEIGHT;
  const svg = svgNode(
    'svg',
    {width, height: TOP + PLOT_HEIGHT + BOTTOM, 'aria-hidden': 'true'},
    'di-utype-svg',
  );
  const corners: Array<[UploaderTypeName, number, number]> = [
    ['Explorer', 0, 1],
    ['Archivist', 1, 1],
    ['Curator', 0, 0],
    ['Devotee', 1, 0],
  ];
  // The account's own quarter is filled; the switch fills the others.
  for (const [name, cx, cy] of corners) {
    svg.append(
      svgNode(
        'rect',
        {
          x: x(cx / 2),
          y: y((cy + 1) / 2),
          width: w / 2,
          height: PLOT_HEIGHT / 2,
        },
        `di-utype-quarter ${typeClass(name)}` +
          (name === data.type ? ' di-utype-quarter--here' : ''),
      ),
    );
  }
  svg.append(
    svgNode(
      'rect',
      {x: LEFT, y: TOP, width: w, height: PLOT_HEIGHT},
      'di-utype-plot',
    ),
    svgNode('path', {d: `M${x(0.5)} ${TOP}v${PLOT_HEIGHT}`}, 'di-utype-mid'),
    svgNode('path', {d: `M${LEFT} ${y(0.5)}h${w}`}, 'di-utype-mid'),
  );
  for (const [name, cx, cy] of corners) {
    svg.append(
      svgNode(
        'text',
        {
          x: x(cx),
          y: cy ? TOP - 8 : TOP + PLOT_HEIGHT + 17,
          'text-anchor': cx ? 'end' : 'start',
        },
        `di-utype-name ${typeClass(name)}`,
        name,
      ),
    );
  }
  const midY = TOP + PLOT_HEIGHT / 2;
  svg.append(
    svgNode(
      'text',
      {x: x(0.5), y: TOP + PLOT_HEIGHT + 34, 'text-anchor': 'middle'},
      'di-utype-label',
      WORDS[data.plane].across,
    ),
    svgNode(
      'text',
      {
        transform: `translate(${LEFT - 9} ${midY}) rotate(-90)`,
        'text-anchor': 'middle',
      },
      'di-utype-label',
      WORDS[data.plane].up,
    ),
  );
  const r = OWN_RADIUS;
  // The account's dot stays whole inside the plane, at its edges too.
  const cx = Math.min(x(1) - r, Math.max(x(0) + r, x(data.focus.place)));
  const cy = Math.min(y(0) - r, Math.max(y(1) + r, y(data.rare.place)));
  const placed = dotsOn(data, options).dots.map(dot => {
    // Moved apart, a dot stays in its own quarter.
    const box = {
      left: x(dot.x > 0.5 ? 0.5 : 0),
      right: x(dot.x > 0.5 ? 1 : 0.5),
      top: y(dot.y > 0.5 ? 1 : 0.5),
      bottom: y(dot.y > 0.5 ? 0.5 : 0),
    };
    return {...dot, cx: x(dot.x), cy: y(dot.y), box};
  });
  const dots = spreadCircles(placed, {cx, cy, r: r + 5}, SPREAD).map(dot => {
    const circle = svgNode(
      'circle',
      {cx: dot.cx.toFixed(1), cy: dot.cy.toFixed(1), r: dot.r},
      `di-utype-dot ${levelClasses(dot.level)}` +
        (dot.type === data.type ? ' di-utype-dot--same' : ''),
    );
    svg.append(circle);
    return {...dot, circle};
  });
  // Above the dot, or under it at the plot's top; inward near its sides.
  const side =
    data.focus.place > 0.85
      ? 'end'
      : data.focus.place < 0.15
        ? 'start'
        : 'middle';
  svg.append(
    svgNode('circle', {cx, cy, r: r + 4}, 'di-utype-ring'),
    svgNode('circle', {cx, cy, r}, 'di-utype-you'),
    svgNode(
      'text',
      {
        x: cx,
        y: cy - r - 10 < TOP + 12 ? cy + r + 19 : cy - r - 10,
        'text-anchor': side,
      },
      'di-utype-you-name',
      options.userLabel,
    ),
  );
  return {svg, dots};
}

/**
 * The dots a mouse touches take their user level's colour, fading in and
 * out where they are; with no point they all go back.
 */
function light(dots: PlacedDot[], at: {x: number; y: number} | null): void {
  for (const dot of dots) {
    const lit =
      !!at && Math.hypot(dot.cx - at.x, dot.cy - at.y) - dot.r < MOUSE;
    dot.circle.classList.toggle('di-utype-dot--lit', lit);
  }
}

/**
 * The dots at a point of the chart, the nearest first: the one nearest by
 * its edge, within `reach`, and those whose edges are less than `apart` px
 * farther, which a finger cannot tell from it.
 */
function dotsAt(
  dots: PlacedDot[],
  at: {x: number; y: number},
  reach: number,
  apart: number,
): PlacedDot[] {
  const near = dots
    .map(dot => ({dot, d: Math.hypot(dot.cx - at.x, dot.cy - at.y) - dot.r}))
    .filter(({d}) => d < reach)
    .sort((a, b) => a.d - b.d);
  return near
    .filter(({d}, i) => i === 0 || d - near[0].d < apart)
    .map(({dot}) => dot);
}

let keyTips = 0;

interface TypeKey {
  box: HTMLElement;
  /** A press or a scroll at `target`: outside the key, its tip closes. */
  away(target: Node | null): void;
  /** Closes the tip; whether one was open. */
  close(): boolean;
  /** Lets go of the level a click kept: the chart as it is drawn at first. */
  release(): void;
}

/**
 * What the colours of the dots say: every level on the plane, each a switch
 * that marks its dots (`pick`). A mouse on one, or a keyboard's focus, marks
 * them meanwhile, and says how many of the level's uploaders are drawn:
 * a mouse resting `KEY_REST` ms, a focus and a tap at once.
 */
function drawKey(
  dots: readonly TypeDot[],
  totals: ReadonlyMap<string, number>,
  pick: (level: string | null) => void,
  /** The level kept in the drawing this one replaces, and where to note it. */
  before: string | null,
  onKeep: (level: string | null) => void,
): TypeKey {
  const drawn = new Map<string, number>();
  for (const {level} of dots) drawn.set(level, (drawn.get(level) ?? 0) + 1);
  const key = el('div', 'di-utype-note di-utype-key');
  key.setAttribute('role', 'group');
  key.setAttribute('aria-label', 'Mark a user level on the chart');
  const tip = el('div', 'di-utype-key-tip');
  tip.id = `di-utype-key-tip-${++keyTips}`;
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  key.append(el('span', 'di-utype-key-label', 'User levels:'));
  /** The level kept by a click, and the button the tip is for. */
  let kept: string | null = null;
  let told: HTMLElement | null = null;
  let resting = 0;
  const buttons = new Map<string, HTMLButtonElement>();
  const tell = (level: string | null) => {
    clearTimeout(resting);
    told?.removeAttribute('aria-describedby');
    told = level === null ? null : (buttons.get(level) ?? null);
    tip.hidden = !told;
    if (!told || level === null) return;
    const total = Math.max(totals.get(level) ?? 0, drawn.get(level) ?? 0);
    tip.textContent = `${level}: ${fmt(drawn.get(level) ?? 0)} of ${fmt(total)} shown on this chart`;
    told.setAttribute('aria-describedby', tip.id);
    // Measured at the left (its rule's place): where it stood may have left
    // it less room.
    tip.style.removeProperty('left');
    const room = key.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(told.offsetLeft, room))}px`;
    tip.style.top = `${told.offsetTop - tip.offsetHeight - 4}px`;
  };
  const keep = (level: string | null) => {
    kept = level;
    onKeep(level);
    for (const [name, button] of buttons) {
      button.setAttribute('aria-pressed', String(name === level));
    }
    pick(level);
  };
  for (const level of LEVELS.filter(name => drawn.has(name))) {
    const item = el('button', 'di-utype-key-item');
    item.type = 'button';
    item.setAttribute('aria-pressed', 'false');
    item.append(el('i', `di-utype-key-dot ${levelClasses(level)}`), level);
    buttons.set(level, item);
    item.addEventListener('pointerenter', e => {
      if (e.pointerType === 'touch') return;
      pick(level);
      clearTimeout(resting);
      resting = window.setTimeout(() => tell(level), KEY_REST);
    });
    item.addEventListener('pointerleave', e => {
      if (e.pointerType === 'touch') return;
      pick(kept);
      tell(null);
    });
    item.addEventListener('focus', () => {
      if (!item.matches(':focus-visible')) return;
      pick(level);
      tell(level);
    });
    item.addEventListener('blur', () => {
      pick(kept);
      tell(null);
    });
    item.addEventListener('click', e => {
      const on = kept !== level;
      keep(on ? level : null);
      // A finger has no hover: its tap says the numbers too.
      if (isFingerClick(e)) tell(on ? level : null);
      // A mouse is still on it, a keyboard's focus too.
      else pick(level);
    });
    key.append(item);
  }
  key.append(tip);
  if (before !== null && buttons.has(before)) keep(before);
  return {
    box: key,
    // A press elsewhere or a scroll closes a finger's tip; the level stays.
    away: target => {
      if (told && !(target && key.contains(target))) tell(null);
    },
    close: () => {
      if (!told) return false;
      tell(null);
      return true;
    },
    release: () => {
      if (kept === null) return;
      keep(null);
      tell(null);
    },
  };
}

/** The uploads no plane is about: those of a kind too few for its own. */
function leftOut(data: UploaderType): string {
  const [plane] = data.planes;
  const share = otherShare(data, plane);
  if (data.planes.length > 1 || share <= 0) return '';
  const other = plane.plane === 'works' ? 'Original' : 'Franchise';
  return ` ${other} uploads (${percent(share)} of ${allOf(data)}) are left out.`;
}

/** Who the account and the dots of a plane are. */
function dotsNote(
  data: UploaderType,
  shown: TypePlane,
  options: UploaderTypeOptions,
): string {
  const {plane} = shown;
  const label = options.userLabel;
  const listed = dotsOn(shown, options).similar.length
    ? ', or one of the similar uploaders'
    : '';
  const {from, to, minUploads} = UPLOADER_TYPE_SAMPLE.period;
  const {uploaders} = UPLOADER_TYPE_SAMPLE[plane];
  const kind = plane === 'original' ? 'original' : 'franchise';
  const days = `from ${from} to ${to}`;
  const year = data.period === 'year';
  return (
    `${label}'s uploads ${year ? days : 'of all time'}, placed among the ` +
    `${fmt(uploaders)} uploaders with ${minUploads} or more uploads ` +
    `${year ? 'in that time' : days}, at least ` +
    `${PLANE_MIN_UPLOADS} of them ${kind} uploads. Each dot is one of ` +
    `${options.dots[plane].length} of these, picked at random each time${listed}; a bigger dot has more ` +
    'uploads that year. Deleted and banned uploads are not counted for anyone.' +
    leftOut(data)
  );
}

/** What stands in the widget's place while there is no type to draw. */
function waitingWords(
  state: Exclude<UploaderTypeState, {kind: 'data'} | {kind: 'failed'}>,
): string {
  if (state.kind === 'loading') return 'Counting…';
  if (state.kind === 'few') {
    return (
      `Too few uploads to place: this takes ${PLANE_MIN_UPLOADS} franchise ` +
      `uploads or ${PLANE_MIN_UPLOADS} original ones that are neither deleted ` +
      'nor banned.'
    );
  }
  if (state.updating) {
    return 'Updating the stored posts. This is counted when that ends.';
  }
  return state.kind === 'unread'
    ? 'The original uploads are read by their artists, which the stored ' +
        'posts do not hold yet. This is counted once they are updated.'
    : 'This needs all uploads synced. Sync this profile to see it.';
}

/**
 * How the chart is asked: a finger has no hover to find it out by.
 */
function drawHint(): HTMLElement {
  return el(
    'p',
    'di-utype-note di-utype-hint',
    isTouchDevice()
      ? 'Tap a dot to see the uploader, or a level to mark its dots.'
      : 'Point at a dot to see the uploader, or click a level to mark its dots.',
  );
}

/**
 * For the account itself: how to ask not to be a dot on other people's
 * charts. The link opens Danbooru's own DMail form, filled in, and the
 * account sends it: only it can, so the request is known to be its own.
 */
function drawAsk(href: string): HTMLElement {
  const link = el('a', 'di-utype-link', 'Ask by DMail');
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  const line = el('p', 'di-utype-note di-utype-ask');
  line.append(
    "Rather not be a dot on other people's charts? ",
    link,
    ". It takes effect with the script's next release.",
  );
  return line;
}

/** The tabs that change the plane, the shown one pressed. */
function drawTabs(
  data: UploaderType,
  shown: TypePlane,
  choose: (plane: TypePlane) => void,
): HTMLElement {
  const tabs = el('div', 'di-utype-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Kind of uploads');
  for (const plane of data.planes) {
    const on = plane === shown;
    const share = percent(plane.uploads / data.uploads);
    const tab = el(
      'button',
      'di-pie-tab' + (on ? ' active' : ''),
      `${WORDS[plane.plane].tab} · ${share}`,
    );
    tab.type = 'button';
    tab.setAttribute('aria-pressed', String(on));
    if (!on) tab.addEventListener('click', () => choose(plane));
    tabs.append(tab);
  }
  return tabs;
}

/** The switch that colours all four quarters, or the account's alone. */
function drawSwitch(on: boolean, change: (on: boolean) => void): HTMLElement {
  const label = el('label', 'di-utype-all', 'Color all');
  const input = el('input', 'di-utype-switch');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = on;
  input.addEventListener('change', () => change(input.checked));
  label.append(input);
  return label;
}

/** A dot's numbers, a line each. */
const dotNumbers = (dot: TypeDot, plane: TypePlaneName) => [
  `About ${fmt(dot.uploads)} uploads that year`,
  `${percent(dot.focusShare)} ${WORDS[plane].tipFocus}`,
  `${percent(dot.rareShare)} ${WORDS[plane].tipRare}`,
];

/** What the tip says of one dot. */
function drawTip(
  dot: TypeDot,
  plane: TypePlaneName,
  options: UploaderTypeOptions,
  finger: boolean,
): Array<string | Node> {
  // Named at once, by its number until the names are in (`nameUploaders`).
  const name = el('b', 'di-utype-tip-name', uploaderName(dot.id, options));
  name.dataset.diUtypeUser = String(dot.id);
  return [
    name,
    [`${dot.level} · ${dot.type}`, ...dotNumbers(dot, plane)].join('\n'),
    ...(finger ? [tapAgainHint()] : []),
  ];
}

/** The dots a tap could have meant, each a link to its profile. */
function drawList(
  dots: readonly TypeDot[],
  plane: TypePlaneName,
  options: UploaderTypeOptions,
): Node[] {
  const title = `${dots.length} uploaders here. Tap one to open their profile.`;
  const rows = dots.map(dot => {
    const row = el('a', 'di-utype-list-row');
    row.href = `/users/${dot.id}`;
    row.target = '_blank';
    row.rel = 'noopener';
    // As large as on the chart, which tells the rows apart there.
    const swatch = el('i', `di-utype-list-dot ${levelClasses(dot.level)}`);
    swatch.style.width = swatch.style.height = `${2 * dot.r}px`;
    const place = el('span', 'di-utype-list-place');
    place.append(swatch);
    const words = el('span', 'di-utype-list-words');
    const [uploads, ...shares] = dotNumbers(dot, plane);
    const name = el('b', '', uploaderName(dot.id, options));
    name.dataset.diUtypeUser = String(dot.id);
    words.append(
      name,
      ` ${dot.level} · ${dot.type}`,
      el('span', 'di-utype-list-numbers', uploads),
      el('span', 'di-utype-list-numbers', shares.join(' · ')),
    );
    row.append(place, words);
    return row;
  });
  return [el('p', 'di-utype-list-title', title), ...rows];
}

/** Beside the dots it lists, on the side of them with more of the window. */
function placeList(
  list: HTMLElement,
  dots: PlacedDot[],
  box: HTMLElement,
): void {
  const top = Math.min(...dots.map(dot => dot.cy - dot.r));
  const bottom = Math.max(...dots.map(dot => dot.cy + dot.r));
  const from = box.getBoundingClientRect().top;
  const above = from + top - LIST_MARGIN;
  const below = window.innerHeight - from - bottom - LIST_MARGIN;
  const under = below >= Math.min(list.offsetHeight, above);
  list.style.maxHeight = `${Math.max(120, under ? below : above)}px`;
  list.style.left = `${(box.clientWidth - list.offsetWidth) / 2}px`;
  list.style.top = `${under ? bottom + 8 : top - 8 - list.offsetHeight}px`;
}

interface TypeChart {
  box: HTMLElement;
  /** The tip's id, for what describes itself by it. */
  tipId: string;
  /** Draws the chart again when its width is no longer the one drawn. */
  redraw(): void;
  /** Closes the tip, or the list; whether one was open. */
  close(): boolean;
  /** Marks the dots of a user level, or none. */
  pick(level: string | null): void;
  /** Shows an uploader's dot with its tip, or none. */
  point(id: number | null): void;
}

/**
 * The plane and its dots. `miss`: a finger's tap on the chart that meant no
 * dot.
 */
function drawChart(
  data: TypePlane,
  options: UploaderTypeOptions,
  miss: () => void,
): TypeChart {
  const box = el('div', 'di-utype-chart');
  const tip = el('div', 'di-utype-tip');
  tip.id = `di-utype-tip-${++chartTips}`;
  tip.setAttribute('role', 'tooltip');
  let dots: PlacedDot[] = [];
  /** The width the chart was drawn at. */
  let drawnAt = -1;
  /** One dot with its tip, or several in a list. */
  let shown: PlacedDot[] = [];
  /** The user level marked from the key. */
  let picked: string | null = null;
  const pick = (level: string | null) => {
    picked = level;
    box.classList.toggle('di-utype-chart--pick', level !== null);
    for (const dot of dots) {
      dot.circle.classList.toggle('di-utype-dot--pick', dot.level === level);
    }
  };
  // `finger`: shown by a tap, whose second one, on the dot or on the tip,
  // opens the profile, whatever else the device has to point with.
  const show = (next: PlacedDot[], finger = false) => {
    if (next.length === shown.length && next.every((d, i) => d === shown[i])) {
      return;
    }
    tip.classList.toggle('di-utype-tip--tap', finger);
    for (const dot of shown) dot.circle.classList.remove('di-utype-dot--near');
    shown = next;
    tip.hidden = !next.length;
    box.classList.toggle('di-utype-chart--link', next.length === 1);
    tip.classList.toggle('di-utype-tip--list', next.length > 1);
    if (!next.length) return;
    for (const dot of next) dot.circle.classList.add('di-utype-dot--near');
    tip.style.maxHeight = '';
    if (next.length > 1) {
      tip.replaceChildren(...drawList(next, data.plane, options));
      tip.scrollTop = 0;
      placeList(tip, next, box);
      return;
    }
    const [dot] = next;
    tip.replaceChildren(...drawTip(dot, data.plane, options, finger));
    // Measured at the left (its rule's place): where it stood may have left
    // it less room.
    tip.style.removeProperty('left');
    const room = box.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(dot.cx - tip.offsetWidth / 2, room))}px`;
    const above = dot.cy - dot.r - tip.offsetHeight - 6;
    tip.style.top = `${above < 0 ? dot.cy + dot.r + 6 : above}px`;
  };
  const draw = () => {
    show([]);
    drawnAt = box.clientWidth;
    const plane = drawPlane(data, options, Math.max(240, drawnAt));
    dots = plane.dots;
    tip.hidden = true;
    box.replaceChildren(plane.svg, tip);
    pick(picked);
  };
  const pointOf = (e: MouseEvent) => {
    const at = box.getBoundingClientRect();
    return {x: e.clientX - at.left, y: e.clientY - at.top};
  };
  // A finger has no hover: a tap shows a dot, and lights no others.
  box.addEventListener('pointermove', e => {
    // A list stays for the pointer to reach it.
    if (e.pointerType === 'touch' || shown.length > 1) return;
    show(dotsAt(dots, pointOf(e), MOUSE, 0));
    light(dots, pointOf(e));
  });
  // A click opens the dot a mouse already shows; a finger's first tap shows
  // it, and a second on it or on its tip opens it. A tap that could have
  // meant several dots lists them, each row a link.
  box.addEventListener('click', e => {
    const onTip = tip.contains(e.target as Node);
    if (onTip && shown.length > 1) return;
    const finger = isFingerClick(e);
    const found = onTip
      ? shown
      : dotsAt(
          dots,
          pointOf(e),
          finger ? REACH : MOUSE,
          finger ? FINGER_APART : 0,
        );
    // The dot shown, tapped again: not a neighbour of it, which a finger's
    // reach finds with it and which is then listed beside it.
    if (shown.length === 1 && found[0] === shown[0]) {
      window.open(`/users/${shown[0].id}`, '_blank', 'noopener');
    } else {
      show(found, finger);
    }
    if (finger && found.length === 0) miss();
  });
  box.addEventListener('mouseleave', () => {
    show([]);
    light(dots, null);
  });
  // Drawn once in the page: its width is the chart's.
  queueMicrotask(draw);
  const point = (id: number | null) => show(dots.filter(dot => dot.id === id));
  return {
    box,
    tipId: tip.id,
    // A change of height alone moves no dot, and would close an open tip.
    redraw: () => {
      if (box.clientWidth !== drawnAt) draw();
    },
    close: () => {
      const open = shown.length > 0;
      show([]);
      return open;
    },
    pick,
    point,
  };
}

/** The lifetime of each host's current drawing. */
const drawings = new WeakMap<HTMLElement, AbortController>();

/**
 * What the viewer set in a host, kept over a new drawing of it (the counts
 * come again when the stored posts' update ends): the plane being read,
 * Color all, and the level kept on that plane.
 */
interface TypeView {
  plane: TypePlaneName | null;
  all: boolean;
  level: string | null;
}
const typeViews = new WeakMap<HTMLElement, TypeView>();
let chartTips = 0;

export function renderUploaderType(
  host: HTMLElement,
  state: UploaderTypeState,
  options: UploaderTypeOptions,
): void {
  const title = el('h3', 'di-utype-title', '🧭 Uploader Type');
  const frame = el('div', 'di-utype-frame');
  host.replaceChildren(title, frame);
  // The listeners of the drawing this one replaces end here, and with the
  // widget.
  drawings.get(host)?.abort();
  const drawing = new AbortController();
  drawings.set(host, drawing);
  options.signal.addEventListener('abort', () => drawing.abort(), {
    once: true,
  });
  if (options.signal.aborted) drawing.abort();
  const {signal} = drawing;
  if (state.kind === 'failed') {
    frame.append(loadFailedView('the uploader type', state.retry));
    return;
  }
  if (state.kind !== 'data') {
    frame.append(el('p', 'di-utype-note', waitingWords(state)));
    return;
  }
  const data = state.data;
  let chart: TypeChart | null = null;
  let key: TypeKey | null = null;
  // Color all is kept over a change of plane, not over an open, as the
  // charts' switches; the level kept, on its plane only.
  let view = typeViews.get(host);
  if (!view) {
    view = {plane: null, all: false, level: null};
    typeViews.set(host, view);
  }
  const seen = view;
  // In one column the words stand over the chart, and the tabs go over the
  // words they change; side by side they are over the chart, by its switch.
  const stacked =
    typeof window.matchMedia === 'function' ? window.matchMedia(STACKED) : null;
  let placeTabs = () => {};
  const paint = (plane: TypePlane, focus = false) => {
    const cols = el('div', `di-utype-cols ${typeClass(plane.type)}`);
    const side = el('div', 'di-utype-side');
    chart = drawChart(plane, options, () => key?.release());
    const box = chart.box;
    box.classList.toggle('di-utype-chart--all', seen.all);
    if (seen.plane !== plane.plane) seen.level = null;
    seen.plane = plane.plane;
    const bar = el('div', 'di-utype-bar');
    const tabs =
      data.planes.length > 1
        ? drawTabs(data, plane, next => paint(next, true))
        : null;
    bar.append(
      drawSwitch(seen.all, on => {
        seen.all = on;
        box.classList.toggle('di-utype-chart--all', on);
      }),
    );
    side.append(bar, box, drawHint());
    cols.append(
      drawWords(data, plane, options, id => chart?.point(id), chart.tipId),
      side,
    );
    placeTabs = () => {
      if (tabs) (stacked?.matches ? cols : bar).prepend(tabs);
    };
    placeTabs();
    key = drawKey(
      dotsOn(plane, options).dots,
      options.levels[plane.plane],
      level => chart?.pick(level),
      seen.level,
      level => (seen.level = level),
    );
    frame.replaceChildren(
      cols,
      key.box,
      el('p', 'di-utype-note', dotsNote(data, plane, options)),
      ...(options.ask ? [drawAsk(options.ask)] : []),
    );
    // The tab clicked was drawn anew: the keyboard stays on it.
    if (focus) {
      cols
        .querySelector<HTMLElement>('.di-utype-tabs [aria-pressed="true"]')
        ?.focus();
    }
  };
  paint(
    data.planes.find(plane => plane.plane === seen.plane) ?? data.planes[0],
  );
  // (A stand-in for matchMedia, or a browser of before 2020, has no events.)
  stacked?.addEventListener?.('change', () => placeTabs(), {signal});
  let pending = 0;
  window.addEventListener(
    'resize',
    () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        if (chart?.box.isConnected) chart.redraw();
      });
    },
    {signal},
  );
  // A press elsewhere or a scroll closes the tip, as the other charts' (the
  // dashboard scrolls a box of its own, hence the capture); not the list's
  // own scroll.
  const away = (e: Event) => {
    // The scroll that brings a keyboard's focus into view comes after the
    // focus has shown its tip, and is no reason to close it.
    if (e.type === 'scroll' && host.querySelector(':focus-visible')) return;
    const target = e.target instanceof Node ? e.target : null;
    if (!(target && chart?.box.contains(target))) chart?.close();
    key?.away(target);
  };
  const outside = {signal, capture: true, passive: true};
  document.addEventListener('pointerdown', away, outside);
  window.addEventListener('scroll', away, outside);
  // A finger cannot leave a level as a mouse does: its tap anywhere but on
  // the key lets go of the level kept, and the chart is as it was drawn. A
  // tap, not a press, which also begins the scroll up to the chart; and not
  // a tap on a dot, which names one of those marked (`miss` is the chart's
  // word for any other tap on it).
  document.addEventListener(
    'click',
    e => {
      if (!isFingerClick(e) || !(e.target instanceof Node)) return;
      if (key?.box.contains(e.target) || chart?.box.contains(e.target)) return;
      key?.release();
    },
    {signal, capture: true},
  );
  // Escape closes an open tip or list and only it. Caught on the way down:
  // the dashboard's own Escape listens on the document and would close the
  // dashboard under it.
  window.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape') return;
      const closed = [chart?.close(), key?.close()].some(Boolean);
      if (!closed) return;
      e.preventDefault();
      e.stopPropagation();
    },
    {signal, capture: true},
  );
}
