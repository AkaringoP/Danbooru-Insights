/**
 * What the scatter plot draws on its canvas and in the overlay over it.
 */
import type {ScatterDataPoint} from '../../types';
import type {ChartContext} from './shared/chart-context';
import type {LevelChangeEvent} from '../../core/analytics/types';
import {el} from '../../ui/dom';
import {getPalette} from '../../ui/theme-palette';
import {localDateString} from '../../utils';
import {RATING_COLORS, type RatingKey} from './shared/ratings';
import {
  bandPeriodFor,
  buildQuantileBuckets,
  consecutiveRuns,
  type QuantileBucket,
} from './scatter-bands';
import type {ScatterScale, ScatterState} from './scatter-state';

const PAD_R = 20;

export function drawScatterGrid(
  ctx: CanvasRenderingContext2D,
  scale: ScatterScale,
  w: number,
  canvas: HTMLCanvasElement,
): {y10Pos: number | null} {
  const pal = getPalette(canvas);
  ctx.beginPath();
  ctx.strokeStyle = pal.chartGrid;
  ctx.lineWidth = 1;

  let y10Pos: number | null = null;
  const y10Overlaps =
    scale.mode === 'tags' && scale.maxVal >= 10 && 10 % scale.stepY === 0;

  for (let val = 0; val <= scale.maxVal; val += scale.stepY) {
    const y = scale.padT + scale.drawH - (val / scale.maxVal) * scale.drawH;
    ctx.moveTo(scale.padL, y);
    ctx.lineTo(w - PAD_R, y);

    // Skip the "10" label here in tag count mode (drawn in red bold below).
    if (!(y10Overlaps && val === 10)) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = '11px Arial';
      ctx.textAlign = 'right';
      ctx.fillText(String(val), scale.padL - 5, y + 3);
    }

    if (val === 10) y10Pos = y;
  }
  ctx.stroke();

  return {y10Pos};
}

/**
 * Draws the Y=10 emphasis line + bold red "10" label for Tag Count mode.
 * Returns the Y position so the caller can position the clickable hit area.
 */
export function drawY10Emphasis(
  ctx: CanvasRenderingContext2D,
  scale: ScatterScale,
  w: number,
  y10Pos: number | null,
): number | null {
  if (scale.mode !== 'tags' || scale.maxVal < 10) return y10Pos;

  let actualY10 = y10Pos;
  if (actualY10 === null) {
    actualY10 = scale.padT + scale.drawH - (10 / scale.maxVal) * scale.drawH;
  }

  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = 'rgba(150, 150, 150, 0.5)';
  ctx.moveTo(scale.padL, actualY10);
  ctx.lineTo(w - PAD_R, actualY10);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#d73a49';
  ctx.font = 'bold 11px Arial';
  ctx.textAlign = 'right';
  ctx.fillText('10', scale.padL - 5, actualY10 + 3);

  return actualY10;
}

/**
 * Draws a dashed horizontal line at the active threshold value. Color is
 * deliberately distinct from the Y=10 affordance (gray dashes + red label)
 * so the two are visually unambiguous when both could plausibly apply.
 */
export function drawYThresholdLine(
  ctx: CanvasRenderingContext2D,
  scale: ScatterScale,
  w: number,
  value: number,
): void {
  if (scale.maxVal <= 0) return;
  const y = scale.padT + scale.drawH - (value / scale.maxVal) * scale.drawH;

  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(91, 173, 232, 0.85)';
  ctx.lineWidth = 1;
  ctx.moveTo(scale.padL, y);
  ctx.lineTo(w - PAD_R, y);
  ctx.stroke();
  ctx.restore();
}

