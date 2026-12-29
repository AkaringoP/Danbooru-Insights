/**
 * The scatter plot's arithmetic, without a DOM: the axes and their steps, the points
 * shown, the score thresholds and the searches they open.
 */
import type {ScatterDataPoint} from '../../types';
import {counted, formatCount} from '../../utils';
import {type RatingSelection, ratingTerm} from './shared/ratings';
import type {
  ScatterMode,
  ScatterRating,
  ScatterScale,
  ScatterState,
} from './scatter-state';

/**
 * Computes the rendering scale (axis ranges, padding, step) for one render
 * pass. Pure function: takes the current state + data + canvas dimensions
 * and returns a fresh scale object.
 */
// Over the limit since before the rule: complexity 20. Axis-domain /
// padding / step calculations across log/linear modes and per-year
// filters. Pure, well-tested.
// eslint-disable-next-line complexity
export function computeScatterScale(
  state: ScatterState,
  scatterData: ScatterDataPoint[],
  w: number,
  h: number,
): ScatterScale {
  const padL = 40;
  const padR = 20;
  const padT = 60;
  const padB = 50;
  const drawW = w - padL - padR;
  const drawH = h - padT - padB;

  let minX = Infinity;
  let maxX = -Infinity;
  let maxVal = 0;

  if (state.selectedYear) {
    minX = new Date(state.selectedYear, 0, 1).getTime();
    maxX = new Date(state.selectedYear, 11, 31, 23, 59, 59).getTime();
  } else {
    for (const d of scatterData) {
      if (d.d < minX) minX = d.d;
      if (d.d > maxX) maxX = d.d;
    }
    if (minX === Infinity) {
      minX = Date.now();
      maxX = minX + 86400000;
    } else {
      const startY = new Date(minX).getFullYear();
      minX = new Date(startY, 0, 1).getTime();
    }
  }

  const xRange = maxX - minX || 1;

  for (const d of scatterData) {
    if (d.d >= minX && d.d <= maxX) {
      const val = state.mode === 'tags' ? d.t || 0 : d.s;
      if (val > maxVal) maxVal = val;
    }
  }
  if (maxVal === 0) maxVal = 100;

  // Y-axis step.
  // Tag mode keeps tiered steps tuned to integer gentag counts (the "10"
  // threshold is a domain landmark, see drawY10Emphasis).
  // Score mode targets ~6 sections via a nice-step rounding so small and
  // large score ranges both render at a consistent grid density.
  let stepY: number;
  if (state.mode === 'tags') {
    if (maxVal < 50) stepY = 10;
    else if (maxVal < 200) stepY = 25;
    else stepY = 50;
  } else {
    stepY = niceStepForCount(maxVal, 6);
  }

  maxVal = Math.ceil(maxVal / stepY) * stepY;
  if (maxVal < stepY) maxVal = stepY;

  return {
    minDate: minX,
    maxDate: maxX,
    maxVal,
    timeRange: xRange,
    padL,
    padT,
    drawW,
    drawH,
    mode: state.mode,
    stepY,
  };
}

/**
 * Filters scatter data to the points currently visible given the active
 * rating filters, the date range from the scale, and the downvote filter
 * (Score mode only). Pure function.
 */
export function filterVisiblePoints(
  state: ScatterState,
  scatterData: ScatterDataPoint[],
  scale: ScatterScale,
): ScatterDataPoint[] {
  const dvFilter = state.mode === 'score' ? state.activeDownvoteFilter : null;
  return scatterData.filter(d => {
    if (!state.activeRatingFilters[d.r as ScatterRating]) return false;
    if (d.d < scale.minDate || d.d > scale.maxDate) return false;
    if (dvFilter !== null) {
      // down_score is stored as a non-positive integer; "downvotes:>X" means
      // there are more than X downvotes, i.e. -down_score > X.
      if (d.dn === undefined) return false;
      if (-d.dn <= dvFilter) return false;
    }
    return true;
  });
}

/**
 * The count beside the ratings: "950 of 8,000 uploads" while a filter or a
 * marked threshold leaves some out of those in the years shown.
 */
export function shownCount(
  shown: number,
  scatterData: ScatterDataPoint[],
  scale: ScatterScale,
): string {
  const all = scatterData.filter(
    ({d}) => d >= scale.minDate && d <= scale.maxDate,
  ).length;
  return shown === all
    ? counted(all, 'upload')
    : `${formatCount(shown)} of ${counted(all, 'upload')}`;
}

