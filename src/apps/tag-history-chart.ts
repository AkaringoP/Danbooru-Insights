/**
 * The tag dashboard's Post History chart: one bar a month (left axis), the
 * running total drawn over them as a line (right axis), and, when the bars
 * do not fit the width and scroll, a strip of the whole period above them
 * that shows where the view stands and moves it.
 *
 * Until v10 the running total was a chart of its own at the bottom of the
 * dashboard, on a time axis the bars above it did not share.
 */
import * as d3 from 'd3';
import {
  accountDayOf,
  accountMonthStartOf,
  monthPostsQuery,
} from '../core/monthly-report';
import {motionMs} from '../ui/motion';
import {calcTooltipPositionAbove} from '../ui/popover-utils';
import {
  createTwoStepTap,
  isTouchDevice,
  tapAgainHint,
} from '../ui/two-step-tap';
import type {D3Any, HistoryEntry, MilestoneEntry} from '../types';

/** What the dashboard keeps of a drawn chart, to take it down. */
export interface TagHistoryChart {
  /** Removes the tooltip on `<body>` and the listeners outside the chart. */
  destroy(): void;
}

/** The viewer's choices, kept by the dashboard across its redraws. */
export interface TagHistoryView {
  /** The running total (line, right axis, tooltip) is shown. */
  total: boolean;
}

/** On the chart while its running total is switched off. */
const NO_TOTAL = 'di-history--no-total';
/** How long the stars take between the line and the bars. */
const STAR_MOVE_MS = 250;

const SVG_NS = 'http://www.w3.org/2000/svg';
const BAR_STEP = 20;
const HEIGHT = 300;
const MARGIN = {top: 20, right: 10, bottom: 40, left: 10};
const AXIS_LEFT = 45;
const AXIS_RIGHT = 50;
const STRIP_HEIGHT = 44;
const STRIP_YEAR_MIN_GAP = 36;
const STAR_STEP = 14;
const STAR_GAP = 10;

interface Scales {
  x: D3Any;
  y: D3Any;
  total: D3Any;
  /** Width of the scrolling drawing, margins included. */
  width: number;
  plotWidth: number;
  plotHeight: number;
}

/** The middle of a month's bar, in the plot's coordinates. */
function centre(s: Scales, date: string): number {
  return (s.x(date) ?? 0) + s.x.bandwidth() / 2;
}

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

/**
 * "Monthly Posts" and the key to the two marks, the running total's a
 * switch. The months are the viewer's account's; the dashboard's footer
 * says so.
 */
function buildTitle(shown: boolean, onTotal: () => boolean): HTMLElement {
  const title = el('div', 'di-history-title', 'Monthly Posts');
  const key = el('span', 'di-history-key');
  key.append(el('span', 'di-history-key-bar'), 'Monthly posts');
  const total = el('button', 'di-history-total-btn');
  total.type = 'button';
  total.title = 'Show or hide the running total';
  total.setAttribute('aria-pressed', String(shown));
  const swatch = el('span', 'di-history-key-line');
  swatch.setAttribute('aria-hidden', 'true');
  total.append(swatch, 'Cumulative');
  total.addEventListener('click', () => {
    total.setAttribute('aria-pressed', String(onTotal()));
  });
  key.append(total);
  title.appendChild(key);
  return title;
}

function buildScales(data: HistoryEntry[], viewWidth: number): Scales {
  const width = Math.max(
    viewWidth,
    data.length * BAR_STEP + MARGIN.left + MARGIN.right,
  );
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  return {
    x: d3
      .scaleBand()
      .domain(data.map(d => d.date))
      .range([0, plotWidth])
      .padding(0.2),
    y: d3
      .scaleLinear()
      .domain([0, d3.max(data, d => d.count) ?? 0])
      .nice()
      .range([plotHeight, 0]),
    total: d3
      .scaleLinear()
      .domain([0, d3.max(data, d => d.cumulative) ?? 0])
      .nice()
      .range([plotHeight, 0]),
    width,
    plotWidth,
    plotHeight,
  };
}

/** A fixed axis beside the scrolling part. */
function drawSideAxis(
  host: HTMLElement,
  width: number,
  onLeft: boolean,
  axis: D3Any,
): void {
  d3.select(host)
    .append('svg')
    .attr('width', width)
    .attr('height', HEIGHT)
    .append('g')
    .attr('transform', `translate(${onLeft ? width - 5 : 4},${MARGIN.top})`)
    .call(axis);
}