export function drawScatterAxis(
  ctx: CanvasRenderingContext2D,
  state: ScatterState,
  scale: ScatterScale,
  w: number,
  canvas: HTMLCanvasElement,
): void {
  const pal = getPalette(canvas);
  // Bottom axis line
  ctx.beginPath();
  ctx.strokeStyle = pal.border;
  ctx.moveTo(scale.padL, scale.padT + scale.drawH);
  ctx.lineTo(w - PAD_R, scale.padT + scale.drawH);
  ctx.stroke();

  ctx.fillStyle = pal.chartAxisSecondary;
  ctx.textAlign = 'center';

  if (state.selectedYear) {
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    months.forEach((m, i) => {
      const stepW = scale.drawW / 12;
      const x = scale.padL + stepW * i + stepW / 2;
      ctx.fillText(m, x, scale.padT + scale.drawH + 15);

      if (i > 0) {
        const tickX = scale.padL + stepW * i;
        ctx.beginPath();
        ctx.moveTo(tickX, scale.padT + scale.drawH);
        ctx.lineTo(tickX, scale.padT + scale.drawH + 5);
        ctx.stroke();
      }
    });
  } else {
    const startYear = new Date(scale.minDate).getFullYear();
    const endYear = new Date(scale.maxDate).getFullYear();
    // 4-digit year labels collide on long activity spans (e.g. 2009-2026)
    // when the canvas is narrow. Below ~32px/year, fall back to 2-digit
    // (e.g. "09", "14", "25").
    const yearCount = endYear - startYear + 1;
    const useShortYear = yearCount > 0 && scale.drawW / yearCount < 32;

    for (let y = startYear; y <= endYear; y++) {
      const d = new Date(y, 0, 1).getTime();
      const x =
        scale.padL + ((d - scale.minDate) / scale.timeRange) * scale.drawW;

      if (x >= scale.padL - 5 && x <= w - PAD_R + 5) {
        const nextD = new Date(y + 1, 0, 1).getTime();
        const xNext =
          scale.padL +
          ((nextD - scale.minDate) / scale.timeRange) * scale.drawW;
        const xCenter = (x + xNext) / 2;

        if (xCenter > scale.padL - 10 && xCenter < w - PAD_R + 10) {
          const label = useShortYear
            ? String(y % 100).padStart(2, '0')
            : String(y);
          // The last year may be a sliver at the right edge: its label
          // is drawn whole, inside the canvas.
          const half = ctx.measureText(label).width / 2;
          const labelX = Math.min(xCenter, w - half - 2);
          ctx.fillText(label, labelX, scale.padT + scale.drawH + 15);
        }

        ctx.beginPath();
        ctx.moveTo(x, scale.padT + scale.drawH);
        ctx.lineTo(x, scale.padT + scale.drawH + 5);
        ctx.stroke();
      }
    }
  }
}

export function drawScatterPoints(
  ctx: CanvasRenderingContext2D,
  points: ScatterDataPoint[],
  state: ScatterState,
  scale: ScatterScale,
): void {
  // Y-grid threshold takes precedence over Y=10 highlight when both could
  // apply (e.g. user hovers a grid label while Tag Count mode is active).
  const thresholdActive = state.activeYThreshold !== null;
  const y10Active =
    !thresholdActive && state.y10Highlight && state.mode === 'tags';
  const threshold = state.activeYThreshold ?? 0;
  // Two-pass render when y10Active: dim background first, then bold red on top.
  const highlightedPoints: Array<[number, number]> = [];

  points.forEach(pt => {
    const xVal = pt.d;
    const yVal = state.mode === 'tags' ? pt.t || 0 : pt.s;

    if (xVal < scale.minDate || xVal > scale.maxDate) return;

    const x =
      scale.padL + ((xVal - scale.minDate) / scale.timeRange) * scale.drawW;
    const y = scale.padT + scale.drawH - (yVal / scale.maxVal) * scale.drawH;

    if (y10Active && (pt.t || 0) < 10) {
      highlightedPoints.push([x, y]);
      return;
    }

    const color = RATING_COLORS[pt.r as RatingKey] ?? '#ccc';

    if (y10Active) {
      ctx.globalAlpha = 0.2;
    } else if (thresholdActive) {
      ctx.globalAlpha = yVal >= threshold ? 1 : 0.2;
    }
    ctx.fillStyle = color;
    ctx.fillRect(x - 1, y - 1, 2, 2);
  });

  ctx.globalAlpha = 1;

  if (y10Active) {
    // Bold red: visible on both light and dark backgrounds. Shares color
    // with rating:e points, but acceptable because other ratings dim out
    // while the gentags<10 highlight is active.
    ctx.fillStyle = '#e0115f';
    highlightedPoints.forEach(([x, y]) => {
      ctx.fillRect(x - 2, y - 2, 4, 4);
    });
  }
}

/**
 * Draws the quantile band over the points: per period, Q1 to Q3 shaded and
 * the median as a line, joined across consecutive periods at their middles
 * (a lone period is a flat segment across it). A period with fewer than
 * `BAND_MIN_POINTS` points breaks the band.
 */
