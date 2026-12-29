import {AnalyticsDataManager} from '../../core/analytics-data-manager';
import type {
  LevelChangeEvent,
  MonthlyStatEntry,
} from '../../core/analytics/types';
import {escapeHtml, localDateString, ordinal} from '../../utils';
import type {MilestoneEntry} from '../../types';
import {calcTooltipPositionAbove} from '../../ui/popover-utils';
import {
  createTwoStepTap,
  isTouchDevice,
  tapAgainHint,
} from '../../ui/two-step-tap';
import {compactCount, totalAxisMax} from './shared/axis';
import type {ChartContext} from './shared/chart-context';
import * as d3 from 'd3';
import {actAsButton} from '../../ui/keyboard-button';
import {motionMs} from '../../ui/motion';
import {buildPeriodStrip, type PeriodStrip} from '../../ui/period-strip';
import type {D3Any} from '../../types';
import {
  allRatings,
  isAllRatings,
  nextRatingSelection,
  RATING_COLORS,
  RATING_KEYS,
  RATING_LABELS,
  ratingTerm,
} from './shared/ratings';
import type {RatingKey, RatingSelection} from './shared/ratings';

// ============================================================
// MONTHLY HISTORY CHART
// ============================================================

/** "80,25,10,5": a month's uploads by rating, in `RATING_KEYS` order. */
function ratingCounts(m: MonthlyStatEntry): string {
  return RATING_KEYS.map(k => m.ratings[k]).join(',');
}

/** "G 80 · E 5": a month's uploads of the ratings shown. */
function ratingLine(counts: string, sel: RatingSelection): string {
  const n = counts.split(',').map(Number);
  return RATING_KEYS.flatMap((k, i) =>
    sel[k] ? [`${k.toUpperCase()} ${(n[i] ?? 0).toLocaleString()}`] : [],
  ).join(' · ');
}

/**
 * A month's bar cut by rating, one rect a rating with uploads (its full
 * height in `data-h`), shown while some ratings are off, and with all four
 * on for the month whose tooltip is shown (hover, tap, keyboard). `restack`
 * places them, General at the bottom, on the chart's own scale.
 */
function ratingSegments(
  m: MonthlyStatEntry,
  x: number,
  width: number,
  base: number,
  perPost: number,
): string {
  let top = base;
  const rects = RATING_KEYS.map(k => {
    const h = m.ratings[k] * perPost;
    if (h <= 0) return '';
    top -= h;
    return `<rect data-r="${k}" data-h="${h}" x="${x}" y="${top}" width="${width}" height="${h}" fill="${RATING_COLORS[k]}" />`;
  }).join('');
  return `<g class="di-monthly-segs" data-base="${base}">${rects}</g>`;
}

/** The uploads up to and including a month: all, and by rating. */
interface RunningTotal {
  all: number;
  /** In `RATING_KEYS` order. */
  byRating: number[];
}

function runningTotals(monthly: MonthlyStatEntry[]): RunningTotal[] {
  let all = 0;
  const byRating = RATING_KEYS.map(() => 0);
  return monthly.map(m => {
    all += m.count;
    RATING_KEYS.forEach((k, i) => (byRating[i] += m.ratings[k]));
    return {all, byRating: [...byRating]};
  });
}

/** The ratings switched on, as the chart keeps them (all before the first). */
function ratingsOn(chartDiv: HTMLElement | null): RatingSelection {
  const on = chartDiv?.dataset.ratingsOn ?? RATING_KEYS.join('');
  return Object.fromEntries(
    RATING_KEYS.map(k => [k, on.includes(k)]),
  ) as RatingSelection;
}

/** Where the months stand, for the strip over them. */
interface StripPlace {
  scroller: HTMLElement;
  drawingWidth: number;
  left: number;
  right: number;
  max: number;
  months: Array<{date: string; x: number}>;
}

/**
 * The strip of the whole period at the card's top, while the months do not
 * fit and scroll. It is drawn again when the card's width changes. Returns
 * what moves it to another choice of ratings, as the line under it does.
 */
