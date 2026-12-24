/**
 * Uploader Type's drawing: the type in a sentence, the measures it is made
 * of, each on a line of its own, and the plane two of them make with the
 * other uploaders on it as dots, each a way to its profile. An account with enough of both
 * kinds of uploads has two planes, and tabs over the chart to change them.
 */
import {
  spreadCircles,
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
import {isTouchDevice, tapAgainHint} from '../../ui/two-step-tap';
import {getLevelClass} from '../../utils';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PLOT_HEIGHT = 340;
/** Room for the vertical axis' name, and for the type names. */
const LEFT = 22;
const TOP = 24;
const BOTTOM = 40;
const RIGHT = 2;
/** The account's dot: its uploads are of all time, not of the others' year. */
const OWN_RADIUS = 8;
/** A tap this near a dot's edge (px) shows it: the small ones are 3 px. */
const REACH = 24;
/** A mouse shows the nearest, and lights those, within its own size (px). */
const MOUSE = 12;
/** Dots lying on each other are drawn at most this far (px) from their place. */
const SPREAD = 10;
/** Less than this of the other kind goes unsaid in a measure's words. */
const FEW_OTHERS = 0.1;

const MEANING: Readonly<
  Record<TypePlaneName, Record<UploaderTypeName, string>>
> = {
  works: {
    Explorer: 'many copyrights, and rare characters more often than most',
    Archivist:
      'focused on one copyright, and rare characters more often than most',
    Curator: 'many copyrights, and few rare characters',
    Devotee: 'focused on one copyright, and few rare characters',
  },
  original: {
    Explorer: 'many artists, and little-known ones more often than most',
    Archivist:
      'focused on one artist, and little-known ones more often than most',
    Curator: 'many artists, and few little-known ones',
    Devotee: 'focused on one artist, and few little-known ones',
  },
};

/** What each plane calls its uploads, its two measures and their ends. */
const WORDS = {
  works: {
    tab: 'Franchise',
    kind: 'franchise works',
    across: 'Many copyrights ↔ One copyright',
    up: 'Few ↔ Many rare characters',
    focusEnds: ['Many copyrights', 'One copyright'],
    rareEnds: ['Few rare characters', 'Many rare characters'],
    tipFocus: 'of one copyright',
    tipRare: 'with a rare character',
  },
  original: {
    tab: 'Original',
    kind: 'original works',
    across: 'Many artists ↔ One artist',
    up: 'Few ↔ Many little-known artists',
    focusEnds: ['Many artists', 'One artist'],
    rareEnds: ['Few little-known artists', 'Many little-known artists'],
    tipFocus: 'by one artist',
    tipRare: 'by a little-known artist',
  },
} as const;

export interface UploaderTypeOptions {
  /** The uploaders drawn on each plane. */
  dots: Readonly<Record<TypePlaneName, readonly TypeDot[]>>;
  userName: string;
  /** The other uploaders' names by id, those known so far. */
  names: ReadonlyMap<number, string>;
  userLabel: string;
  userHref: string;
  levelClass: string;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
}

export type UploaderTypeState =
  | {kind: 'loading'}
  | {kind: 'none'; updating: boolean}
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
  const tenths = Math.round(Math.max(place, 1 - place) * 10);
  if (tenths <= 5) return 'about the middle uploader';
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

/** A link to the account's uploads with `tag`. */
function tagLink(tag: string, options: UploaderTypeOptions): HTMLElement {
  const link = el('a', 'di-utype-link', tag.replace(/_/g, ' '));
  link.href = `/posts?tags=${encodeURIComponent(`user:${options.userName} ${tag}`)}`;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

/** The part of the uploads that are of the other kind. */
const otherShare = (data: UploaderType, plane: TypePlane) =>
  1 - plane.uploads / data.uploads;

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
      plane.tag ? tagLink(plane.tag, options) : one,
    ],
    rare: original
      ? `of the ${uploads} are by an artist with under ${RARE_ARTIST_POSTS} posts`
      : `of those with a character have one with under ${RARE_POSTS} posts`,
  };
}

const withArticle = (type: UploaderTypeName) =>
  `${/^[AE]/.test(type) ? 'an' : 'a'} ${type}`;

