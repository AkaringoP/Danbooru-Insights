/**
 * What the scatter plot holds: its options, its mutable state and the scale of the
 * last render pass.
 */
import type {ScatterDataPoint, DanbooruPost} from '../../types';
import {type RatingKey} from './shared/ratings';

/** Optional extras for the scatter plot widget (Tag Count Y=10 / downvote filter). */
export interface ScatterPlotOptions {
  /** User-level aggregate counts (gentags<10, tagcount<10) shown in Y=10 tooltip. */
  userStats?: {gentags_lt_10: number; tagcount_lt_10: number} | null;
  /** True if some posts are missing the down_score field. */
  needsBackfill?: boolean;
  /** Async backfill runner; called once if needsBackfill is true. */
  runBackfill?: (
    onProgress: (current: number, total: number) => void,
  ) => Promise<void>;
  /** Refresh callback to re-fetch scatter data (called after backfill completes). */
  refreshScatterData?: () => Promise<ScatterDataPoint[]>;
  /** Fetcher used by the hover preview card on popover list items. */
  fetchPostDetails?: (postId: number) => Promise<DanbooruPost | null>;
  /** Releases the plot when aborted (the dashboard's lifetime). */
  signal?: AbortSignal;
}

export type ScatterMode = 'score' | 'tags';

export type ScatterRating = RatingKey;

/**
 * Derived rendering scale for one render pass. Filled by `renderScatterCanvas`
 * and read by interaction handlers (drag select, year zoom) to translate
 * pixel coordinates back into data coordinates without re-running the layout.
 *
 * `stepY` is included so `drawScatterGrid` knows whether to skip the "10"
 * label (handled separately in red bold by `drawY10Emphasis` for tag mode).
 */
export interface ScatterScale {
  minDate: number;
  maxDate: number;
  maxVal: number;
  timeRange: number;
  padL: number;
  padT: number;
  drawW: number;
  drawH: number;
  mode: ScatterMode;
  stepY: number;
}

/**
 * Mutable scatter widget state. All closure-captured variables from the
 * original monolithic `renderScatterPlot` live here so helpers can be
 * extracted as top-level functions that take an explicit state argument.
 *
 * Mutation pattern: helpers receive the same `ScatterState` reference and
 * mutate it in place. This preserves the original closure-capture semantics
 * exactly — the only thing that changes is *where* the variables live, not
 * *how* they are read/written. A functional/immutable approach was
 * considered and rejected (would force defensive copying everywhere and
 * make accidental behavior drift more likely).
 */
export interface ScatterState {
  // Mode + filters
  mode: ScatterMode;
  selectedYear: number | null;
  activeDownvoteFilter: number | null;
  activeRatingFilters: Record<ScatterRating, boolean>;
  /** True while the Y=10 hit area is hovered (Tag Count mode). */
  y10Highlight: boolean;
  /**
   * Currently selected Y-grid threshold value (Score or Tag Count mode).
   * When non-null, points with `yVal >= activeYThreshold` are highlighted
   * and a dashed line is drawn at that y. Mutually exclusive with
   * `y10Highlight` — when both could apply, threshold wins.
   */
  activeYThreshold: number | null;
  /** Whether the median / quartile band is drawn over the points. */
  showBand: boolean;

  // The downvote filter's wait for the backfill: on while it runs and some
  // point has no downvote count yet, failed when it stopped with some
  // still missing.
  backfillInProgress: boolean;
  backfillFailed: boolean;

  // Drag interaction
  dragStart: {x: number; y: number} | null;
  lastDragEndTime: number;
  ignoreNextClick: boolean;

  // Derived (filled by renderScatterCanvas on each pass; mutated in place
  // so handlers' captured `state.scale` reference stays valid).
  scale: ScatterScale;
}

/**
 * Whether some point has no downvote count yet (rows from before fields
 * version 2): only then does the downvote filter wait for the backfill.
 * A later update of the stored posts (sources, artist tags) changes
 * nothing the filter reads.
 */
export function downvotesMissing(
  scatterData: readonly ScatterDataPoint[],
): boolean {
  return scatterData.some(p => p.dn === undefined);
}

export function createInitialScatterState(
  options: ScatterPlotOptions,
  scatterData: readonly ScatterDataPoint[],
): ScatterState {
  return {
    mode: 'score',
    selectedYear: null,
    activeDownvoteFilter: null,
    activeRatingFilters: {g: true, s: true, q: true, e: true},
    y10Highlight: false,
    activeYThreshold: null,
    showBand: true,

    backfillInProgress:
      options.needsBackfill === true && downvotesMissing(scatterData),
    backfillFailed: false,

    dragStart: null,
    lastDragEndTime: 0,
    ignoreNextClick: false,

    scale: {
      minDate: 0,
      maxDate: 0,
      maxVal: 0,
      timeRange: 0,
      padL: 0,
      padT: 0,
      drawW: 0,
      drawH: 0,
      mode: 'score',
      stepY: 0,
    },
  };
}
