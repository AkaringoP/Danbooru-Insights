/**
 * The whole period in one strip, over a chart whose months scroll: the
 * running total as an area, a label on some Januaries, and a frame on the
 * months the chart is showing. Pressing or dragging on it brings that part
 * of the period into view. Both dashboards' monthly charts have one.
 *
 * Drawn for the eye only: the chart under it holds everything it shows.
 */
import * as d3 from 'd3';
import type {D3Any} from '../types';
import {svgEl} from './dom';

const HEIGHT = 44;
const YEAR_MIN_GAP = 36;

export interface PeriodStripOptions {
  /** Each month's key (`YYYY-MM` first) and its middle in the drawing. */
  months: Array<{date: string; x: number}>;
  /** The running total at each month. */
  totals: number[];
  /** The value at the strip's top. */
  max: number;
  /** The box the months scroll in, and the width of the drawing in it. */
  scroller: HTMLElement;
  drawingWidth: number;
  /** What the box shows of the drawing at once. */
  viewWidth: number;
  /** The widths of the axes that stand beside the box. */
  left: number;
  right: number;
  /** Ends the strip's listener on the box, for a strip drawn again. */
  signal?: AbortSignal;
}

export interface PeriodStrip {
  svg: SVGSVGElement;
  /** Moves the area to other running totals, over `ms`. */
  setTotals(totals: number[], ms: number): void;
}

export function buildPeriodStrip(options: PeriodStripOptions): PeriodStrip {
  const {months, max, scroller, drawingWidth, viewWidth, left} = options;
  const svg = svgEl(
    'svg',
    {
      width: left + viewWidth + options.right,
      height: HEIGHT,
      'aria-hidden': 'true',
    },
    'di-period-strip',
  );
  const scale = viewWidth / drawingWidth;
  const sx = (i: number) => left + months[i].x * scale;
  const sy = (v: number) => HEIGHT - 1 - (v / (max || 1)) * (HEIGHT - 5);
  const linePath = (totals: number[]) =>
    totals.map((v, i) => `${i ? 'L' : 'M'}${sx(i)},${sy(v)}`).join('');
  const areaPath = (totals: number[]) =>
    `${linePath(totals)}L${sx(totals.length - 1)},${HEIGHT}L${sx(0)},${HEIGHT}Z`;

  const area = svgEl(
    'path',
    {d: areaPath(options.totals)},
    'di-period-strip-area',
  );
  const line = svgEl(
    'path',
    {d: linePath(options.totals)},
    'di-period-strip-line',
  );
  svg.append(area, line);

  const januaries = months.flatMap((m, i) =>
    m.date.slice(5, 7) === '01' ? [i] : [],
  );
  const yearWidth = januaries.length > 1 ? viewWidth / januaries.length : 0;
  const every = Math.max(1, Math.ceil(YEAR_MIN_GAP / (yearWidth || 1)));
  januaries.forEach((month, n) => {
    if (n % every) return;
    const x = sx(month);
    svg.append(
      svgEl('line', {x1: x, x2: x, y1: 0, y2: HEIGHT}, 'di-period-strip-tick'),
      svgEl(
        'text',
        {x: x + 3, y: HEIGHT - 4},
        'di-period-strip-year',
        months[month].date.slice(0, 4),
      ),
    );
  });

  const frame = svgEl(
    'rect',
    {
      y: 0.5,
      height: HEIGHT - 1,
      width: Math.max(4, viewWidth * scale),
      rx: 3,
    },
    'di-period-strip-window',
  );
  svg.append(frame);
  const follow = () => {
    frame.setAttribute('x', String(left + scroller.scrollLeft * scale));
  };
  follow();
  scroller.addEventListener('scroll', follow, {signal: options.signal});

  const bring = (e: PointerEvent) => {
    const at = e.clientX - svg.getBoundingClientRect().left - left;
    scroller.scrollLeft = at / scale - viewWidth / 2;
  };
  svg.addEventListener('pointerdown', e => {
    svg.setPointerCapture?.(e.pointerId);
    bring(e);
  });
  svg.addEventListener('pointermove', e => {
    if (e.buttons & 1) bring(e);
  });

  return {
    svg,
    setTotals(totals, ms) {
      const paths: Array<[SVGPathElement, string]> = [
        [area, areaPath(totals)],
        [line, linePath(totals)],
      ];
      for (const [path, d] of paths) {
        if (ms > 0) {
          (d3.select(path) as D3Any)
            .transition()
            .duration(ms)
            .ease(d3.easeCubicOut)
            .attr('d', d);
        } else {
          path.setAttribute('d', d);
        }
      }
    },
  };
}
