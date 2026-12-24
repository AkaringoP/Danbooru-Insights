/**
 * Uploader Type's drawing: the type in a sentence, the two measures it is
 * made of, each on a line of its own, and the plane the two make with the
 * other uploaders on it as nameless dots.
 */
import {
  dotRadius,
  RARE_POSTS,
  sampleDots,
  spreadCircles,
  type TypeDot,
  type TypeMeasure,
  type UploaderType,
  type UploaderTypeName,
} from '../../core/uploader-type';
import {loadFailedView} from '../../ui/load-failed';
import {prefersReducedMotion} from '../../ui/motion';
import {getLevelClass} from '../../utils';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PLOT_HEIGHT = 340;
/** Room for the vertical axis' name, and for the type names. */
const LEFT = 22;
const TOP = 24;
const BOTTOM = 40;
const RIGHT = 2;
/** A tap this near a dot's edge (px) shows it: the small ones are 3 px. */
const REACH = 24;
/** A mouse shows the nearest, and lights those, within its own size (px). */
const MOUSE = 12;
/** The dots this near a mouse (px) swell and lean away from it. */
const STIR = 90;
const LEAN = 10;
const SWELL = 0.3;
/** Dots lying on each other are drawn at most this far (px) from their place. */
const SPREAD = 10;

const MEANING: Readonly<Record<UploaderTypeName, string>> = {
  Explorer: 'many copyrights, and rare characters more often than most',
  Archivist:
    'focused on one copyright, and rare characters more often than most',
  Curator: 'many copyrights, and mostly well-known characters',
  Devotee: 'focused on one copyright, and mostly well-known characters',
};

export interface UploaderTypeOptions {
  /** The account's name as a search term (`user:<name>`). */
  userName: string;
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
  ends: [string, string],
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

function drawWords(
  data: UploaderType,
  options: UploaderTypeOptions,
): HTMLElement {
  const words = el('div', 'di-utype-words');
  const user = el('a', `di-utype-user ${options.levelClass}`);
  user.textContent = options.userLabel;
  user.href = options.userHref;
  const lead = el('p', 'di-utype-lead');
  lead.append(user, `: ${MEANING[data.type]}.`);
  words.append(el('div', 'di-utype-big', data.type), lead);
  if (data.closeTo) {
    words.append(
      el('p', 'di-utype-note', `Close to the line with ${data.closeTo}.`),
    );
  }
  let work: Array<string | Node> = ['of the uploads are of one copyright'];
  if (data.copyright) {
    const link = el('a', 'di-utype-link', data.copyright.replace(/_/g, ' '));
    link.href = `/posts?tags=${encodeURIComponent(`user:${options.userName} ${data.copyright}`)}`;
    link.target = '_blank';
    link.rel = 'noopener';
    work = ['of the uploads are of ', link];
  }
  words.append(
    drawMeasure(data.focus, work, ['Many copyrights', 'One copyright']),
    drawMeasure(
      data.rare,
      [`of the uploads have a character with under ${RARE_POSTS} posts`],
      ['Well-known characters', 'Rare characters'],
    ),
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
  data: UploaderType,
  label: string,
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
  svg.append(
    svgNode(
      'rect',
      {
        x: x(data.focus.place > 0.5 ? 0.5 : 0),
        y: y(data.rare.place > 0.5 ? 1 : 0.5),
        width: w / 2,
        height: PLOT_HEIGHT / 2,
      },
      'di-utype-here',
    ),
    svgNode(
      'rect',
      {x: LEFT, y: TOP, width: w, height: PLOT_HEIGHT},
      'di-utype-plot',
    ),
    svgNode('path', {d: `M${x(0.5)} ${TOP}v${PLOT_HEIGHT}`}, 'di-utype-mid'),
    svgNode('path', {d: `M${LEFT} ${y(0.5)}h${w}`}, 'di-utype-mid'),
  );
  const corners: Array<[UploaderTypeName, number, number]> = [
    ['Explorer', 0, 1],
    ['Archivist', 1, 1],
    ['Curator', 0, 0],
    ['Devotee', 1, 0],
  ];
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
      'Many copyrights ↔ One copyright',
    ),
    svgNode(
      'text',
      {
        transform: `translate(${LEFT - 9} ${midY}) rotate(-90)`,
        'text-anchor': 'middle',
      },
      'di-utype-label',
      'Well-known ↔ Rare characters',
    ),
  );
  const r = Math.max(6, dotRadius(data.uploads));
  const cx = x(data.focus.place);
  const cy = y(data.rare.place);
  const placed = sampleDots().map(dot => {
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
      label,
    ),
  );
  return {svg, dots};
}

