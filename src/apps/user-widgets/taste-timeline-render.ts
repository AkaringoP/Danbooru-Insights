/**
 * Taste Timeline's drawing: one column a year, filled to 100% with the
 * shares of the copyrights (or characters) that led some year, Others on top;
 * the years as buttons under the columns, a legend, and the chosen year's
 * detail. A switch gives each column its year's uploads for a height, so
 * that the years can be compared too.
 */
import {
  TASTE_TOP_PER_YEAR,
  type TasteKind,
  type TasteTagCount,
  type TasteTimeline,
} from '../../core/taste-timeline';
import type {DanbooruPost} from '../../types';
import {attachPostHoverCard, hidePostHoverCard} from '../../ui/post-hover-card';
import {motionMs} from '../../ui/motion';
import {counted, tagLabel} from '../../utils';
import {createTwoStepTap, isTouchDevice} from '../../ui/two-step-tap';
import type {TwoStepTapController} from '../../ui/two-step-tap';
import type {D3Any} from '../../types';
import * as d3 from 'd3';
import {compactCount, totalAxisMax} from './shared/axis';
import {othersSearch} from './shared/others-search';
import {OTHERS_COLOR, type TagColors} from './shared/tag-colors';
import {drawSwitch} from './shared/switch';
import {sectionHead, svgEl} from '../../ui/dom';

type Kind = 'copyright' | 'character';

/** The frame's padding and border, both sides. */
const FRAME_INSET = 30;
/** The y axis' room, left of the columns. */
const AXIS_WIDTH = 40;
/** Narrower than this, the plot scrolls sideways instead. */
const MIN_COLUMN = 44;
const PLOT_HEIGHT = 200;
const PLOT_TOP = 8;
/** Room under the 0% line for its label. */
const PLOT_BOTTOM = 6;
/** The axis' steps for the shares: a line of the grid every 25%. */
const SHARE_STEPS = 4;
/** A share is written on a segment from this height up. */
const LABEL_MIN_HEIGHT = 16;
/**
 * Room over the tallest year for the uploads written on it, as a share of
 * its height.
 */
const TOTAL_ROOM = 0.06;
/** A bar from this width up has room for a share's decimal ("26.4%"). */
const DECIMAL_MIN_BAR = 38;

export interface TasteTimelineOptions {
  /** The account's name as a search term (`user:<name>`). */
  userName: string;
  signal: AbortSignal;
  /** The dashboard's tag colours, the pie's too. */
  tagColors: TagColors;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
  fetchPostDetails(postId: number): Promise<DanbooruPost | null>;
  /**
   * The stored posts are being updated in this open (the fields backfill):
   * without data the widget says it waits for that, not for a sync.
   */
  updating?: boolean;
}

/** Without data while the stored posts' update runs: it is drawn after. */
const TASTE_UPDATING_NOTE = 'Shown once the stored posts are updated.';
/**
 * Without data otherwise: a sync under way or stopped short, a gap in the
 * stored posts, an update of them that is waiting to be tried again.
 */
const TASTE_INCOMPLETE_NOTE =
  'Shown once the stored posts are complete and up to date.';

/** A segment of a column: a series' (or Others') share of the year. */
interface Segment {
  /** Its place among the series, and so in the legend; null for Others. */
  series: number | null;
  tag: string | null;
  count: number;
  color: string;
}

/**
 * The segments of year `i`, bottom up: the series by their uploads of that
 * year, the most first (equal ones in the legend's order), then Others (the
 * year's uploads not in them). Overlaps (a crossover holds two
 * works) can make the series add up past the year's uploads; the column is
 * then filled by their sum, and Others is empty.
 */
export function yearSegments(
  kind: TasteKind,
  posts: number,
  i: number,
  colors: readonly string[],
): Segment[] {
  const segments: Segment[] = kind.series
    .map((s, k) => ({
      series: k,
      tag: s.tag,
      count: s.counts[i] ?? 0,
      color: colors[k],
    }))
    .sort((a, b) => b.count - a.count);
  const sum = segments.reduce((n, s) => n + s.count, 0);
  segments.push({
    series: null,
    tag: null,
    count: Math.max(0, posts - sum),
    color: OTHERS_COLOR,
  });
  return segments;
}

