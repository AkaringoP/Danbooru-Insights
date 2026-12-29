/**
 * The scatter plot (Post Performance): one render pass, and the plot put together.
 * Its parts are the scatter-* modules beside it.
 */
import type {ScatterDataPoint} from '../../types';
import type {ChartContext} from './shared/chart-context';
import type {LevelChangeEvent} from '../../core/analytics/types';
import {hidePostHoverCard} from '../../ui/post-hover-card';
import {createTwoStepTap, isTouchDevice} from '../../ui/two-step-tap';
import type {TwoStepTapController} from '../../ui/two-step-tap';
import {getPalette} from '../../ui/theme-palette';
import {
  type ScatterPlotOptions,
  type ScatterScale,
  type ScatterState,
  createInitialScatterState,
} from './scatter-state';
import {type ScatterDom, buildScatterDom} from './scatter-dom';
import {
  computeScatterScale,
  filterVisiblePoints,
  getEligibleYThresholds,
  buildPostsUrlForThreshold,
  shownCount,
  shownFilters,
} from './scatter-scale';
import {
  drawScatterGrid,
  drawY10Emphasis,
  drawYThresholdLine,
  drawScatterAxis,
  drawScatterPoints,
  drawQuantileBand,
  drawScatterOverlays,
} from './scatter-draw';
import {
  updateDownvoteVisibility,
  wireModeToggle,
  wireBandToggle,
  wireDownvoteFilter,
  wireRatingFilter,
  wireYearReset,
  wireY10Tooltip,
  wireBackfillUi,
} from './scatter-wire';
import {
  wireYearZoom,
  wireDragSelection,
  createScatterPopover,
} from './scatter-select';

/**
 * Rebuilds the per-tick clickable hit areas in the Y-axis label gutter.
 *
 * Called from `renderScatterCanvas` because eligible thresholds depend on the
 * current `stepY` / `maxVal`, which change with mode toggles and year zoom.
 * Each child div re-enables `pointer-events:auto` (the parent container is
 * `pointer-events:none` so it doesn't block underlying canvas events).
 */
function regenerateYGridHits(
  state: ScatterState,
  dom: ScatterDom,
  scale: ScatterScale,
  userName: string,
  twoStepTap: TwoStepTapController<number>,
  rerender: () => void,
): void {
  const eligible = getEligibleYThresholds(scale);
  const pixelYOf = (val: number) =>
    scale.padT + scale.drawH - (val / scale.maxVal) * scale.drawH;
  // Rebuilt only when the axis changes: a highlight redraws the canvas,
  // and a rebuilt hit would drop the keyboard focus that asked for it.
  const key = [scale.mode, scale.padL, ...eligible.map(pixelYOf)].join(',');
  if (dom.gridHitsContainer.dataset.key === key) return;
  dom.gridHitsContainer.dataset.key = key;
  dom.gridHitsContainer.innerHTML = '';
  if (eligible.length === 0) return;

  const isTouch = isTouchDevice();
  const fieldLabel = scale.mode === 'score' ? 'score' : 'tag count';

  for (const val of eligible) {
    const pixelY = pixelYOf(val);

    const hit = document.createElement('div');
    hit.className = 'di-scatter-grid-hit';
    hit.style.cssText = `width:${scale.padL}px;top:${pixelY - 9}px;`;
    // A click opens the search (on touch, the second tap).
    hit.setAttribute('role', 'link');
    hit.setAttribute('aria-label', `Uploads with ${fieldLabel} >= ${val}`);
    hit.dataset.threshold = String(val);
    // Tab reaches it, Enter opens the search as a click does.
    hit.tabIndex = 0;
    hit.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) hit.click();
    });

    if (!isTouch) {
      const showLine = () => {
        if (state.activeYThreshold === val) return;
        state.activeYThreshold = val;
        rerender();
      };
      const hideLine = () => {
        if (state.activeYThreshold !== val) return;
        state.activeYThreshold = null;
        rerender();
      };
      // The keyboard focus draws the threshold line as the hover does.
      hit.addEventListener('mouseenter', showLine);
      hit.addEventListener('mouseleave', hideLine);
      hit.addEventListener('focus', showLine);
      hit.addEventListener('blur', hideLine);
      hit.addEventListener('click', e => {
        e.stopPropagation();
        const url = buildPostsUrlForThreshold(
          userName,
          state.mode,
          val,
          shownFilters(state),
        );
        window.open(url, '_blank');
      });
    } else {
      hit.addEventListener('click', e => {
        e.stopPropagation();
        twoStepTap.tap(val);
      });
    }

    dom.gridHitsContainer.appendChild(hit);
  }
}