export function drawQuantileBand(
  ctx: CanvasRenderingContext2D,
  points: ScatterDataPoint[],
  state: ScatterState,
  scale: ScatterScale,
  canvas: HTMLCanvasElement,
): void {
  const buckets = buildQuantileBuckets(
    points,
    p => (state.mode === 'tags' ? p.t || 0 : p.s),
    bandPeriodFor(scale.minDate, scale.maxDate),
  );
  if (buckets.length === 0) return;
  const xOf = (t: number) =>
    scale.padL +
    ((Math.min(scale.maxDate, Math.max(scale.minDate, t)) - scale.minDate) /
      scale.timeRange) *
      scale.drawW;
  const yOf = (v: number) =>
    scale.padT + scale.drawH - (v / scale.maxVal) * scale.drawH;
  const color = getPalette(canvas).link;

  ctx.save();
  for (const run of consecutiveRuns(buckets)) {
    // x positions with their bucket: a lone bucket spans its period.
    const xs: Array<[number, QuantileBucket]> =
      run.length === 1
        ? [
            [xOf(run[0].start), run[0]],
            [xOf(run[0].end), run[0]],
          ]
        : run.map(b => [xOf((b.start + b.end) / 2), b]);

    ctx.globalAlpha = 0.2;
    ctx.fillStyle = color;
    ctx.beginPath();
    xs.forEach(([x, b], i) =>
      i === 0 ? ctx.moveTo(x, yOf(b.q3)) : ctx.lineTo(x, yOf(b.q3)),
    );
    for (let i = xs.length - 1; i >= 0; i--) {
      ctx.lineTo(xs[i][0], yOf(xs[i][1].q1));
    }
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    xs.forEach(([x, b], i) =>
      i === 0 ? ctx.moveTo(x, yOf(b.median)) : ctx.lineTo(x, yOf(b.median)),
    );
    ctx.stroke();
  }
  ctx.restore();
}

/** A dashed line at a day of the account's, and its name in the key. */
interface DayLine {
  date: Date | string;
  color: string;
  /** What the kind of line is, for the key under the plot. */
  name: string;
  title: string;
  thickness: string;
}

function dayLines(
  scale: ScatterScale,
  context: ChartContext,
  levelChanges: LevelChangeEvent[],
): DayLine[] {
  const lines: DayLine[] = [];
  const joinDate = context.targetUser?.joinDate;
  if (joinDate) {
    const date = new Date(joinDate);
    lines.push({
      date,
      color: '#00E676',
      name: 'Joined',
      title: `${localDateString(date)}: Joined Danbooru`,
      thickness: '2px',
    });
  }
  for (const {date, fromLevel, toLevel} of levelChanges ?? []) {
    lines.push({
      date,
      color: '#ff5722',
      name: 'Level change',
      title: `${localDateString(date)}: ${fromLevel} → ${toLevel}`,
      thickness: '2px',
    });
  }
  if (scale.mode === 'score') {
    lines.push({
      date: '2021-11-24',
      color: '#bbb',
      name: 'Votes open to everyone',
      title: 'All users could vote since this day.',
      thickness: '1px',
    });
  }
  return lines;
}

/** Draws the lines of the days in view, and names them in `linesKey`. */
export function drawScatterOverlays(
  overlayDiv: HTMLElement,
  linesKey: HTMLElement,
  scale: ScatterScale,
  context: ChartContext,
  levelChanges: LevelChangeEvent[],
): void {
  const named = new Map<string, string>();
  for (const line of dayLines(scale, context, levelChanges)) {
    const d = new Date(line.date).getTime();
    if (d < scale.minDate || d > scale.maxDate) continue;
    const x =
      scale.padL + ((d - scale.minDate) / scale.timeRange) * scale.drawW;

    const drawn = el('div', 'di-scatter-overlay-line');
    drawn.style.left = x + 'px';
    drawn.style.top = scale.padT + 'px';
    drawn.style.height = scale.drawH + 'px';
    drawn.style.borderLeft = `${line.thickness} dashed ${line.color}`;
    drawn.title = line.title;
    overlayDiv.appendChild(drawn);
    named.set(line.name, line.color);
  }
  linesKey.replaceChildren(
    ...[...named].map(([name, color]) => {
      const mark = el('i', 'di-scatter-line-mark');
      mark.style.borderColor = color;
      const key = el('span', 'di-scatter-line-key');
      key.append(mark, name);
      return key;
    }),
  );
}