/**
 * A tag's share of a year's uploads, to one decimal. A whole number is
 * exact: "100%" is every upload of the year and "0%" none, so a share that
 * would only round to them reads 99.9% or <0.1%.
 */
export function yearShare(count: number, of: number): string {
  if (of <= 0 || count <= 0) return '0%';
  if ((count * 100) % of === 0) return `${(count * 100) / of}%`;
  const share = (count / of) * 100;
  if (share < 0.1) return '<0.1%';
  return `${Math.min(share, 99.9).toFixed(1)}%`;
}

/**
 * The share written on a segment: {@link yearShare}, or a whole percent
 * on a bar too narrow for the decimal (never 100 for less than all).
 */
export function segmentLabel(count: number, of: number, bar: number): string {
  if (bar >= DECIMAL_MIN_BAR || count >= of) return yearShare(count, of);
  return `${Math.min(99, Math.round((count / of) * 100))}%`;
}

function searchUrl(terms: string): string {
  return `/posts?tags=${encodeURIComponent(terms)}`;
}

/** A marked series' uploads stand this far over its segment's top. */
const COUNT_GAP = 4;
/** Two numbers of a column closer than this would run into each other. */
const NUMBER_ROOM = 13;

/** What the columns show. */
interface View {
  kind: TasteKind;
  /** Its series' colours, in their order. */
  colors: readonly string[];
  /** Each as tall as its year's uploads, not all of them full. */
  compare: boolean;
}

/**
 * The uploads' axis while the years are compared: of 3 to 5 round steps,
 * those that leave the least room over the tallest year.
 */
function uploadsAxis(posts: readonly number[]): {max: number; steps: number} {
  const tallest = Math.max(...posts) * (1 + TOTAL_ROOM);
  return [4, 5, 3]
    .map(steps => ({max: totalAxisMax(tallest, steps), steps}))
    .reduce((best, axis) => (axis.max < best.max ? axis : best));
}

/** The height of year `i`'s column. */
function columnHeight(data: TasteTimeline, view: View, i: number): number {
  if (!view.compare) return PLOT_HEIGHT;
  return (PLOT_HEIGHT * data.posts[i]) / uploadsAxis(data.posts).max;
}

/** The plot: the axis, then one column per year. */
function drawPlot(
  data: TasteTimeline,
  view: View,
  column: number,
  selected: number,
  onPick: (i: number) => void,
): SVGSVGElement {
  const width = AXIS_WIDTH + column * data.years.length;
  const height = PLOT_TOP + PLOT_HEIGHT + PLOT_BOTTOM;
  const {kind, compare} = view;
  const name = kind === data.character ? 'character' : 'copyright';
  const svg = svgEl('svg', {
    class: 'di-taste-svg',
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    'aria-hidden': 'true',
  });
  const axis = uploadsAxis(data.posts);
  const steps = compare ? axis.steps : SHARE_STEPS;
  for (let step = 0; step <= steps; step++) {
    const part = step / steps;
    const y = PLOT_TOP + PLOT_HEIGHT * (1 - part);
    svg.append(
      svgEl('line', {
        class: 'di-taste-grid',
        x1: AXIS_WIDTH,
        x2: width,
        y1: y,
        y2: y,
      }),
    );
    const label = svgEl('text', {
      class: 'di-taste-axis',
      x: AXIS_WIDTH - 6,
      y: y + 4,
      'text-anchor': 'end',
    });
    label.textContent = compare
      ? compactCount((axis.max / steps) * step)
      : `${part * 100}%`;
    svg.append(label);
  }
  const bar = Math.min(column * 0.64, 72);
  data.years.forEach((year, i) => {
    const g = svgEl('g', {
      class:
        'di-taste-column' + (i === selected ? ' di-taste-column--active' : ''),
      'data-year': year,
    });
    g.addEventListener('click', () => onPick(i));
    const x = AXIS_WIDTH + column * i + (column - bar) / 2;
    const segments = yearSegments(kind, data.posts[i], i, view.colors);
    const fill = Math.max(
      data.posts[i],
      segments.reduce((n, s) => n + s.count, 0),
    );
    const full = columnHeight(data, view, i);
    let top = PLOT_TOP + PLOT_HEIGHT;
    const counts: SVGTextElement[] = [];
    for (const s of segments) {
      const key = seriesKey(s.series);
      const h = fill > 0 ? (full * s.count) / fill : 0;
      top -= h;
      // Seen while the series is marked; a year without it says 0.
      if (compare) {
        const count = svgEl('text', {
          class: 'di-taste-marked-count',
          x: x + bar / 2,
          y: top - COUNT_GAP,
          'text-anchor': 'middle',
          'data-series': key,
        });
        count.textContent = s.count.toLocaleString();
        counts.push(count);
      }
      if (h <= 0) continue;
      const rect = svgEl('rect', {
        class: 'di-taste-seg',
        x,
        y: top,
        width: bar,
        height: h,
        fill: s.color,
        'data-series': key,
        ...(s.tag ? {} : {'data-others': ''}),
      });
      const title = svgEl('title', {});
      title.textContent = `${s.tag ? tagLabel(s.tag, name) : 'Others'} · ${year}: ${s.count.toLocaleString()} (${yearShare(s.count, data.posts[i])})`;
      rect.append(title);
      g.append(rect);
      if (s.tag && h >= LABEL_MIN_HEIGHT && bar >= 26) {
        const text = svgEl('text', {
          class: 'di-taste-share',
          x: x + bar / 2,
          y: top + h / 2 + 4,
          'text-anchor': 'middle',
          'data-series': key,
        });
        text.textContent = segmentLabel(s.count, data.posts[i], bar);
        g.append(text);
      }
    }
    if (compare) {
      const total = svgEl('text', {
        class: 'di-taste-total',
        x: x + bar / 2,
        y: PLOT_TOP + PLOT_HEIGHT - full - 4,
        'text-anchor': 'middle',
      });
      total.textContent = data.posts[i].toLocaleString();
      // Last, over the segments above the one they count.
      g.append(total, ...counts);
    }
    svg.append(g);
  });
  return svg;
}