function wirePeriodStrip(
  chartDiv: HTMLElement,
  card: HTMLElement,
  totals: RunningTotal[],
  place: StripPlace,
  signal?: AbortSignal,
): (sel: RatingSelection, ms: number) => void {
  const {scroller, drawingWidth} = place;
  const chosen = (sel: RatingSelection) =>
    totals.map(t =>
      isAllRatings(sel)
        ? t.all
        : RATING_KEYS.reduce(
            (sum, k, i) => sum + (sel[k] ? t.byRating[i] : 0),
            0,
          ),
    );
  let strip: PeriodStrip | null = null;
  let drawing = new AbortController();
  let drawnFor = 0;
  const draw = () => {
    const viewWidth = scroller.clientWidth;
    if (viewWidth === drawnFor) return;
    drawnFor = viewWidth;
    drawing.abort();
    strip?.svg.remove();
    strip = null;
    if (viewWidth <= 0 || viewWidth >= drawingWidth) return;
    drawing = new AbortController();
    strip = buildPeriodStrip({
      ...place,
      viewWidth,
      totals: chosen(ratingsOn(chartDiv)),
      signal: drawing.signal,
    });
    card.prepend(strip.svg);
  };
  draw();
  if (typeof ResizeObserver !== 'undefined') {
    const sizes = new ResizeObserver(draw);
    sizes.observe(scroller);
    if (signal?.aborted) sizes.disconnect();
    else {
      signal?.addEventListener('abort', () => sizes.disconnect(), {once: true});
    }
  }
  return (sel, ms) => strip?.setTotals(chosen(sel), ms);
}

/** The running total's axis, fixed at the chart's right. */
function buildTotalAxis(
  width: number,
  height: number,
  base: number,
  plotHeight: number,
  totalMax: number,
  steps: number,
): HTMLElement {
  let svg = `<svg width="${width}" height="${height}">`;
  for (let i = 0; i <= steps; i++) {
    const y = base - (i / steps) * plotHeight;
    svg += `<text x="5" y="${y + 4}" font-size="11" fill="var(--di-history-total, #c2185b)">${compactCount((totalMax / steps) * i)}</text>`;
  }
  const axis = document.createElement('div');
  axis.className = 'di-monthly-total-axis';
  axis.style.width = `${width}px`;
  axis.setAttribute('aria-hidden', 'true');
  axis.innerHTML = svg + '</svg>';
  return axis;
}

/**
 * A month's running total for `sel`: every upload with all four ratings
 * on, else the uploads of the ratings chosen, as the bars show them.
 */
function totalFor(column: Element, sel: RatingSelection): number {
  if (isAllRatings(sel)) return Number(column.getAttribute('data-total'));
  const n = (column.getAttribute('data-rating-totals') ?? '')
    .split(',')
    .map(Number);
  return RATING_KEYS.reduce((sum, k, i) => sum + (sel[k] ? n[i] || 0 : 0), 0);
}

/** Where a month's running total sits on the line. */
function totalPoint(
  line: Element,
  column: Element,
  sel: RatingSelection,
): {x: number; y: number} {
  const base = Number(line.getAttribute('data-base'));
  const perPost = Number(line.getAttribute('data-per-post'));
  return {
    x: Number(column.getAttribute('data-cx')),
    y: base - totalFor(column, sel) * perPost,
  };
}

function linePath(points: Array<{x: number; y: number}>): string {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join('');
}

/** How long the running total takes to move to another choice of ratings. */
const TOTAL_LINE_MS = 300;

/**
 * Draws the running total for `sel` (the ratings chosen, on the scale of
 * all the uploads: the axis does not move), over `ms`.
 */
function redrawTotalLine(
  chartDiv: HTMLElement,
  sel: RatingSelection,
  ms: number,
): void {
  const line = chartDiv.querySelector('.di-monthly-total-line');
  if (!line) return;
  const d = linePath(
    Array.from(chartDiv.querySelectorAll('.month-column'), column =>
      totalPoint(line, column, sel),
    ),
  );
  if (ms <= 0) {
    if (line.hasAttribute('data-moving')) {
      (d3.select(line) as D3Any).interrupt('total');
      line.removeAttribute('data-moving');
    }
    line.setAttribute('d', d);
    return;
  }
  line.setAttribute('data-moving', '1');
  (d3.select(line) as D3Any)
    .transition('total')
    .duration(ms)
    .ease(d3.easeCubicOut)
    .attr('d', d)
    .on('end', () => line.removeAttribute('data-moving'));
}