/** What the plot answers to. A finger scrolls the page, so it has no drag. */
function plotHint(zoomed: boolean): string {
  if (isTouchDevice()) return zoomed ? '' : 'Tap a year to zoom in.';
  return `Drag to list uploads.${zoomed ? '' : ' Click a year to zoom in.'}`;
}

function renderScatterCanvas(
  state: ScatterState,
  dom: ScatterDom,
  scatterData: ScatterDataPoint[],
  context: ChartContext,
  levelChanges: LevelChangeEvent[],
  options: ScatterPlotOptions,
  userName: string,
  twoStepTap: TwoStepTapController<number>,
  rerender: () => void,
): void {
  const {ctx, canvas, canvasContainer, scatterDiv, overlayDiv} = dom;
  if (!scatterDiv.isConnected || !ctx) return;

  // Any re-render invalidates the previous drag selection coordinates:
  // hide the box and close any open popover so stale UI isn't left behind.
  if (!state.dragStart) {
    dom.selectionDiv.style.display = 'none';
    dom.popover.style.display = 'none';
    hidePostHoverCard();
  }

  const rect = canvasContainer.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;

  if (
    canvas.width !== rect.width * dpr ||
    canvas.height !== rect.height * dpr
  ) {
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
  }
  const w = rect.width;
  const h = rect.height;

  ctx.fillStyle = getPalette(canvas).chartBg;
  ctx.fillRect(0, 0, w, h);

  overlayDiv.innerHTML = '';

  // Compute scale + mutate state.scale in place (handlers hold the reference)
  const newScale = computeScatterScale(state, scatterData, w, h);
  Object.assign(state.scale, newScale);

  // Reset/year label visibility (mirrors pre-decomposition behavior)
  if (state.selectedYear) {
    dom.resetBtn.style.display = 'block';
    dom.yearLabel.textContent = String(state.selectedYear);
    dom.yearLabel.style.display = 'block';
  } else {
    dom.resetBtn.style.display = 'none';
    dom.yearLabel.style.display = 'none';
  }

  dom.hint.textContent = plotHint(state.selectedYear !== null);

  const visiblePoints = filterVisiblePoints(state, scatterData, state.scale);

  // While a Y-grid threshold is marked, only what reaches it is counted.
  const t = state.activeYThreshold;
  const matched =
    t === null
      ? visiblePoints
      : visiblePoints.filter(
          d => (state.mode === 'tags' ? d.t || 0 : d.s) >= t,
        );
  dom.countLabel.textContent = shownCount(
    matched.length,
    scatterData,
    state.scale,
  );

  // Draw grid + Y=10 emphasis (tag mode only)
  const {y10Pos} = drawScatterGrid(ctx, state.scale, w, canvas);
  const finalY10 = drawY10Emphasis(ctx, state.scale, w, y10Pos);

  // Position the clickable Y=10 overlay
  if (state.scale.mode !== 'tags' || finalY10 === null || !options.userStats) {
    dom.y10Hit.style.display = 'none';
  } else {
    dom.y10Hit.style.display = 'block';
    dom.y10Hit.style.top = `${finalY10 - 9}px`;
  }

  // Threshold line (only while a grid label is hovered/tapped)
  if (state.activeYThreshold !== null) {
    drawYThresholdLine(ctx, state.scale, w, state.activeYThreshold);
  }

  // Regenerate per-tick Y-grid hit areas (positions depend on stepY/maxVal)
  regenerateYGridHits(state, dom, state.scale, userName, twoStepTap, rerender);

  // Draw axis (months when zoomed into a year, years otherwise)
  drawScatterAxis(ctx, state, state.scale, w, canvas);

  // Draw points (with optional Y=10 or Y-threshold highlight pass)
  drawScatterPoints(ctx, visiblePoints, state, state.scale);

  // The median / quartile band of what is shown, over the points.
  if (state.showBand) {
    drawQuantileBand(ctx, visiblePoints, state, state.scale, canvas);
  }

  // Draw overlay lines (join date, level changes, score era marker)
  drawScatterOverlays(
    overlayDiv,
    dom.linesKey,
    state.scale,
    context,
    levelChanges,
  );
}