/** How long the columns take to move to another view. */
const MORPH_MS = 450;
/** Each column starts this much after the one before it. */
const MORPH_STAGGER_MS = 40;

/** The height the series fill in year `i`'s column. */
function seriesHeight(data: TasteTimeline, view: View, i: number): number {
  const sum = view.kind.series.reduce((n, s) => n + (s.counts[i] ?? 0), 0);
  const fill = Math.max(data.posts[i], sum);
  return fill > 0 ? (columnHeight(data, view, i) * sum) / fill : 0;
}

/**
 * Moves the columns just drawn from where the previous view (the other
 * kind, or the other heights) left them: in each column the series start
 * squeezed (or stretched) into the height the previous view's series
 * filled, Others above them to that column's top, and grow (or shrink) to
 * their own while Others follows, the columns one after another; the
 * numbers written on them fade in after. Nothing moves under reduced
 * motion.
 */
function morphColumns(
  svg: SVGSVGElement,
  data: TasteTimeline,
  from: View,
  to: View,
): void {
  const ms = motionMs(MORPH_MS);
  if (ms <= 0) return;
  const base = PLOT_TOP + PLOT_HEIGHT;
  svg.querySelectorAll<SVGGElement>('.di-taste-column').forEach((g, i) => {
    const column = columnHeight(data, from, i);
    const was = seriesHeight(data, from, i);
    const now = seriesHeight(data, to, i);
    const scale = now > 0 ? was / now : 0;
    const delay = i * MORPH_STAGGER_MS;
    for (const rect of g.querySelectorAll<SVGRectElement>('.di-taste-seg')) {
      const y = Number(rect.getAttribute('y'));
      const h = Number(rect.getAttribute('height'));
      // Others, above the series: from the column's top down to their end.
      const start = rect.hasAttribute('data-others')
        ? {y: base - column, h: column - was}
        : {y: base - (base - y) * scale, h: h * scale};
      rect.setAttribute('y', String(start.y));
      rect.setAttribute('height', String(Math.max(0, start.h)));
      (d3.select(rect) as D3Any)
        .transition('morph')
        .delay(delay)
        .duration(ms)
        .ease(d3.easeCubicOut)
        .attr('y', y)
        .attr('height', h);
    }
    for (const text of g.querySelectorAll<SVGTextElement>(
      '.di-taste-share, .di-taste-total',
    )) {
      text.setAttribute('opacity', '0');
      (d3.select(text) as D3Any)
        .transition('morph')
        .delay(delay + ms * 0.6)
        .duration(ms * 0.4)
        .attr('opacity', 1);
    }
  });
}