/**
 * A value axis's ticks: about `count` of them, whole numbers only. Posts
 * are counted in whole numbers, and d3 on a scale to 4 gives 0.5 steps
 * (the SI format wrote them "500m").
 */
export function wholeTicks(scale: D3Any, count: number): number[] {
  return (scale.ticks(count) as number[]).filter(Number.isInteger);
}

function drawGrid(svg: D3Any, s: Scales): void {
  svg
    .append('g')
    .attr('class', 'grid di-history-grid')
    .call(
      d3
        .axisLeft(s.y)
        .tickValues(wholeTicks(s.y, 8))
        .tickSize(-s.plotWidth)
        .tickFormat(() => ''),
    )
    .call((g: D3Any) => g.select('.domain').remove());
}

/**
 * A full-height rectangle per month, which takes the mouse and the taps,
 * and the month's bar over it.
 */
function drawMonths(svg: D3Any, data: HistoryEntry[], s: Scales) {
  const gap = (s.x.step() - s.x.bandwidth()) / 2;
  const hits = svg
    .append('g')
    .attr('class', 'monthly-overlays')
    .selectAll('rect')
    .data(data)
    .enter()
    .append('rect')
    .attr('class', 'di-history-hit')
    .attr('x', (d: HistoryEntry) => (s.x(d.date) ?? 0) - gap)
    .attr('y', 0)
    .attr('width', s.x.step())
    .attr('height', s.plotHeight);
  const bars = svg
    .append('g')
    .selectAll('rect')
    .data(data)
    .enter()
    .append('rect')
    .attr('class', 'monthly-bar di-history-bar')
    .attr('x', (d: HistoryEntry) => s.x(d.date) ?? 0)
    .attr('y', (d: HistoryEntry) => s.y(d.count))
    .attr('width', s.x.bandwidth())
    .attr('height', (d: HistoryEntry) => s.plotHeight - s.y(d.count));
  return {
    hits: hits.nodes() as SVGRectElement[],
    bars: bars.nodes() as SVGRectElement[],
  };
}

/** The running total over the bars, and the dot that marks a month on it. */
function drawTotalLine(
  svg: D3Any,
  data: HistoryEntry[],
  s: Scales,
): {guide: SVGLineElement; dot: SVGCircleElement} {
  svg
    .append('path')
    .datum(data)
    .attr('class', 'di-history-line')
    .attr(
      'd',
      (d3.line() as D3Any)
        .x((d: HistoryEntry) => centre(s, d.date))
        .y((d: HistoryEntry) => s.total(d.cumulative)),
    );
  const guide = svg
    .append('line')
    .attr('class', 'di-history-guide')
    .attr('y1', 0)
    .attr('y2', s.plotHeight);
  const dot = svg.append('circle').attr('class', 'di-history-dot').attr('r', 5);
  return {guide: guide.node(), dot: dot.node()};
}

/** The milestones a star is drawn for (#1 and every 1,000th), by month. */
function milestonesByMonth(
  milestones: MilestoneEntry[] | undefined,
): Map<string, MilestoneEntry[]> {
  const byMonth = new Map<string, MilestoneEntry[]>();
  for (const m of milestones ?? []) {
    if (!m.post) continue;
    if (m.milestone !== 1 && m.milestone % 1000 !== 0) continue;
    // The account's month, like the bars. The browser's month put a post
    // from the first or last hours of a month on the next bar.
    const month = accountMonthStartOf(m.post.created_at);
    if (!month) continue;
    byMonth.set(month, [...(byMonth.get(month) ?? []), m]);
  }
  return byMonth;
}

/**
 * Where the `index`-th of a month's `count` stars stands: over the line's
 * point for that month, one above another; under it when they would leave
 * the top of the drawing.
 */
export function milestoneStarY(
  lineY: number,
  index: number,
  count: number,
): number {
  const highest = lineY - STAR_GAP - (count - 1) * STAR_STEP;
  return highest >= -MARGIN.top / 2
    ? lineY - STAR_GAP - index * STAR_STEP
    : lineY + STAR_GAP + 4 + index * STAR_STEP;
}

function starLook(milestone: number) {
  if (milestone === 1) {
    return {fill: '#00e676', stroke: '#00a050', size: '12px', shiny: false};
  }
  if (milestone % 10000 === 0) {
    return {fill: '#ffb300', stroke: '#b8860b', size: '15px', shiny: true};
  }
  return {fill: '#ffd700', stroke: '#b8860b', size: '12px', shiny: false};
}