/** How long a segment takes to grow, shrink or slide. */
const RESTACK_MS = 300;

/**
 * Moves each month's segments to their places for `sel`: the ratings
 * shown stacked from the base, General at the bottom; a rating not shown
 * flat (height 0) where it would sit, so it grows from there when turned
 * on and the ones above it slide. Over `ms` (none under reduced motion);
 * `done` runs when the move ends and not when another move cuts it off.
 */
function restack(
  chartDiv: HTMLElement,
  sel: RatingSelection,
  ms: number,
  done?: () => void,
): void {
  const rects: SVGRectElement[] = [];
  const places: Array<{y: number; h: number}> = [];
  for (const g of chartDiv.querySelectorAll('.di-monthly-segs')) {
    let top = Number(g.getAttribute('data-base'));
    for (const rect of g.querySelectorAll('rect')) {
      const on = sel[rect.getAttribute('data-r') as RatingKey];
      const h = on ? Number(rect.getAttribute('data-h')) : 0;
      top -= h;
      rects.push(rect);
      places.push({y: top, h});
    }
  }
  if (ms <= 0) {
    // A move under way would go on over these places: stop it first.
    if (chartDiv.dataset.restacking) {
      (d3.selectAll(rects) as D3Any).interrupt('restack');
      delete chartDiv.dataset.restacking;
    }
    rects.forEach((rect, i) => {
      rect.setAttribute('y', String(places[i].y));
      rect.setAttribute('height', String(places[i].h));
    });
    done?.();
    return;
  }
  chartDiv.dataset.restacking = '1';
  (d3.selectAll(rects) as D3Any)
    .data(places)
    .transition('restack')
    .duration(ms)
    .ease(d3.easeCubicOut)
    .attr('y', (p: {y: number}) => p.y)
    .attr('height', (p: {h: number}) => p.h)
    .end()
    .then(
      () => {
        delete chartDiv.dataset.restacking;
        done?.();
      },
      // Cut off by the next move, which runs its own `done`.
      () => {},
    );
}

/** On the chart while its running total is switched off. */
const NO_TOTAL = 'di-monthly-chart--no-total';

/**
 * The line's key (the bars need none, the line and its axis do), a switch:
 * off, the line and its axis fade out and the tooltip leaves the total out.
 */
function buildTotalKey(chartDiv: HTMLElement): HTMLButtonElement {
  const key = document.createElement('button');
  key.type = 'button';
  key.className = 'di-monthly-total-key';
  key.title = 'Show or hide the running total';
  key.setAttribute('aria-pressed', 'true');
  const swatch = document.createElement('span');
  swatch.className = 'di-monthly-total-swatch';
  swatch.setAttribute('aria-hidden', 'true');
  key.append(swatch, 'Cumulative');
  key.addEventListener('click', () => {
    const off = chartDiv.classList.toggle(NO_TOTAL);
    key.setAttribute('aria-pressed', String(!off));
  });
  return key;
}

/**
 * The title and the G / S / Q / E switches. With all four on the bars are
 * the month's total (the month shown in the tooltip cut by rating); a click keeps one rating alone, the next ones add or
 * drop others (`nextRatingSelection`), and the bars then show those
 * ratings stacked, General at the bottom, on the same scale, and the
 * running total follows them. The choice is kept on `chartDiv`
 * (`data-ratings-on`) for the tooltip. Before the switches, the key of the
 * running total's line, which is its switch too. `onRatings` hears a choice
 * and how long the move to it takes.
 */