/** The chosen year's marker, `i` years along the row. */
const markerPlace = (column: number, i: number) =>
  `translateX(${column * i}px)`;

/**
 * The years under the columns, as buttons that choose the detail, and the
 * marker behind the chosen one, which slides to the next one chosen.
 */
function drawYears(
  data: TasteTimeline,
  column: number,
  selected: number,
  onPick: (i: number) => void,
): HTMLElement {
  const row = document.createElement('div');
  row.className = 'di-taste-years';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Years');
  row.style.paddingLeft = `${AXIS_WIDTH}px`;
  const marker = document.createElement('span');
  marker.className = 'di-taste-year-marker';
  marker.setAttribute('aria-hidden', 'true');
  marker.style.left = `${AXIS_WIDTH}px`;
  marker.style.width = `${column}px`;
  marker.style.transform = markerPlace(column, selected);
  row.append(marker);
  data.years.forEach((year, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'di-taste-year';
    b.textContent = year;
    b.style.width = `${column}px`;
    b.setAttribute('aria-pressed', String(i === selected));
    b.setAttribute(
      'aria-label',
      `${year}, ${counted(data.posts[i], 'upload')}`,
    );
    b.addEventListener('click', () => onPick(i));
    row.append(b);
  });
  return row;
}

/**
 * Moves the choice from one year to another on what is drawn: the marker
 * slides under the new year, and its detail comes in from the side the
 * year lies on. Nothing else is redrawn, so both can be seen to move.
 */
function moveSelection(
  host: HTMLElement,
  column: number,
  from: number,
  to: number,
  detail: HTMLElement,
): void {
  const marker = host.querySelector<HTMLElement>('.di-taste-year-marker');
  if (marker) marker.style.transform = markerPlace(column, to);
  host
    .querySelectorAll('.di-taste-year')
    .forEach((b, i) => b.setAttribute('aria-pressed', String(i === to)));
  host
    .querySelectorAll('.di-taste-column')
    .forEach((g, i) => g.classList.toggle('di-taste-column--active', i === to));
  detail.classList.add(
    to > from ? 'di-taste-detail--later' : 'di-taste-detail--earlier',
  );
  host.querySelector('.di-taste-detail')?.replaceWith(detail);
}

/** A segment's series, as its rect, its share and its legend item say it. */
const seriesKey = (k: number | null) => (k === null ? 'others' : String(k));

function drawLegend(
  kind: TasteKind,
  name: Kind,
  userName: string,
  colors: readonly string[],
  year: string,
): HTMLElement {
  const list = document.createElement('ul');
  list.className = 'di-taste-legend';
  kind.series.forEach((s, k) => {
    list.append(
      legendItem(
        seriesKey(k),
        tagLabel(s.tag, name),
        colors[k],
        searchUrl(`user:${userName} ${s.tag}`),
      ),
    );
  });
  list.append(
    legendItem(
      seriesKey(null),
      'Others',
      OTHERS_COLOR,
      othersUrl(kind, userName, year),
    ),
  );
  return list;
}

/**
 * The uploads of `year` in none of the series, or null when the viewer's tag
 * limit does not take the search. By the year, unlike a series' own link:
 * what Others holds is another thing each year.
 */
function othersUrl(
  kind: TasteKind,
  userName: string,
  year: string,
): string | null {
  const query = othersSearch(
    userName,
    kind.series.map(s => s.tag),
    yearTerm(year),
  );
  return query && searchUrl(query);
}

function legendItem(
  key: string,
  label: string,
  color: string,
  href: string | null,
): HTMLElement {
  const li = document.createElement('li');
  li.dataset.series = key;
  const swatch = document.createElement('span');
  swatch.className = 'di-taste-swatch';
  swatch.style.background = color;
  const name = href
    ? document.createElement('a')
    : document.createElement('span');
  name.textContent = label;
  if (name instanceof HTMLAnchorElement && href) {
    name.className = 'di-taste-link';
    name.href = href;
    name.target = '_blank';
  }
  li.append(swatch, name);
  return li;
}