/**
 * A star per milestone on the line (over the month's bar while the line is
 * off), a link to the milestone's post. Returns what moves them between
 * the two.
 */
function drawStars(
  svg: D3Any,
  data: HistoryEntry[],
  s: Scales,
  milestones: MilestoneEntry[] | undefined,
  onLine: boolean,
): (onLine: boolean) => void {
  const byMonth = milestonesByMonth(milestones);
  if (!byMonth.size) return () => {};
  const placed: Array<{star: D3Any; line: number; bar: number}> = [];
  const group = svg.append('g').attr('class', 'di-milestone-stars');
  for (const d of data) {
    const stars = byMonth.get(d.date) ?? [];
    stars.forEach((m, i) => {
      const look = starLook(m.milestone);
      const line = milestoneStarY(s.total(d.cumulative), i, stars.length);
      const bar = milestoneStarY(s.y(d.count), i, stars.length);
      const star = group
        .append('a')
        .attr('href', `${window.location.origin}/posts/${m.post.id}`)
        .attr('target', '_blank')
        .append('text')
        // The 10,000th star's shadow and glow come from .star-shiny.
        .attr(
          'class',
          look.shiny ? 'di-history-star star-shiny' : 'di-history-star',
        )
        .attr('x', centre(s, d.date))
        .attr('y', onLine ? line : bar)
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'central')
        .attr('font-size', look.size)
        .attr('fill', look.fill)
        .attr('stroke', look.stroke)
        .attr('stroke-width', '0.5')
        .text('★');
      placed.push({star, line, bar});
      // The account's date, like the star's bar and the milestone card;
      // the browser's date could show the next or previous day.
      star
        .append('title')
        .text(
          `Milestone #${m.milestone} (${accountDayOf(m.post.created_at) ?? ''})`,
        );
    });
  }
  return on => {
    const ms = motionMs(STAR_MOVE_MS);
    for (const {star, line, bar} of placed) {
      const y = on ? line : bar;
      if (ms > 0) star.transition('star').duration(ms).attr('y', y);
      else star.attr('y', y);
    }
  };
}

/**
 * Year ticks on January, read from the `YYYY-MM-01` keys themselves:
 * parsing them as dates put the ticks on February west of UTC.
 */