/**
 * Renders the scatter plot widget (canvas-based, with popover).
 *
 * Made of:
 * - {@link buildScatterDom}: pure DOM construction (no event handlers)
 * - {@link createInitialScatterState}: state object init
 * - {@link renderScatterCanvas}: canvas rendering, orchestrates 7 sub-helpers
 *   ({@link computeScatterScale}, {@link filterVisiblePoints},
 *   {@link drawScatterGrid}, {@link drawY10Emphasis}, {@link drawScatterAxis},
 *   {@link drawScatterPoints}, {@link drawScatterOverlays})
 * - {@link createScatterPopover}: popover renderer factory
 * - 8 `wire*` controllers: event handler wire-up per concern
 *
 * @param container The dashboard div to append the widget into.
 * @param scatterData Pre-fetched scatter plot data points.
 * @param context The chart context providing user information.
 * @param levelChanges Pre-fetched level change events.
 * @param options Optional extras (user stats, backfill).
 */
export function renderScatterPlot(
  container: HTMLElement,
  scatterData: ScatterDataPoint[],
  context: ChartContext,
  levelChanges: LevelChangeEvent[],
  options: ScatterPlotOptions = {},
): void {
  const dom = buildScatterDom(options.signal);
  const state = createInitialScatterState(options, scatterData);
  const userName = context.targetUser?.normalizedName ?? '';

  // Two-step tap controller for Y-grid threshold on touch devices.
  // First tap on a value → highlight; second tap on the same value → navigate.
  // Outside tap auto-resets via the controller's document handler.
  const twoStepTap = createTwoStepTap<number>({
    insideElements: () => Array.from(dom.gridHitsContainer.children),
    onFirstTap: val => {
      state.activeYThreshold = val;
      rerender();
    },
    onSecondTap: val => {
      // Read state.mode live so a (hypothetical) mode switch between taps is
      // honored. Mode toggles also trigger clearYThreshold so this is academic.
      const url = buildPostsUrlForThreshold(
        userName,
        state.mode,
        val,
        shownFilters(state),
      );
      // Clear highlight before navigating: the controller's internal
      // activeDatum is already null at this point, but the widget's own
      // activeYThreshold needs an explicit reset so the dim/line UI doesn't
      // persist when the user returns to the page.
      state.activeYThreshold = null;
      rerender();
      window.open(url, '_blank');
    },
    onReset: () => {
      state.activeYThreshold = null;
      rerender();
    },
  });
  dom.lifetime.onRelease(() => twoStepTap.destroy());

  // Centralized Y-threshold reset: invoked by handlers that change scale
  // (mode toggle, year zoom in/out, drag select) so the highlight doesn't
  // become stale or meaningless after the underlying scale changes.
  const clearYThreshold = () => {
    if (state.activeYThreshold !== null) {
      state.activeYThreshold = null;
      twoStepTap.reset();
    }
  };

  // Re-render trigger closure: captured by every wire* helper.
  const rerender = () =>
    renderScatterCanvas(
      state,
      dom,
      scatterData,
      context,
      levelChanges,
      options,
      userName,
      twoStepTap,
      rerender,
    );

  // Wire control panels (top-bar buttons + filters + reset)
  wireModeToggle(state, dom, rerender, clearYThreshold);
  wireBandToggle(state, dom, rerender);
  wireDownvoteFilter(state, dom, rerender);
  wireRatingFilter(state, dom, rerender);
  wireYearReset(state, dom, rerender, clearYThreshold);

  // Wire the Y=10 hit affordance (Tag Count mode tooltip)
  wireY10Tooltip(state, dom, options, context, scatterData, rerender);

  // Popover renderer (returns the showPopover function captured by drag wire)
  const showPopover = createScatterPopover(state, dom, options);

  // Wire interaction handlers (year zoom + drag-to-select)
  wireYearZoom(state, dom, rerender, clearYThreshold);
  wireDragSelection(state, dom, scatterData, showPopover, clearYThreshold);

  // Initial mode visibility for downvote container (mirrors pre-decomposition order)
  updateDownvoteVisibility(state, dom);

  // Mount + initial render + resize listener
  container.appendChild(dom.wrapper);

  // Backfill (if needed) is started after mount so the progress label is
  // visible immediately, matching pre-decomposition behavior.
  wireBackfillUi(state, dom, options, scatterData, rerender);

  requestAnimationFrame(rerender);
  dom.lifetime.listen(window, 'resize', rerender);
  // In the document from here on (when the container is): leaving it
  // releases the plot.
  dom.lifetime.releaseIfGone();
}