function drawWords(
  data: UploaderType,
  plane: TypePlane,
  options: UploaderTypeOptions,
): HTMLElement {
  const words = el('div', 'di-utype-words');
  const user = el('a', `di-utype-user ${options.levelClass}`);
  user.textContent = options.userLabel;
  user.href = options.userHref;
  const lead = el('p', 'di-utype-lead');
  const meaning = MEANING[plane.plane][plane.type];
  // With two planes, the sentence says which uploads it is about.
  const others = data.planes.filter(other => other !== plane);
  lead.append(
    user,
    others.length
      ? `'s ${WORDS[plane.plane].kind}: ${meaning}.`
      : `: ${meaning}.`,
  );
  words.append(el('div', 'di-utype-big', plane.type), lead);
  if (plane.closeTo) {
    words.append(
      el('p', 'di-utype-note', `Close to the line with ${plane.closeTo}.`),
    );
  }
  for (const other of others) {
    words.append(
      el(
        'p',
        'di-utype-note',
        `By the ${WORDS[other.plane].kind} ` +
          `(${percent(other.uploads / data.uploads)} of the uploads), ` +
          `${withArticle(other.type)}.`,
      ),
    );
  }
  const {focus, rare} = measureWords(data, plane, options);
  words.append(
    drawMeasure(plane.focus, focus, WORDS[plane.plane].focusEnds),
    drawMeasure(plane.rare, [rare], WORDS[plane.plane].rareEnds),
  );
  return words;
}