/**
 * Makes room in each column for the marked series' uploads, written over its
 * segment while the years are compared: another series' share there is
 * hidden. (The years' totals are away while a series is marked.)
 */
function makeRoomForCounts(plot: SVGSVGElement, key: string | null): void {
  const yOf = (el: Element) => Number(el.getAttribute('y'));
  for (const g of plot.querySelectorAll('.di-taste-column')) {
    const count = [...g.querySelectorAll('.di-taste-marked-count')].find(
      el => el.getAttribute('data-series') === key,
    );
    for (const share of g.querySelectorAll('.di-taste-share')) {
      share.classList.toggle(
        'di-taste-share--under',
        count !== undefined &&
          share.getAttribute('data-series') !== key &&
          Math.abs(yOf(share) - yOf(count)) < NUMBER_ROOM,
      );
    }
  }
}

/**
 * Marks one series in the plot, the others dimmed (`null` for none): its
 * legend item under a mouse, a keyboard focus or a tap. While the years are
 * compared, each column gives the series' uploads of that year in place of
 * its total.
 */
function highlightSeries(
  plot: SVGSVGElement,
  legend: HTMLElement,
  key: string | null,
): void {
  plot.classList.toggle('di-taste-svg--focus', key !== null);
  legend.classList.toggle('di-taste-legend--focus', key !== null);
  for (const el of plot.querySelectorAll('[data-series]')) {
    el.classList.toggle('di-taste-on', el.getAttribute('data-series') === key);
  }
  makeRoomForCounts(plot, key);
  for (const li of legend.querySelectorAll<HTMLElement>('li')) {
    li.classList.toggle('di-taste-on', li.dataset.series === key);
  }
}

/**
 * The legend's items mark their series in the plot. A mouse: while it is
 * on the item. A keyboard: while its link has the focus. A touch screen:
 * the first tap marks it, a second follows the link (Others without
 * one clears), a tap elsewhere clears. Returns the tap controller to end.
 */
function wireLegend(
  plot: SVGSVGElement,
  legend: HTMLElement,
): TwoStepTapController<string> | null {
  const mark = (key: string | null) => highlightSeries(plot, legend, key);
  const keyOf = (t: EventTarget | null) =>
    (t as Element | null)?.closest<HTMLElement>('li[data-series]')?.dataset
      .series ?? null;
  legend.addEventListener('focusin', e => {
    if ((e.target as Element).matches(':focus-visible')) mark(keyOf(e.target));
  });
  legend.addEventListener('focusout', () => mark(null));
  if (!isTouchDevice()) {
    legend.addEventListener('mouseover', e => mark(keyOf(e.target)));
    legend.addEventListener('mouseleave', () => mark(null));
    return null;
  }
  const tap = createTwoStepTap<string>({
    insideElements: () => [legend],
    onFirstTap: mark,
    onSecondTap: () => mark(null),
    onReset: () => mark(null),
  });
  legend.addEventListener('click', e => {
    const key = keyOf(e.target);
    if (key === null) return;
    // The first tap only marks: the link waits for the second.
    if (!tap.tap(key)) e.preventDefault();
  });
  return tap;
}

/** One line of the detail: a heading over its tags, each a search. */
function detailTags(
  heading: string,
  kind: Kind,
  tags: TasteTagCount[],
  posts: number,
  userName: string,
  year: string,
): HTMLElement {
  const box = document.createElement('div');
  box.className = 'di-taste-detail-part';
  const k = document.createElement('div');
  k.className = 'di-taste-detail-key';
  k.textContent = heading;
  box.append(k);
  if (tags.length === 0) {
    box.append('—');
    return box;
  }
  tags.forEach(({tag, count}, i) => {
    if (i > 0) box.append(' · ');
    const a = document.createElement('a');
    a.className = 'di-taste-link';
    a.href = searchUrl(`user:${userName} ${tag} ${yearTerm(year)}`);
    a.target = '_blank';
    a.textContent = tagLabel(tag, kind);
    // The count shows why shares can pass 100% together: a crossover counts
    // for each of its copyrights. A no-break space keeps the two on one line.
    box.append(
      a,
      ` ${count.toLocaleString()}\u00a0(${yearShare(count, posts)})`,
    );
  });
  return box;
}