/**
 * The dots around a mouse swell, the nearer the more, and lean away from
 * it, so those lying on each other come apart; `near` keeps its place. Those
 * the mouse touches take their user level's colour. With no point they all
 * go back. `still` colours them and moves nothing (reduced motion).
 */
function lean(
  dots: PlacedDot[],
  near: PlacedDot | null,
  at: {x: number; y: number} | null,
  still = false,
): void {
  for (const dot of dots) {
    const dx = at ? dot.cx - at.x : 0;
    const dy = at ? dot.cy - at.y : 0;
    const d = Math.hypot(dx, dy);
    const pull = at ? Math.max(0, 1 - d / STIR) : 0;
    const push = dot === near || d === 0 ? 0 : (LEAN * pull) / d;
    dot.circle.classList.toggle('di-utype-dot--lit', !!at && d - dot.r < MOUSE);
    dot.circle.style.transform =
      pull && !still
        ? `translate(${(dx * push).toFixed(1)}px, ${(dy * push).toFixed(1)}px) scale(${(1 + SWELL * pull).toFixed(2)})`
        : '';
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

/** What the colours of the dots in the account's quarter say. */
function drawKey(type: UploaderTypeName): HTMLElement {
  const there = new Set(
    sampleDots()
      .filter(dot => dot.type === type)
      .map(dot => dot.level),
  );
  const key = el('p', 'di-utype-note di-utype-key', 'User levels: ');
  for (const level of LEVELS.filter(name => there.has(name))) {
    const item = el('span', 'di-utype-key-item');
    item.append(el('i', `di-utype-key-dot ${levelClasses(level)}`), level);
    key.append(item);
  }
  return key;
}

function drawChart(
  data: UploaderType,
  options: UploaderTypeOptions,
): HTMLElement {
  const box = el('div', 'di-utype-chart');
  const tip = el('div', 'di-utype-tip');
  let dots: PlacedDot[] = [];
  let shown: PlacedDot | null = null;
  const show = (dot: PlacedDot | null) => {
    if (dot === shown) return;
    shown?.circle.classList.remove('di-utype-dot--near');
    shown = dot;
    tip.hidden = !dot;
    if (!dot) return;
    dot.circle.classList.add('di-utype-dot--near');
    tip.textContent =
      `${dot.level} · ${dot.type}\n` +
      `About ${fmt(dot.uploads)} uploads\n` +
      `${percent(dot.focusShare)} of one copyright\n` +
      `${percent(dot.rareShare)} with a rare character`;
    const room = box.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(dot.cx - tip.offsetWidth / 2, room))}px`;
    const above = dot.cy - dot.r - tip.offsetHeight - 6;
    tip.style.top = `${above < 0 ? dot.cy + dot.r + 6 : above}px`;
  };
  const draw = () => {
    show(null);
    const plane = drawPlane(
      data,
      options.userLabel,
      Math.max(240, box.clientWidth),
    );
    dots = plane.dots;
    tip.hidden = true;
    box.replaceChildren(plane.svg, tip);
  };
  const point = (e: MouseEvent) => {
    const at = box.getBoundingClientRect();
    const reach = (e as PointerEvent).pointerType === 'mouse' ? MOUSE : REACH;
    show(nearest(dots, e.clientX - at.left, e.clientY - at.top, reach));
  };
  // A finger has no hover: a tap shows a dot, and nothing stirs.
  let stirred = 0;
  box.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    point(e);
    const at = box.getBoundingClientRect();
    const to = {x: e.clientX - at.left, y: e.clientY - at.top};
    cancelAnimationFrame(stirred);
    stirred = requestAnimationFrame(() =>
      lean(dots, shown, to, prefersReducedMotion()),
    );
  });
  box.addEventListener('click', point);
  box.addEventListener('mouseleave', () => {
    show(null);
    cancelAnimationFrame(stirred);
    lean(dots, null, null);
  });
  // Drawn once in the page: its width is the chart's.
  queueMicrotask(draw);
  let pending = 0;
  options.listen(window, 'resize', () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      if (box.isConnected) draw();
    });
  });
  return box;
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
  const cols = el('div', `di-utype-cols ${typeClass(state.data.type)}`);
  cols.append(drawWords(state.data, options), drawChart(state.data, options));
  frame.append(
    cols,
    drawKey(state.data.type),
    el(
      'p',
      'di-utype-note',
      'Each dot is one of 120 other uploaders with 1,000 or more uploads, ' +
        'picked at random on 2026-12-23. A bigger dot has more uploads.',
    ),
  );
}