/**
 * The uploads under ten tags among the points of the scale's dates: by
 * their general tags, and by their tags in all. The second is null when a
 * point of those dates carries no such count (a row stored before it was
 * kept): the rest would be a part given as the whole.
 */
export function countUnderTenTags(
  scatterData: ScatterDataPoint[],
  scale: Pick<ScatterScale, 'minDate' | 'maxDate'>,
): {general: number; total: number | null} {
  let general = 0;
  let total: number | null = 0;
  for (const d of scatterData) {
    if (d.d < scale.minDate || d.d > scale.maxDate) continue;
    if (d.t < 10) general++;
    if (d.tc === undefined) total = null;
    else if (total !== null && d.tc < 10) total++;
  }
  return {general, total};
}

/**
 * Picks a "nice" Y-axis step size so the grid lands on round numbers
 * (multiples of 1, 2, 2.5, 5, 10 × 10^N) while keeping the section count
 * close to `targetSections`. Used by Score-mode scale computation so
 * small-range and large-range users both see ~6 grid sections instead of
 * 3 vs 10 from a hard-tiered switch.
 *
 * The 2.5 multiplier is excluded when the magnitude base is `< 10`:
 * `2.5 × 1 = 2.5` is not a valid step for an integer-valued axis.
 *
 * @internal exported for tests
 */
export function niceStepForCount(
  maxVal: number,
  targetSections: number = 6,
): number {
  if (maxVal <= 0 || targetSections <= 0) return 1;
  const raw = maxVal / targetSections;
  const exp = Math.floor(Math.log10(raw));
  const base = Math.pow(10, exp);
  const ratio = raw / base;
  const niceMults = base < 10 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  let best = niceMults[0];
  let bestDiff = Math.abs(ratio - best);
  for (const m of niceMults) {
    const diff = Math.abs(ratio - m);
    if (diff < bestDiff) {
      best = m;
      bestDiff = diff;
    }
  }
  // A score is a whole number, so the lines are never closer than 1 apart.
  return Math.max(1, best * base);
}

/**
 * Returns the Y-grid values that are eligible for the threshold interaction.
 * Excludes 0 (matches everything), the topmost grid value (no points above
 * by construction), and Y=10 in tag mode (reserved for the existing `<10`
 * affordance).
 *
 * @internal exported for tests
 */
export function getEligibleYThresholds(scale: ScatterScale): number[] {
  const out: number[] = [];
  if (scale.stepY <= 0 || scale.maxVal <= 0) return out;
  for (let val = scale.stepY; val < scale.maxVal; val += scale.stepY) {
    if (scale.mode === 'tags' && val === 10) continue;
    out.push(val);
  }
  return out;
}

/** What the plot leaves out, as the search of a threshold must too. */
export interface ThresholdFilters {
  ratings?: RatingSelection;
  /** More than this many downvotes (Score mode only). */
  downvotes?: number | null;
  /** The year zoomed into. */
  year?: number | null;
}

/**
 * Builds the Danbooru posts search URL for the `>= value` filter using the
 * appropriate field for the active mode (`score` or `gentags`), with the
 * plot's own filters, so that the page holds the points shown. The filters
 * are free metatags: they do not count toward the viewer's tag limit.
 *
 * @internal exported for tests
 */
export function buildPostsUrlForThreshold(
  userName: string,
  mode: ScatterMode,
  value: number,
  filters: ThresholdFilters = {},
): string {
  const {ratings, downvotes, year} = filters;
  const terms = [
    `user:${userName}`,
    `${mode === 'score' ? 'score' : 'gentags'}:>=${value}`,
    ratings ? ratingTerm(ratings) : '',
    mode === 'score' && downvotes !== null && downvotes !== undefined
      ? `downvotes:>${downvotes}`
      : '',
    year ? `date:${year}-01-01...${year + 1}-01-01` : '',
  ];
  return `/posts?tags=${encodeURIComponent(terms.filter(Boolean).join(' '))}`;
}

/** The plot's filters as {@link buildPostsUrlForThreshold} takes them. */
export function shownFilters(state: ScatterState): ThresholdFilters {
  return {
    ratings: state.activeRatingFilters,
    downvotes: state.activeDownvoteFilter,
    year: state.selectedYear,
  };
}
