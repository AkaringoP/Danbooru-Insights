/**
 * The scatter plot's quantile band: for each period of the visible range,
 * the median of the plotted value (score or general tag count) and its
 * quartiles, drawn as a line inside a shaded band. Pure: it reads the
 * points the plot already holds and sends nothing.
 */
import {periodLookup} from '../../core/calendar-period';

/** One period's quartiles. */
export interface QuantileBucket {
  /** The period's first instant (ms). */
  start: number;
  /** The next period's first instant (ms). */
  end: number;
  /** How many points fell in it. */
  n: number;
  q1: number;
  median: number;
  q3: number;
}

/** The periods a band is counted in. */
export type BandPeriod = 'month' | 'quarter';

/** Fewer points than this in a period leave a gap in the band. */
export const BAND_MIN_POINTS = 10;

/** Past this many months in view, the band counts quarters. */
const MAX_MONTH_BUCKETS = 60;

/**
 * The period for a range: months while at most {@link MAX_MONTH_BUCKETS}
 * fit, quarters beyond (a ten-year account's months would be a few pixels
 * each and mostly noise).
 */
export function bandPeriodFor(minDate: number, maxDate: number): BandPeriod {
  const a = new Date(minDate);
  const b = new Date(maxDate);
  const months =
    (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
  return months > MAX_MONTH_BUCKETS ? 'quarter' : 'month';
}

/** The first instant of the period holding `t`, in the browser's calendar
 *  (the plot's axis is drawn in it too). */
function periodStart(t: number, period: BandPeriod): number {
  const d = new Date(t);
  const month =
    period === 'quarter' ? d.getMonth() - (d.getMonth() % 3) : d.getMonth();
  return new Date(d.getFullYear(), month, 1).getTime();
}

function nextPeriod(start: number, period: BandPeriod): number {
  const d = new Date(start);
  return new Date(
    d.getFullYear(),
    d.getMonth() + (period === 'quarter' ? 3 : 1),
    1,
  ).getTime();
}

/**
 * The `p` quantile (0–1) of sorted values, interpolated between the two
 * nearest ranks (R's type 7, the spreadsheet QUARTILE).
 */
export function quantileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * The quartiles of each period with at least {@link BAND_MIN_POINTS}
 * points, oldest first. Periods with fewer are left out, so the band has a
 * gap there.
 */
export function buildQuantileBuckets<T extends {d: number}>(
  points: T[],
  valueOf: (p: T) => number,
  period: BandPeriod,
): QuantileBucket[] {
  const groups = new Map<number, number[]>();
  const startOf = periodLookup(t => {
    const start = periodStart(t, period);
    return {from: start, to: nextPeriod(start, period), value: start};
  });
  for (const p of points) {
    const key = startOf(p.d);
    let values = groups.get(key);
    if (!values) {
      values = [];
      groups.set(key, values);
    }
    values.push(valueOf(p));
  }
  const out: QuantileBucket[] = [];
  for (const [start, values] of groups) {
    if (values.length < BAND_MIN_POINTS) continue;
    values.sort((a, b) => a - b);
    out.push({
      start,
      end: nextPeriod(start, period),
      n: values.length,
      q1: quantileSorted(values, 0.25),
      median: quantileSorted(values, 0.5),
      q3: quantileSorted(values, 0.75),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Splits buckets into runs of consecutive periods: the band is drawn as one
 * shape per run, so a period without enough points breaks it.
 */
export function consecutiveRuns(buckets: QuantileBucket[]): QuantileBucket[][] {
  const runs: QuantileBucket[][] = [];
  let run: QuantileBucket[] = [];
  for (const b of buckets) {
    if (run.length > 0 && run[run.length - 1].end !== b.start) {
      runs.push(run);
      run = [];
    }
    run.push(b);
  }
  if (run.length > 0) runs.push(run);
  return runs;
}
