import {AnalyticsDataManager} from '../../core/analytics-data-manager';
import type {
  LevelChangeEvent,
  MonthlyStatEntry,
} from '../../core/analytics-data-manager';
import {escapeHtml} from '../../utils';
import type {MilestoneEntry} from '../../types';
import {calcTooltipPositionAbove} from '../../ui/popover-utils';
import {createTwoStepTap, isTouchDevice} from '../../ui/two-step-tap';
import type {ChartContext} from './shared/chart-context';
import {RATING_COLORS, RATING_KEYS, RATING_LABELS} from './shared/ratings';

// ============================================================
// MONTHLY HISTORY CHART
// ============================================================

/** "G 80 · S 25 · Q 10 · E 5": a month's uploads by rating. */
function ratingLine(m: MonthlyStatEntry): string {
  return RATING_KEYS.map(
    k => `${k.toUpperCase()} ${m.ratings[k].toLocaleString()}`,
  ).join(' · ');
}

/**
 * A month's bar cut by rating, General at the bottom, drawn over the
 * whole bar and shown only while the chart shows ratings.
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
    return `<rect x="${x}" y="${top}" width="${width}" height="${h}" fill="${RATING_COLORS[k]}" />`;
  }).join('');
  return `<g class="di-monthly-segs">${rects}</g>`;
}

/**
 * The title, the rating key (shown under By rating only) and the Total /
 * By rating switch, which toggles a class on `chartDiv`: the bars are
 * drawn both ways once, and a switch draws nothing again.
 */