function buildMonthlyHead(
  chartDiv: HTMLElement,
  onRatings: (sel: RatingSelection, ms: number) => void,
): HTMLElement {
  const head = document.createElement('div');
  head.className = 'di-monthly-head';
  const title = document.createElement('h3');
  title.className = 'di-monthly-title';
  title.textContent = 'Monthly Activity';

  const key = buildTotalKey(chartDiv);

  const bar = document.createElement('div');
  bar.className = 'di-monthly-ratings';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Ratings');
  let sel = allRatings();
  const buttons = RATING_KEYS.map(k => {
    const b = document.createElement('div');
    b.className = 'di-monthly-rating';
    b.dataset.rating = k;
    const label = document.createElement('span');
    label.textContent = k.toUpperCase();
    const dot = document.createElement('span');
    dot.className = 'di-monthly-rating-dot';
    dot.style.setProperty('--di-rating-color', RATING_COLORS[k]);
    b.append(label, dot);
    b.title = RATING_LABELS[k];
    actAsButton(b, `${k.toUpperCase()}: ${RATING_LABELS[k]}`);
    return b;
  });
  // All four on is the plain bar. Leaving it, the segments start as the
  // whole bar, stacked, and the ratings turned off shrink away; going back,
  // they grow to the whole bar first and the plain bar returns at the end.
  const apply = (ms: number) => {
    chartDiv.dataset.ratingsOn = RATING_KEYS.filter(k => sel[k]).join('');
    for (const b of buttons) {
      b.setAttribute(
        'aria-pressed',
        String(sel[b.dataset.rating as RatingKey]),
      );
    }
    const lineMs = ms === 0 ? 0 : motionMs(TOTAL_LINE_MS);
    redrawTotalLine(chartDiv, sel, lineMs);
    onRatings(sel, lineMs);
    const split = 'di-monthly-chart--rating';
    if (isAllRatings(sel)) {
      if (!chartDiv.classList.contains(split)) return;
      restack(chartDiv, sel, ms, () => chartDiv.classList.remove(split));
      return;
    }
    if (!chartDiv.classList.contains(split)) {
      restack(chartDiv, allRatings(), 0);
      chartDiv.classList.add(split);
    }
    restack(chartDiv, sel, ms);
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      sel = nextRatingSelection(sel, b.dataset.rating as RatingKey);
      apply(motionMs(RESTACK_MS));
    });
  }
  apply(0);
  bar.append(...buttons);
  const controls = document.createElement('div');
  controls.className = 'di-monthly-controls';
  controls.append(key, bar);
  head.append(title, controls);
  return head;
}

/** A dashed line where the account's level changed, by day of the month. */
function levelMarkers(
  levelChanges: LevelChangeEvent[],
  monthly: MonthlyStatEntry[],
  step: number,
  plot: {left: number; top: number; base: number},
): string {
  const [sY, sM] = monthly[0].date.split('-').map(Number);
  return levelChanges
    .map(lc => {
      const pY = lc.date.getFullYear();
      const pM = lc.date.getMonth() + 1;
      const daysInMonth = new Date(pY, pM, 0).getDate();
      const idx =
        (pY - sY) * 12 + (pM - sM) + (lc.date.getDate() - 1) / daysInMonth;
      if (idx < 0 || idx > monthly.length) return '';
      const x = plot.left + step * idx;
      return `
        <g class="promotion-marker">
           <line x1="${x}" y1="${plot.top}" x2="${x}" y2="${plot.base}" stroke="#ff5722" stroke-width="2" stroke-dasharray="4 2"></line>
           <rect x="${x - 4}" y="${plot.top}" width="8" height="${plot.base - plot.top}" fill="transparent">
               <title>${localDateString(lc.date)}: ${lc.fromLevel} → ${lc.toLevel}</title>
           </rect>
        </g>
     `;
    })
    .join('');
}

/** The search for a month's uploads: from its first day to the next month's. */
function monthSearchUrl(
  monthly: MonthlyStatEntry[],
  idx: number,
  userName: string,
): string {
  const m = monthly[idx];
  const nextDate = idx < monthly.length - 1 ? monthly[idx + 1].date : null;
  let dateFilter = `date:${m.date}-01`;
  if (nextDate) {
    dateFilter = `date:${m.date}-01...${nextDate}-01`;
  } else {
    const [yy, mm] = m.date.split('-').map(Number);
    const nextMonth = new Date(yy, mm, 1);
    const nextY = nextMonth.getFullYear();
    const nextM = String(nextMonth.getMonth() + 1).padStart(2, '0');
    dateFilter = `date:${m.date}-01...${nextY}-${nextM}-01`;
  }
  return `/posts?tags=user:${encodeURIComponent(userName)}+${dateFilter}`;
}