function drawYearAxis(svg: D3Any, s: Scales): void {
  svg
    .append('g')
    .attr('transform', `translate(0,${s.plotHeight})`)
    .call(
      (d3.axisBottom(s.x) as D3Any)
        .tickValues(s.x.domain().filter((d: string) => d.slice(5, 7) === '01'))
        .tickFormat((d: string) => d.slice(0, 4)),
    );
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

/**
 * The whole period in one strip: the running total as an area, a label on
 * some Januaries, and a frame on the months the chart below is showing.
 * Pressing or dragging on it brings that part of the period into view.
 * Drawn for the eye only: the chart below holds everything it shows.
 */
function buildStrip(
  data: HistoryEntry[],
  s: Scales,
  scroller: HTMLElement,
  viewWidth: number,
): SVGSVGElement {
  const stripWidth = viewWidth;
  const strip = svgEl('svg', {
    class: 'di-history-strip',
    width: AXIS_LEFT + stripWidth + AXIS_RIGHT,
    height: STRIP_HEIGHT,
    'aria-hidden': 'true',
  });
  const scale = stripWidth / s.width;
  const sx = (date: string) =>
    AXIS_LEFT + (MARGIN.left + centre(s, date)) * scale;
  const top = s.total.domain()[1] || 1;
  const sy = (v: number) => STRIP_HEIGHT - 1 - (v / top) * (STRIP_HEIGHT - 5);

  const line = (d3.line() as D3Any)
    .x((d: HistoryEntry) => sx(d.date))
    .y((d: HistoryEntry) => sy(d.cumulative));
  const area = (d3.area() as D3Any)
    .x((d: HistoryEntry) => sx(d.date))
    .y0(STRIP_HEIGHT)
    .y1((d: HistoryEntry) => sy(d.cumulative));
  strip.append(
    svgEl('path', {class: 'di-history-strip-area', d: area(data) ?? ''}),
    svgEl('path', {class: 'di-history-strip-line', d: line(data) ?? ''}),
  );

  const januaries = data.filter(d => d.date.slice(5, 7) === '01');
  const yearWidth = januaries.length > 1 ? stripWidth / januaries.length : 0;
  const every = Math.max(1, Math.ceil(STRIP_YEAR_MIN_GAP / (yearWidth || 1)));
  januaries.forEach((d, i) => {
    if (i % every) return;
    const label = svgEl('text', {
      class: 'di-history-strip-year',
      x: sx(d.date) + 3,
      y: STRIP_HEIGHT - 4,
    });
    label.textContent = d.date.slice(0, 4);
    strip.append(
      svgEl('line', {
        class: 'di-history-strip-tick',
        x1: sx(d.date),
        x2: sx(d.date),
        y1: 0,
        y2: STRIP_HEIGHT,
      }),
      label,
    );
  });

  const frame = svgEl('rect', {
    class: 'di-history-strip-window',
    y: 0.5,
    height: STRIP_HEIGHT - 1,
    width: Math.max(4, viewWidth * scale),
    rx: 3,
  });
  strip.appendChild(frame);
  const follow = () => {
    frame.setAttribute('x', String(AXIS_LEFT + scroller.scrollLeft * scale));
  };
  follow();
  scroller.addEventListener('scroll', follow);

  const bring = (e: PointerEvent) => {
    const at = e.clientX - strip.getBoundingClientRect().left - AXIS_LEFT;
    scroller.scrollLeft = at / scale - viewWidth / 2;
  };
  strip.addEventListener('pointerdown', e => {
    strip.setPointerCapture?.(e.pointerId);
    bring(e);
  });
  strip.addEventListener('pointermove', e => {
    if (e.buttons & 1) bring(e);
  });
  return strip;
}

interface MonthMarks {
  hits: SVGRectElement[];
  bars: SVGRectElement[];
  guide: SVGLineElement;
  dot: SVGCircleElement;
}

/**
 * A month's tooltip (its count and the running total), the marks that go
 * with it, and what a click does.
 *
 * - Mouse: a month under the pointer shows them; a click opens the month.
 * - Touch: a tap shows them, a second tap on the month (or a tap on the
 *   tooltip) opens it, a tap elsewhere or a page scroll hides them.
 */
function wireMonths(
  data: HistoryEntry[],
  s: Scales,
  marks: MonthMarks,
  scroller: HTMLElement,
  tagName: string,
  view: TagHistoryView,
): TagHistoryChart {
  const touch = isTouchDevice();
  const tooltip = el(
    'div',
    touch
      ? 'di-history-tooltip di-history-tooltip--touch'
      : 'di-history-tooltip',
  );
  tooltip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tooltip);

  let shown = -1;
  const mark = (i: number, on: boolean) => {
    marks.hits[i]?.classList.toggle('di-history-hit--active', on);
    marks.bars[i]?.classList.toggle('di-history-bar--active', on);
  };
  const place = () => {
    if (shown < 0) return;
    // Over whichever stands higher, the month's bar or its point.
    const d = data[shown];
    const anchor =
      view.total && s.total(d.cumulative) < s.y(d.count)
        ? marks.dot
        : marks.bars[shown];
    const {top, left} = calcTooltipPositionAbove(
      anchor,
      tooltip.offsetWidth,
      tooltip.offsetHeight,
    );
    tooltip.style.top = `${top}px`;
    tooltip.style.left = `${left}px`;
  };
  const show = (i: number) => {
    if (shown >= 0) mark(shown, false);
    shown = i;
    mark(i, true);
    const d = data[i];
    const cx = centre(s, d.date);
    marks.guide.setAttribute('x1', String(cx));
    marks.guide.setAttribute('x2', String(cx));
    marks.dot.setAttribute('cx', String(cx));
    marks.dot.setAttribute('cy', String(s.total(d.cumulative)));
    marks.guide.classList.add('di-history-mark--shown');
    marks.dot.classList.toggle('di-history-mark--shown', view.total);
    tooltip.replaceChildren(
      el('strong', '', d.date.slice(0, 7)),
      el('div', '', `Posts: ${d.count.toLocaleString('en-US')}`),
    );
    if (view.total) {
      tooltip.append(
        el('div', '', `Cumulative: ${d.cumulative.toLocaleString('en-US')}`),
      );
    }
    if (touch) tooltip.append(tapAgainHint());
    tooltip.classList.add('di-history-tooltip--shown');
    place();
  };
  const hide = () => {
    if (shown >= 0) mark(shown, false);
    shown = -1;
    marks.guide.classList.remove('di-history-mark--shown');
    marks.dot.classList.remove('di-history-mark--shown');
    tooltip.classList.remove('di-history-tooltip--shown');
  };
  // The month's own search (T-305): bare dates, which Danbooru reads in
  // the account's zone, as it counted the bar.
  const open = (i: number) => {
    const query = monthPostsQuery(tagName, data[i].date);
    window.open(`/posts?tags=${encodeURIComponent(query)}`, '_blank');
  };

  const tap = touch
    ? createTwoStepTap<number>({
        insideElements: () => [scroller, tooltip],
        onFirstTap: show,
        onSecondTap: i => {
          open(i);
          hide();
        },
        onReset: hide,
        resetOnScroll: true,
      })
    : null;
  if (tap) tooltip.addEventListener('click', () => tap.navigateActive());

  marks.hits.forEach((hit, i) => {
    hit.addEventListener('click', () => {
      if (tap) tap.tap(i);
      else open(i);
    });
    if (touch) return;
    hit.addEventListener('mouseenter', () => show(i));
    hit.addEventListener('mouseleave', () => {
      if (shown === i) hide();
    });
  });
  scroller.addEventListener('scroll', place);

  return {
    destroy() {
      tap?.destroy();
      tooltip.remove();
    },
  };
}