function buildMonthlyHead(chartDiv: HTMLElement): HTMLElement {
  const head = document.createElement('div');
  head.className = 'di-monthly-head';
  const title = document.createElement('h3');
  title.className = 'di-monthly-title';
  title.textContent = '📅 Monthly Activity';

  const key = document.createElement('ul');
  key.className = 'di-monthly-legend';
  for (const k of RATING_KEYS) {
    const item = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'di-monthly-swatch';
    swatch.style.backgroundColor = RATING_COLORS[k];
    item.append(swatch, RATING_LABELS[k]);
    key.append(item);
  }

  const tabs = document.createElement('div');
  tabs.className = 'di-monthly-tabs';
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Bars');
  const buttons = (
    [
      ['total', 'Total'],
      ['rating', 'By rating'],
    ] as const
  ).map(([mode, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'di-pie-tab';
    b.textContent = label;
    b.dataset.bars = mode;
    return b;
  });
  const select = (mode: string) => {
    chartDiv.classList.toggle('di-monthly-chart--rating', mode === 'rating');
    for (const b of buttons) {
      const on = b.dataset.bars === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  for (const b of buttons) {
    b.addEventListener('click', () => select(b.dataset.bars ?? 'total'));
  }
  select('total');
  tabs.append(...buttons);

  const controls = document.createElement('div');
  controls.className = 'di-monthly-controls';
  controls.append(key, tabs);
  head.append(title, controls);
  return head;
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

  let tickMax = Math.ceil(maxCount / 500) * 500;
  if (tickMax < 500) tickMax = 500;

  let tickStep = 500;
  if (tickMax <= 2000) {
    tickStep = tickMax / 4;
  }

  const numTicks = Math.round(tickMax / tickStep);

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

  monthly.forEach((m: MonthlyStatEntry, idx: number) => {
    const x = padLeftScroll + step * idx + (step - barWidth) / 2;
    const barH = (m.count / tickMax) * (vHeight - padBottom - padTop);
    const y = vHeight - padBottom - barH;

    const colX = padLeftScroll + step * idx;
    const colWidth = step;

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
    const searchUrl = `/posts?tags=user:${encodeURIComponent(context.targetUser.normalizedName)}+${dateFilter}`;

    const label = escapeHtml(m.label);
    const posts = `${m.count.toLocaleString()} posts`;
    const isLast = idx === monthly.length - 1;
    svg += `
      <g class="month-column di-monthly-column" data-search-url="${escapeHtml(searchUrl)}" data-label="${label}" data-posts="${posts}" data-ratings="${ratingLine(m)}" role="link" aria-label="${label}: ${posts}" tabindex="${isLast ? 0 : -1}">
        <rect class="column-overlay" x="${colX}" y="0" width="${colWidth}" height="${vHeight - padBottom}" fill="transparent" />
        <rect class="monthly-bar" x="${x}" y="${y}" width="${barWidth}" height="${barH}" fill="#40c463" rx="2" />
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

  if (levelChanges && levelChanges.length > 0) {
    const [sY, sM] = monthly[0].date.split('-').map(Number);
    levelChanges.forEach((lc: LevelChangeEvent) => {
      const pY = lc.date.getFullYear();
      const pM = lc.date.getMonth() + 1;
      const pD = lc.date.getDate();
      const monthDiff = (pY - sY) * 12 + (pM - sM);
      const daysInMonth = new Date(pY, pM, 0).getDate();
      const frac = (pD - 1) / daysInMonth;
      const idx = monthDiff + frac;

      if (idx < 0 || idx > monthly.length) return;
      const x = padLeftScroll + step * idx;

      svg += `
        <g class="promotion-marker">
           <line x1="${x}" y1="${padTop}" x2="${x}" y2="${vHeight - padBottom}" stroke="#ff5722" stroke-width="2" stroke-dasharray="4 2"></line>
           <rect x="${x - 4}" y="${padTop}" width="8" height="${vHeight - padBottom - padTop}" fill="transparent">
               <title>${lc.date.toLocaleDateString()}: ${lc.fromLevel} → ${lc.toLevel}</title>
           </rect>
        </g>
     `;
    });
  }

  monthly.forEach((mo: MonthlyStatEntry, idx: number) => {
    const mKey = mo.date;
    // The month as written in `created_at` (the viewer's account time zone),
    // as the bars count it — not the browser's calendar (T-702).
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
                   <title>Milestone #${m.milestone} (${day})</title>
               </text>
             `;
        } else {
          svg += `
               <a href="/posts/${m.post.id}" target="_blank" class="di-monthly-star-link">
                  <text class="di-monthly-star ${animClass}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="12" fill="${fill}" stroke="${stroke}" stroke-width="0.5">
                     ★
                     <title>Milestone #${m.milestone} (${day})</title>
                  </text>
               </a>
             `;
        }
      });
    }
  });

  svg += '</svg>';

  chartDiv.appendChild(buildMonthlyHead(chartDiv));
  chartWrapper.innerHTML = svg;
  // Month click → that month's post search; hover, keyboard and touch
  // show the month's count (wireMonthColumns).
  wireMonthColumns(chartWrapper, isTouch2, signal);
  chartDiv.appendChild(mainWrapper);

  container.appendChild(chartDiv);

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
 * - Touch: a tap shows the tooltip, a tap on it opens the search, a second
 *   tap on the month (or a tap elsewhere, or a scroll) hides it.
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
  const columnOf = (target: EventTarget | null) =>
    (target as Element | null)?.closest?.('.month-column') ?? null;
  const openSearch = (column: Element) => {
    const url = column.getAttribute('data-search-url');
    if (url) window.open(url, '_blank');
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
      ` — ${column.getAttribute('data-posts') ?? ''}`,
    );
    if (chartWrapper.closest('.di-monthly-chart--rating')) {
      const split = document.createElement('div');
      split.textContent = column.getAttribute('data-ratings') ?? '';
      tooltip.appendChild(split);
    }
    tooltip.classList.add('di-monthly-tooltip--shown');
    place(column);
  };
  const hide = () => {
    shown?.classList.remove('di-monthly-column--active');
    shown = null;
    keyShown = false;
    tooltip.classList.remove('di-monthly-tooltip--shown');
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
        navigateOnSameTap: false,
      })
    : null;
  if (tap) tooltip.addEventListener('click', () => tap.navigateActive());

  chartWrapper.addEventListener('click', e => {
    const column = columnOf(e.target);
    if (!column) return;
    if (!tap) {
      openSearch(column);
    } else if (tap.active === column) {
      tap.reset();
    } else {
      tap.tap(column);
    }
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

  signal?.addEventListener('abort', () => {
    tap?.destroy();
    tooltip.remove();
  });
}