/**
 * Renders the monthly history chart (SVG bar chart with level change overlays).
 * @param container The dashboard div to append the chart into.
 * @param db The database instance.
 * @param context The chart context providing user information.
 * @param milestones1k Pre-fetched 1k milestone posts.
 * @param levelChanges Pre-fetched level change events.
 * @param signal Ends the chart's tooltip and touch listeners when aborted
 *     (the widget's lifetime).
 */
export async function renderHistoryChart(
  container: HTMLElement,
  dataManager: AnalyticsDataManager,
  context: ChartContext,
  milestones1k: MilestoneEntry[],
  levelChanges: LevelChangeEvent[],
  signal?: AbortSignal,
): Promise<void> {
  let minDate = null;
  if (levelChanges.length > 0) {
    minDate = levelChanges[0].date;
  }

  const isTouch2 = isTouchDevice();

  const monthly = await dataManager.getMonthlyStats(
    context.targetUser,
    minDate,
  );
  if (monthly.length === 0) return;

  const chartDiv = document.createElement('div');
  chartDiv.className = 'di-monthly-chart';

  const minBarWidth = 25;
  const padLeftScroll = 10;
  const padRight = 20;
  const padBottom = 25;
  const padTop = 20;
  const yAxisWidth = 45;
  const totalAxisWidth = 40;

  const maxCount = Math.max(...monthly.map(m => m.count));
  const requiredWidth = padLeftScroll + padRight + monthly.length * minBarWidth;
  const vWidth = Math.max(800, requiredWidth);
  const vHeight = 200;

  const mainWrapper = document.createElement('div');
  mainWrapper.className = 'chart-flex-wrapper di-monthly-frame';

  const yAxisWrapper = document.createElement('div');
  yAxisWrapper.className = 'di-monthly-y-axis';
  yAxisWrapper.style.width = `${yAxisWidth}px`;
  mainWrapper.appendChild(yAxisWrapper);

  const chartWrapper = document.createElement('div');
  chartWrapper.className = 'scroll-wrapper di-monthly-scroll';
  // The months are its Tab stop (the latest first); the arrow keys move
  // between them and scroll the chart with them.
  chartWrapper.setAttribute('role', 'group');
  chartWrapper.setAttribute('aria-label', 'Monthly activity chart');
  mainWrapper.appendChild(chartWrapper);

  // A round step that suits the busiest month: a small account's bars fill
  // the plot as a large one's do.
  const numTicks = 4;
  const tickMax = totalAxisMax(maxCount, numTicks);
  const tickStep = tickMax / numTicks;

  let ySvg = `<svg width="${yAxisWidth}" height="${vHeight}">`;
  for (let i = 0; i <= numTicks; i++) {
    const val = i * tickStep;
    const y =
      vHeight - padBottom - (val / tickMax) * (vHeight - padBottom - padTop);
    ySvg += `<text x="${yAxisWidth - 5}" y="${y + 4}" text-anchor="end" font-size="11" fill="var(--di-chart-axis-secondary, #666)">${val}</text>`;
  }
  ySvg += '</svg>';
  yAxisWrapper.innerHTML = ySvg;

  let svg = `<svg width="${vWidth}" height="${vHeight}">`;

  for (let i = 1; i <= numTicks; i++) {
    const val = i * tickStep;
    const y =
      vHeight - padBottom - (val / tickMax) * (vHeight - padBottom - padTop);
    svg += `<line x1="0" y1="${y}" x2="${vWidth}" y2="${y}" stroke="var(--di-chart-grid, #eee)" stroke-width="1" />`;
  }
  svg += `<line x1="0" y1="${vHeight - padBottom}" x2="${vWidth}" y2="${vHeight - padBottom}" stroke="var(--di-border, #e1e4e8)" />`;

  const barAreaWidth = vWidth - padLeftScroll - padRight;
  const step = barAreaWidth / monthly.length;
  const barWidth = step * 0.75;

  // The running total, a line over the bars on an axis of its own (right).
  const totals = runningTotals(monthly);
  const base = vHeight - padBottom;
  const plotHeight = vHeight - padBottom - padTop;
  const totalMax = totalAxisMax(totals[totals.length - 1].all, numTicks);
  mainWrapper.appendChild(
    buildTotalAxis(
      totalAxisWidth,
      vHeight,
      base,
      plotHeight,
      totalMax,
      numTicks,
    ),
  );
  const centreX = (idx: number) => padLeftScroll + step * idx + step / 2;

  monthly.forEach((m: MonthlyStatEntry, idx: number) => {
    const x = padLeftScroll + step * idx + (step - barWidth) / 2;
    const barH = (m.count / tickMax) * (vHeight - padBottom - padTop);
    const y = vHeight - padBottom - barH;

    const colX = padLeftScroll + step * idx;
    const colWidth = step;

    const searchUrl = monthSearchUrl(
      monthly,
      idx,
      context.targetUser.normalizedName,
    );

    const label = escapeHtml(m.label);
    const posts = `${m.count.toLocaleString()} upload${m.count === 1 ? '' : 's'}`;
    const isLast = idx === monthly.length - 1;
    const total = totals[idx];
    svg += `
      <g class="month-column di-monthly-column" data-search-url="${escapeHtml(searchUrl)}" data-label="${label}" data-posts="${posts}" data-ratings="${ratingCounts(m)}" data-cx="${centreX(idx)}" data-total="${total.all}" data-rating-totals="${total.byRating.join(',')}" role="link" aria-label="${label}: ${posts}, ${total.all.toLocaleString()} in total" tabindex="${isLast ? 0 : -1}">
        <rect class="column-overlay" x="${colX}" y="0" width="${colWidth}" height="${vHeight - padBottom}" fill="transparent" />
        <rect class="monthly-bar" x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="2" />
        ${ratingSegments(m, x, barWidth, vHeight - padBottom, (vHeight - padBottom - padTop) / tickMax)}
      </g>
    `;

    const [year, month] = m.date.split('-');
    const isJan = month === '01';

    if (isJan || idx === 0) {
      const tx = x + barWidth / 2;
      const ty = vHeight - 5;
      const text = isJan ? year : `${year}-${month}`;

      svg += `<text x="${tx}" y="${ty}" text-anchor="middle" font-size="11" fill="var(--di-chart-axis-secondary, #666)">${text}</text>`;
      svg += `<line x1="${tx}" y1="${vHeight - padBottom}" x2="${tx}" y2="${vHeight - padBottom + 3}" stroke="var(--di-border, #e1e4e8)" />`;
    }
  });

  const perPost = plotHeight / totalMax;
  const totalLine = linePath(
    totals.map((t, idx) => ({x: centreX(idx), y: base - t.all * perPost})),
  );
  svg += `<path class="di-monthly-total-line" data-base="${base}" data-per-post="${perPost}" d="${totalLine}" />`;

  svg += levelMarkers(levelChanges, monthly, step, {
    left: padLeftScroll,
    top: padTop,
    base,
  });

  monthly.forEach((mo: MonthlyStatEntry, idx: number) => {
    const mKey = mo.date;
    // The month as written in `created_at` (the viewer's account time zone),
    // as the bars count it, not the browser's calendar.
    const stars = milestones1k.filter(
      (m: MilestoneEntry) => String(m.post.created_at).slice(0, 7) === mKey,
    );

    if (stars.length > 0) {
      const x = padLeftScroll + step * idx + step / 2;

      stars.forEach((m: MilestoneEntry, si: number) => {
        const y = 14 + si * 18;

        let fill = '#ffd700';
        let stroke = '#b8860b';
        let animClass = '';

        if (m.milestone === 1) {
          fill = '#00e676';
          stroke = '#00a050';
        } else if (m.milestone % 10000 === 0) {
          fill = '#ffb300';
          animClass = 'star-shiny';
        }

        const day = escapeHtml(String(m.post.created_at).slice(0, 10));
        if (isTouch2) {
          svg += `
               <text class="di-monthly-star di-monthly-star--passive ${animClass}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="12" fill="${fill}" stroke="${stroke}" stroke-width="0.5">
                   ★
                   <title>${ordinal(m.milestone)} upload (${day})</title>
               </text>
             `;
        } else {
          svg += `
               <a href="/posts/${m.post.id}" target="_blank" class="di-monthly-star-link">
                  <text class="di-monthly-star ${animClass}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="12" fill="${fill}" stroke="${stroke}" stroke-width="0.5">
                     ★
                     <title>${ordinal(m.milestone)} upload (${day})</title>
                  </text>
               </a>
             `;
        }
      });
    }
  });

  // The month shown in the tooltip, marked on the line.
  svg += '<circle class="di-monthly-total-dot" r="4" />';
  svg += '</svg>';

  let moveStrip: ReturnType<typeof wirePeriodStrip> | null = null;
  chartDiv.appendChild(
    buildMonthlyHead(chartDiv, (sel, ms) => moveStrip?.(sel, ms)),
  );
  chartWrapper.innerHTML = svg;
  // Month click → that month's post search; hover, keyboard and touch
  // show the month's count (wireMonthColumns).
  wireMonthColumns(chartWrapper, isTouch2, signal);
  const card = document.createElement('div');
  card.className = 'di-monthly-card';
  card.appendChild(mainWrapper);
  chartDiv.appendChild(card);

  container.appendChild(chartDiv);
  moveStrip = wirePeriodStrip(
    chartDiv,
    card,
    totals,
    {
      scroller: chartWrapper,
      drawingWidth: vWidth,
      left: yAxisWidth,
      right: totalAxisWidth,
      max: totalMax,
      months: monthly.map((m, idx) => ({date: m.date, x: centreX(idx)})),
    },
    signal,
  );

  setTimeout(() => {
    if (chartWrapper) chartWrapper.scrollLeft = chartWrapper.scrollWidth;
  }, 100);

  requestAnimationFrame(() => {
    chartWrapper.scrollLeft = chartWrapper.scrollWidth;
  });
}