/**
 * The tags whose share of the uploads rose clearly from the year before,
 * each with its share then and now ("12.5% → 23.9%").
 */
function detailRises(
  kind: Kind,
  data: TasteTimeline,
  i: number,
  userName: string,
): HTMLElement {
  const year = data.years[i];
  const box = document.createElement('div');
  box.className = 'di-taste-detail-part';
  const k = document.createElement('div');
  k.className = 'di-taste-detail-key';
  k.textContent = `Up from ${data.years[i - 1]}`;
  box.append(k);
  data[kind].rising[i].forEach(({tag, count, before}, n) => {
    if (n > 0) box.append(' · ');
    const a = document.createElement('a');
    a.className = 'di-taste-link';
    a.href = searchUrl(`user:${userName} ${tag} ${yearTerm(year)}`);
    a.target = '_blank';
    a.textContent = tagLabel(tag, kind);
    const was = yearShare(before, data.posts[i - 1]);
    const now = yearShare(count, data.posts[i]);
    // No-break spaces keep a tag's two shares on one line.
    box.append(a, ` ${was}\u00a0→\u00a0${now}`);
  });
  return box;
}

/** A year as Danbooru reads a bare date: in the account's time zone. */
function yearTerm(year: string): string {
  return `date:${year}-01-01...${Number(year) + 1}-01-01`;
}

/**
 * The chosen year in words, of the kind the columns show: a Character
 * timeline's detail says nothing of copyrights.
 */
function drawDetail(
  data: TasteTimeline,
  kind: Kind,
  i: number,
  options: TasteTimelineOptions,
): HTMLElement {
  const year = data.years[i];
  const posts = data.posts[i];
  const series = data[kind];
  const box = document.createElement('div');
  box.className = 'di-taste-detail';

  const head = document.createElement('div');
  head.className = 'di-taste-detail-part';
  const k = document.createElement('div');
  k.className = 'di-taste-detail-key';
  k.textContent = year;
  const count = document.createElement('a');
  count.className = 'di-taste-link di-taste-detail-count';
  count.href = searchUrl(`user:${options.userName} ${yearTerm(year)}`);
  count.target = '_blank';
  count.textContent = posts.toLocaleString();
  // Tags, not characters: a costume has a tag of its own.
  const different = series.tags[i].toLocaleString();
  head.append(k, count, ` uploads · ${different} ${kind} tags`);
  box.append(
    head,
    detailTags(
      `Top ${kind}s`,
      kind,
      series.top[i],
      posts,
      options.userName,
      year,
    ),
  );
  // Left out of a year nothing rose clearly in, and of the first.
  if (series.rising[i].length > 0) {
    box.append(detailRises(kind, data, i, options.userName));
  }

  const best = data.best[i];
  const part = document.createElement('div');
  part.className = 'di-taste-detail-part';
  const bk = document.createElement('div');
  bk.className = 'di-taste-detail-key';
  bk.textContent = 'Best score';
  part.append(bk);
  if (best) {
    const a = document.createElement('a');
    a.className = 'di-taste-link';
    a.href = `/posts/${best.id}`;
    a.target = '_blank';
    a.textContent = `#${best.id}`;
    attachPostHoverCard(a, best.id, options.fetchPostDetails);
    part.append(a, ` · score ${best.score.toLocaleString()}`);
  } else {
    part.append('—');
  }
  box.append(part);
  return box;
}

function note(host: HTMLElement, text: string): void {
  const p = document.createElement('p');
  p.className = 'di-taste-note';
  p.textContent = text;
  host.append(p);
}