/**
 * Draws the chart into `container`, replacing what was there. A chart
 * redrawn in place (the dashboard's width changed) keeps its distance
 * from the latest month; a first one opens on the latest months. `view`
 * is read and written: the next draw keeps the choice made in this one.
 */
export function renderTagHistoryChart(
  container: HTMLElement,
  data: HistoryEntry[],
  tagName: string,
  milestones?: MilestoneEntry[],
  view: TagHistoryView = {total: true},
): TagHistoryChart {
  const before = container.querySelector<HTMLElement>('.scroll-wrapper');
  const fromEnd = before
    ? before.scrollWidth - before.clientWidth - before.scrollLeft
    : 0;

  let moveStars: (onLine: boolean) => void = () => {};
  container.replaceChildren(
    buildTitle(view.total, () => {
      view.total = !view.total;
      container.classList.toggle(NO_TOTAL, !view.total);
      moveStars(view.total);
      return view.total;
    }),
  );
  container.classList.add('di-history');
  container.classList.toggle(NO_TOTAL, !view.total);

  // The two value axes stay put; the months between them scroll.
  const frame = el('div', 'chart-flex-wrapper di-history-frame');
  const left = el('div', 'y-axis-container di-history-axis');
  const scroller = el('div', 'scroll-wrapper di-history-scroll');
  const right = el('div', 'di-history-axis di-history-axis--total');
  frame.append(left, scroller, right);
  container.appendChild(frame);

  const viewWidth = frame.clientWidth - AXIS_LEFT - AXIS_RIGHT;
  const s = buildScales(data, viewWidth);

  drawSideAxis(
    left,
    AXIS_LEFT,
    true,
    (d3.axisLeft(s.y) as D3Any)
      .tickValues(wholeTicks(s.y, 8))
      .tickFormat(d3.format(',d')),
  );
  drawSideAxis(
    right,
    AXIS_RIGHT,
    false,
    (d3.axisRight(s.total) as D3Any)
      .tickValues(wholeTicks(s.total, 6))
      .tickFormat(d3.format('~s')),
  );

  const svg = d3
    .select(scroller)
    .append('svg')
    .attr('width', s.width)
    .attr('height', HEIGHT)
    .append('g')
    .attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);
  drawGrid(svg, s);
  const months = drawMonths(svg, data, s);
  const line = drawTotalLine(svg, data, s);
  moveStars = drawStars(svg, data, s, milestones, view.total);
  drawYearAxis(svg, s);

  const toEnd = () => {
    scroller.scrollLeft = scroller.scrollWidth - scroller.clientWidth - fromEnd;
  };
  toEnd();
  if (viewWidth > 0 && s.width > viewWidth) {
    container.insertBefore(buildStrip(data, s, scroller, viewWidth), frame);
  }
  // Once more after layout: a dashboard still being put together can
  // report no scroll width yet.
  if (!before) setTimeout(toEnd, 50);

  return wireMonths(data, s, {...months, ...line}, scroller, tagName, view);
}