/**
 * The month columns' tooltip, keys and clicks, on listeners delegated to
 * the chart's scroll box: the SVG is markup, and Danbooru's CSP blocks
 * inline handlers (see ui/thumb-fallback.ts). Milestone stars are siblings
 * of the columns, not children, so a star never counts as its month.
 *
 * - Mouse: a column's hover shows its tooltip over the bar; a click opens
 *   the month's search.
 * - Keyboard: one Tab stop (the latest month at first); the arrow keys,
 *   Home and End move it, a keyboard focus shows the tooltip, and Enter or
 *   Space opens the search.
 * - Touch: a tap shows the tooltip, a second tap on the month (or a tap on
 *   the tooltip) opens the search, a tap elsewhere or a scroll hides it.
 */
function wireMonthColumns(
  chartWrapper: HTMLElement,
  isTouch: boolean,
  signal?: AbortSignal,
): void {
  const tooltip = document.createElement('div');
  tooltip.className = isTouch
    ? 'di-monthly-tooltip di-monthly-tooltip--touch'
    : 'di-monthly-tooltip';
  tooltip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tooltip);

  let shown: Element | null = null;
  let keyShown = false;
  const dot = chartWrapper.querySelector('.di-monthly-total-dot');
  const columnOf = (target: EventTarget | null) =>
    (target as Element | null)?.closest?.('.month-column') ?? null;
  // The ratings shown (all four while every switch is on, when the month
  // shown is the one bar drawn cut by rating).
  const ratingsShown = () =>
    ratingsOn(chartWrapper.closest<HTMLElement>('.di-monthly-chart'));
  // The month's uploads of the ratings shown: what its bar stands for.
  const openSearch = (column: Element) => {
    const url = column.getAttribute('data-search-url');
    if (!url) return;
    const term = ratingTerm(ratingsShown());
    window.open(term ? `${url}+${term}` : url, '_blank');
  };
  const place = (column: Element) => {
    const bar = column.querySelector('.monthly-bar') ?? column;
    const {top, left} = calcTooltipPositionAbove(
      bar,
      tooltip.offsetWidth,
      tooltip.offsetHeight,
    );
    tooltip.style.top = `${top}px`;
    tooltip.style.left = `${left}px`;
  };
  const show = (column: Element) => {
    shown?.classList.remove('di-monthly-column--active');
    shown = column;
    column.classList.add('di-monthly-column--active');
    const strong = document.createElement('strong');
    strong.textContent = column.getAttribute('data-label') ?? '';
    tooltip.replaceChildren(
      strong,
      `: ${column.getAttribute('data-posts') ?? ''}`,
    );
    const sel = ratingsShown();
    const split = document.createElement('div');
    split.textContent = ratingLine(
      column.getAttribute('data-ratings') ?? '',
      sel,
    );
    tooltip.appendChild(split);
    // The running total of the ratings shown, and its place on the line,
    // while it is switched on.
    const totalOn = !chartWrapper.closest(`.${NO_TOTAL}`);
    if (totalOn) {
      const total = document.createElement('div');
      total.textContent = `Cumulative: ${totalFor(column, sel).toLocaleString()}`;
      tooltip.appendChild(total);
    }
    if (isTouch) tooltip.appendChild(tapAgainHint());
    const line = chartWrapper.querySelector('.di-monthly-total-line');
    if (totalOn && line && dot) {
      const at = totalPoint(line, column, sel);
      dot.setAttribute('cx', String(at.x));
      dot.setAttribute('cy', String(at.y));
      dot.classList.add('di-monthly-total-dot--shown');
    }
    tooltip.classList.add('di-monthly-tooltip--shown');
    place(column);
  };
  const hide = () => {
    shown?.classList.remove('di-monthly-column--active');
    shown = null;
    keyShown = false;
    tooltip.classList.remove('di-monthly-tooltip--shown');
    dot?.classList.remove('di-monthly-total-dot--shown');
  };

  const tap = isTouch
    ? createTwoStepTap<Element>({
        insideElements: () => [chartWrapper, tooltip],
        onFirstTap: show,
        onSecondTap: column => {
          openSearch(column);
          hide();
        },
        onReset: hide,
        resetOnScroll: true,
      })
    : null;
  if (tap) tooltip.addEventListener('click', () => tap.navigateActive());

  chartWrapper.addEventListener('click', e => {
    const column = columnOf(e.target);
    if (!column) return;
    if (tap) tap.tap(column);
    else openSearch(column);
  });
  if (!isTouch) {
    chartWrapper.addEventListener('mouseover', e => {
      const column = columnOf(e.target);
      if (!column || column === shown) return;
      show(column);
      keyShown = false;
    });
    chartWrapper.addEventListener('mouseout', e => {
      const column = columnOf(e.target);
      if (column && column !== columnOf(e.relatedTarget) && !keyShown) {
        hide();
      }
    });
  }
  // A click or a tap must not focus the column: Chrome draws a focus ring
  // on any focused SVG element, and the ring stayed after the click. Only
  // the keyboard moves the focus here.
  chartWrapper.addEventListener('mousedown', e => {
    if (columnOf(e.target)) e.preventDefault();
  });
  chartWrapper.addEventListener('focusin', e => {
    const column = columnOf(e.target);
    if (!column?.matches(':focus-visible')) return;
    show(column);
    keyShown = true;
  });
  chartWrapper.addEventListener('focusout', () => {
    if (keyShown) hide();
  });
  chartWrapper.addEventListener('keydown', e => {
    const column = columnOf(e.target);
    if (!column) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) openSearch(column);
      return;
    }
    const columns = Array.from(chartWrapper.querySelectorAll('.month-column'));
    const i = columns.indexOf(column);
    const target: Record<string, number> = {
      ArrowRight: Math.min(i + 1, columns.length - 1),
      ArrowLeft: Math.max(i - 1, 0),
      Home: 0,
      End: columns.length - 1,
    };
    const next = columns[target[e.key] ?? -1] as SVGGElement | undefined;
    if (!next) return;
    e.preventDefault();
    column.setAttribute('tabindex', '-1');
    next.setAttribute('tabindex', '0');
    next.focus();
  });
  // The chart scrolls sideways (a keyboard move scrolls the focused month
  // into view): the tooltip follows its column.
  chartWrapper.addEventListener('scroll', () => {
    if (shown) place(shown);
  });

  // The months are loaded before this runs: a widget that went meanwhile
  // (its signal already fired, which no listener hears) is cleaned up now.
  const release = () => {
    tap?.destroy();
    tooltip.remove();
  };
  if (signal?.aborted) release();
  else signal?.addEventListener('abort', release, {once: true});
}
