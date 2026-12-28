/**
 * Signature Characters' map: one dot a tag, its posts on Danbooru across
 * (a log scale) and the user's share of them up (a square-root scale, so
 * the low shares most tags have are not pressed into the floor). The area
 * where a tag meets the conditions is tinted, the tags in it are blue, and
 * the rows the table shows carry their numbers.
 */
import {
  shareNeeded,
  type SignatureKindData,
  type SignatureTag,
} from '../../core/signature-tags';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEIGHT = 300;
/** Room for the share labels, left of the plot. */
const LEFT = 40;
const TOP = 12;
/** Room under the plot for the post counts and the axis' name. */
const BOTTOM = 40;
const RIGHT = 12;
const SHARE_TICKS = [0.01, 0.1, 0.25, 0.5, 1];
/** About a digit's width in the axis' 11px text, and the room between two labels. */
const LABEL_CHAR = 6.2;
const LABEL_GAP = 6;
/** Points of the conditions' boundary, left to right. */
const BOUNDARY_STEPS = 120;

/** A dot of the map and the tag it stands for. */
export interface MapDot {
  tag: SignatureTag;
  x: number;
  y: number;
  /** Its radius. */
  r: number;
}

export interface SignatureMap {
  svg: SVGSVGElement;
  /** The dots in the order of their `data-dot` numbers. */
  dots: MapDot[];
}

function node<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
  className?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (className) el.setAttribute('class', className);
  return el;
}

function label(
  text: string,
  attrs: Record<string, string | number>,
  className = 'di-sig-axis',
): SVGTextElement {
  const el = node('text', attrs, className);
  el.textContent = text;
  return el;
}

/** The scales of a map `width` px wide over these tags. */
function scales(tags: SignatureTag[], width: number) {
  const plotWidth = Math.max(60, width - LEFT - RIGHT);
  // Without a tag, the sizes the conditions are asked of.
  const most = Math.max(
    tags.length > 0 ? 1000 : 1e5,
    ...tags.map(t => t.posts),
  );
  const least = Math.min(...tags.map(t => t.posts), 100);
  const lo = Math.floor(Math.log10(Math.max(1, least)));
  const hi = Math.log10(most * 1.15);
  return {
    plotWidth,
    lo,
    hi,
    x: (posts: number) =>
      LEFT + ((Math.log10(Math.max(1, posts)) - lo) / (hi - lo)) * plotWidth,
    y: (share: number) =>
      TOP + HEIGHT - Math.sqrt(Math.min(1, Math.max(0, share))) * HEIGHT,
  };
}

/** The grid, the tick labels and the axis' name. */
function drawAxes(svg: SVGSVGElement, s: ReturnType<typeof scales>): void {
  for (const share of SHARE_TICKS) {
    const y = s.y(share);
    svg.append(
      node(
        'line',
        {x1: LEFT, x2: LEFT + s.plotWidth, y1: y, y2: y},
        'di-sig-grid',
      ),
      label(`${share * 100}%`, {x: LEFT - 6, y: y + 4, 'text-anchor': 'end'}),
    );
  }
  /** Where the last label written ends. */
  let written = -Infinity;
  for (let power = s.lo + 1; power <= s.hi; power++) {
    const x = s.x(10 ** power);
    svg.append(
      node(
        'line',
        {x1: x, x2: x, y1: TOP + HEIGHT, y2: TOP + HEIGHT + 4},
        'di-sig-tick',
      ),
    );
    // A label at the plot's right end is written leftwards, inside it.
    const text = (10 ** power).toLocaleString('en-US');
    const atEnd = x > LEFT + s.plotWidth - 30;
    const width = text.length * LABEL_CHAR;
    const from = atEnd ? x - width : x - width / 2;
    // On a narrow map the long numbers would run into each other: a tick
    // then stands without its label.
    if (from < written + LABEL_GAP) continue;
    written = from + width;
    svg.append(
      label(text, {
        x,
        y: TOP + HEIGHT + 17,
        'text-anchor': atEnd ? 'end' : 'middle',
      }),
    );
  }
  svg.append(
    node(
      'rect',
      {x: LEFT, y: TOP, width: s.plotWidth, height: HEIGHT},
      'di-sig-plot',
    ),
    label('Posts on Danbooru', {
      x: LEFT + s.plotWidth / 2,
      y: TOP + HEIGHT + 34,
      'text-anchor': 'middle',
    }),
  );
}

/** The area where a tag is in one of the two lists, and its edge. */
function drawBoundary(svg: SVGSVGElement, s: ReturnType<typeof scales>): void {
  const edge: string[] = [];
  for (let i = 0; i <= BOUNDARY_STEPS; i++) {
    const posts = 10 ** (s.lo + ((s.hi - s.lo) * i) / BOUNDARY_STEPS);
    edge.push(`${s.x(posts).toFixed(1)},${s.y(shareNeeded(posts)).toFixed(1)}`);
  }
  const right = LEFT + s.plotWidth;
  svg.append(
    node(
      'polygon',
      {points: `${LEFT},${TOP} ${edge.join(' ')} ${right},${TOP}`},
      'di-sig-area',
    ),
    node('polyline', {points: edge.join(' ')}, 'di-sig-edge'),
  );
}

/**
 * The map of one kind, `width` px wide. `numbered` are the tags of the
 * table's rows, in the rows' order: their dots carry the rows' numbers.
 */
export function drawSignatureMap(
  data: SignatureKindData,
  numbered: SignatureTag[],
  width: number,
): SignatureMap {
  const listed = [...data.signature, ...data.nearlyAll];
  const all = [...data.others, ...listed];
  const s = scales(all, width);
  const svg = node(
    'svg',
    {width, height: TOP + HEIGHT + BOTTOM, 'aria-hidden': 'true'},
    'di-sig-svg',
  );
  drawBoundary(svg, s);
  drawAxes(svg, s);

  // The grey dots first, then the blue ones, the numbered ones on top.
  const numberOf = new Map(numbered.map((t, i) => [t, i + 1]));
  const order = [
    ...data.others,
    ...listed.filter(t => !numberOf.has(t)),
    ...[...numbered].reverse(),
  ];
  const dots: MapDot[] = [];
  order.forEach((tag, i) => {
    const no = numberOf.get(tag);
    const on = no !== undefined || listed.includes(tag);
    const dot = {
      tag,
      x: s.x(tag.posts),
      y: s.y(tag.share),
      r: no ? 10 : on ? 5 : 3.2,
    };
    dots.push(dot);
    svg.append(
      node(
        'circle',
        {cx: dot.x, cy: dot.y, r: dot.r, 'data-dot': i},
        'di-sig-dot' + (on ? ' di-sig-dot--on' : ''),
      ),
    );
    if (no) {
      svg.append(
        label(
          String(no),
          {x: dot.x, y: dot.y + 4, 'text-anchor': 'middle'},
          'di-sig-dot-no',
        ),
      );
    }
  });
  return {svg, dots};
}