interface PlacedDot extends TypeDot {
  /** The dot's centre and circle on the chart. */
  cx: number;
  cy: number;
  circle: SVGCircleElement;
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
  const placed = options.dots[data.plane].map(dot => {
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

/** The dot nearest to a point of the chart, within reach of its edge. */
function nearest(
  dots: PlacedDot[],
  px: number,
  py: number,
  reach: number,
): PlacedDot | null {
  let best: PlacedDot | null = null;
  let least = Infinity;
  for (const dot of dots) {
    const d = Math.hypot(dot.cx - px, dot.cy - py) - dot.r;
    if (d < least && d < reach) {
      best = dot;
      least = d;
    }
  }
  return best;
}

/** What the colours of the dots say: every level on the plane. */
function drawKey(dots: readonly TypeDot[]): HTMLElement {
  const there = new Set(dots.map(dot => dot.level));
  const key = el('p', 'di-utype-note di-utype-key', 'User levels: ');
  for (const level of LEVELS.filter(name => there.has(name))) {
    const item = el('span', 'di-utype-key-item');
    item.append(el('i', `di-utype-key-dot ${levelClasses(level)}`), level);
    key.append(item);
  }
  return key;
}

/** The uploads no plane is about: those of a kind too few for its own. */
function leftOut(data: UploaderType): string {
  const [plane] = data.planes;
  const share = otherShare(data, plane);
  if (data.planes.length > 1 || share <= 0) return '';
  const other = plane.plane === 'works' ? 'Original' : 'Franchise';
  return ` ${other} works (${percent(share)} of the uploads) are left out.`;
}

/** Who the account and the dots of a plane are. */
function dotsNote(
  data: UploaderType,
  {plane}: TypePlane,
  options: UploaderTypeOptions,
): string {
  const label = options.userLabel;
  const {from, to, minUploads} = UPLOADER_TYPE_SAMPLE.period;
  const {uploaders} = UPLOADER_TYPE_SAMPLE[plane];
  const kind = plane === 'original' ? 'original' : 'franchise';
  return (
    `All uploads of ${label}, among the ${fmt(uploaders)} uploaders with ` +
    `${minUploads} or more uploads from ${from} to ${to}, at least ` +
    `${PLANE_MIN_UPLOADS} of them ${kind} works. Each dot is one of ` +
    `${options.dots[plane].length} of these, picked at random each time; a bigger dot has more ` +
    'uploads that year.' +
    leftOut(data)
  );
}

/** The tabs that change the plane, the shown one pressed. */
function drawTabs(
  data: UploaderType,
  shown: TypePlane,
  choose: (plane: TypePlane) => void,
): HTMLElement {
  const tabs = el('div', 'di-utype-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Uploads placed');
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

function drawChart(
  data: TypePlane,
  options: UploaderTypeOptions,
): {box: HTMLElement; redraw(): void} {
  const box = el('div', 'di-utype-chart');
  const tip = el('div', 'di-utype-tip');
  let dots: PlacedDot[] = [];
  let shown: PlacedDot | null = null;
  const show = (dot: PlacedDot | null) => {
    if (dot === shown) return;
    shown?.circle.classList.remove('di-utype-dot--near');
    shown = dot;
    tip.hidden = !dot;
    box.classList.toggle('di-utype-chart--link', !!dot);
    if (!dot) return;
    dot.circle.classList.add('di-utype-dot--near');
    const name = options.names.get(dot.id);
    tip.replaceChildren(
      ...(name ? [el('b', 'di-utype-tip-name', name)] : []),
      `${dot.level} · ${dot.type}\n` +
        `About ${fmt(dot.uploads)} uploads that year\n` +
        `${percent(dot.focusShare)} ${WORDS[data.plane].tipFocus}\n` +
        `${percent(dot.rareShare)} ${WORDS[data.plane].tipRare}`,
      ...(isTouchDevice() ? [tapAgainHint()] : []),
    );
    const room = box.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(dot.cx - tip.offsetWidth / 2, room))}px`;
    const above = dot.cy - dot.r - tip.offsetHeight - 6;
    tip.style.top = `${above < 0 ? dot.cy + dot.r + 6 : above}px`;
  };
  const draw = () => {
    show(null);
    const plane = drawPlane(data, options, Math.max(240, box.clientWidth));
    dots = plane.dots;
    tip.hidden = true;
    box.replaceChildren(plane.svg, tip);
  };
  const dotAt = (e: MouseEvent) => {
    const at = box.getBoundingClientRect();
    const reach = (e as PointerEvent).pointerType === 'mouse' ? MOUSE : REACH;
    return nearest(dots, e.clientX - at.left, e.clientY - at.top, reach);
  };
  // A finger has no hover: a tap shows a dot, and lights no others.
  box.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    show(dotAt(e));
    const at = box.getBoundingClientRect();
    light(dots, {x: e.clientX - at.left, y: e.clientY - at.top});
  });
  // A click opens the dot a mouse already shows; a finger's first tap shows
  // it, and a second on it or on its tip opens it.
  box.addEventListener('click', e => {
    const dot = tip.contains(e.target as Node) ? shown : dotAt(e);
    if (dot && dot === shown) {
      window.open(`/users/${dot.id}`, '_blank', 'noopener');
    } else {
      show(dot);
    }
  });
  box.addEventListener('mouseleave', () => {
    show(null);
    light(dots, null);
  });
  // Drawn once in the page: its width is the chart's.
  queueMicrotask(draw);
  return {box, redraw: draw};
}

export function renderUploaderType(
  host: HTMLElement,
  state: UploaderTypeState,
  options: UploaderTypeOptions,
): void {
  const title = el('h3', 'di-utype-title', '🧭 Uploader Type');
  title.append(el('span', 'di-utype-trial', 'trial'));
  const frame = el('div', 'di-utype-frame');
  host.replaceChildren(title, frame);
  if (state.kind === 'failed') {
    frame.append(loadFailedView('the uploader type', state.retry));
    return;
  }
  if (state.kind !== 'data') {
    const text =
      state.kind === 'loading'
        ? 'Counting…'
        : state.updating
          ? 'Updating the stored posts. This is counted when that ends.'
          : 'This needs all uploads synced. Sync this profile to see it.';
    frame.append(el('p', 'di-utype-note', text));
    return;
  }
  const data = state.data;
  let chart: ReturnType<typeof drawChart> | null = null;
  // Kept over a change of plane, not over an open, as the charts' switches.
  let all = false;
  const paint = (plane: TypePlane, focus = false) => {
    const cols = el('div', `di-utype-cols ${typeClass(plane.type)}`);
    const side = el('div', 'di-utype-side');
    chart = drawChart(plane, options);
    const box = chart.box;
    box.classList.toggle('di-utype-chart--all', all);
    const bar = el('div', 'di-utype-bar');
    if (data.planes.length > 1) {
      bar.append(drawTabs(data, plane, next => paint(next, true)));
    }
    bar.append(
      drawSwitch(all, on => {
        all = on;
        box.classList.toggle('di-utype-chart--all', on);
      }),
    );
    side.append(bar, box);
    cols.append(drawWords(data, plane, options), side);
    frame.replaceChildren(
      cols,
      drawKey(options.dots[plane.plane]),
      el('p', 'di-utype-note', dotsNote(data, plane, options)),
    );
    // The tab clicked was drawn anew: the keyboard stays on it.
    if (focus) {
      side.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    }
  };
  paint(data.planes[0]);
  let pending = 0;
  options.listen(window, 'resize', () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      if (chart?.box.isConnected) chart.redraw();
    });
  });
}