/** The header: the title and the Copyright / Character switch. */
function drawHeader(
  kind: Kind,
  onKind: ((k: Kind) => void) | null,
): HTMLElement {
  const head = sectionHead('Taste Timeline');
  if (!onKind) return head;
  const tabs = document.createElement('div');
  tabs.className = 'di-taste-tabs';
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Tags shown');
  for (const [k, label] of [
    ['copyright', 'Copyright'],
    ['character', 'Character'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'di-pie-tab' + (k === kind ? ' active' : '');
    b.textContent = label;
    b.setAttribute('aria-pressed', String(k === kind));
    b.addEventListener('click', () => onKind(k));
    tabs.append(b);
  }
  head.append(tabs);
  return head;
}

/**
 * Draws the widget into `host`, in place of what it held. `data` null: the
 * rows cannot stand for the uploads yet (a sync under way, rows before
 * fields version 2).
 */
export function renderTasteTimeline(
  host: HTMLElement,
  data: TasteTimeline | null,
  options: TasteTimelineOptions,
): void {
  host.classList.add('di-taste');
  host.replaceChildren();
  options.signal.addEventListener('abort', hidePostHoverCard);
  if (!data) {
    host.append(drawHeader('copyright', null));
    note(host, options.updating ? TASTE_UPDATING_NOTE : TASTE_INCOMPLETE_NOTE);
    return;
  }
  if (data.years.length < 2) {
    host.append(drawHeader('copyright', null));
    note(host, 'Shown once there are uploads in two years or more.');
    return;
  }

  const colorsOf = (k: Kind) =>
    options.tagColors(
      k,
      data[k].series.map(s => s.tag),
    );
  let kind: Kind = 'copyright';
  let compare = false;
  let selected = data.years.length - 1;

  // The old content is measured and replaced in one step: a layout with
  // the widget empty (a width read after emptying it) let Firefox's scroll
  // anchoring move to the widget below and scroll the page by the widget's
  // height when the new content came in.
  let legendTap: TwoStepTapController<string> | null = null;
  options.signal.addEventListener('abort', () => legendTap?.destroy());
  const draw = (morphFrom?: Kind) => {
    legendTap?.destroy();
    const keepScroll =
      host.querySelector<HTMLElement>('.di-taste-scroll')?.scrollLeft ?? null;
    const avail = Math.max(0, host.clientWidth - FRAME_INSET - AXIS_WIDTH);
    hidePostHoverCard();
    const column = Math.max(MIN_COLUMN, avail / data.years.length);
    const view = (): View => ({
      kind: data[kind],
      colors: colorsOf(kind),
      compare,
    });
    const pick = (i: number) => {
      if (i !== selected) {
        hidePostHoverCard();
        const detail = drawDetail(data, kind, i, options);
        moveSelection(host, column, selected, i, detail);
        selected = i;
        const others = legend.querySelector<HTMLAnchorElement>(
          `[data-series="${seriesKey(null)}"] a`,
        );
        const url = othersUrl(data[kind], options.userName, data.years[i]);
        if (others && url) others.href = url;
      }
      host
        .querySelectorAll<HTMLButtonElement>('.di-taste-year')
        [i]?.focus({preventScroll: true});
    };

    const header = drawHeader(kind, k => {
      const from = kind;
      kind = k;
      draw(from === k ? undefined : from);
    });
    const frame = document.createElement('div');
    frame.className = 'di-taste-frame';
    const sub = document.createElement('p');
    sub.className = 'di-taste-sub';
    sub.textContent = `Uploads by ${kind} · any year's top ${TASTE_TOP_PER_YEAR}`;
    const scroll = document.createElement('div');
    scroll.className = 'di-taste-scroll';
    const plot = drawPlot(data, view(), column, selected, pick);
    const legend = drawLegend(
      data[kind],
      kind,
      options.userName,
      colorsOf(kind),
      data.years[selected],
    );
    legendTap = wireLegend(plot, legend);
    scroll.append(plot, drawYears(data, column, selected, pick));
    const top = document.createElement('div');
    top.className = 'di-taste-top';
    top.append(
      sub,
      // Only what is in the plot is drawn again: the switch keeps the
      // focus and slides, and the legend stays wired to the same plot.
      drawSwitch('Compare years', compare, on => {
        const from = view();
        compare = on;
        const next = drawPlot(data, view(), column, selected, pick);
        plot.replaceChildren(...next.childNodes);
        morphColumns(plot, data, from, view());
      }),
    );
    frame.append(
      top,
      scroll,
      legend,
      drawDetail(data, kind, selected, options),
    );
    host.replaceChildren(header, frame);
    // The latest years in view on a narrow screen, then where the viewer
    // left them.
    scroll.scrollLeft = keepScroll ?? scroll.scrollWidth;
    if (morphFrom) {
      morphColumns(plot, data, {...view(), kind: data[morphFrom]}, view());
    }
  };

  draw();
  let pending = 0;
  options.listen(window, 'resize', () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => draw());
  });
}
