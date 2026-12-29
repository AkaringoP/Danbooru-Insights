/**
 * The scatter plot's elements, and the lifetime that lets go of what it holds
 * outside its own subtree.
 */
import {el, sectionHead} from '../../ui/dom';
import {actAsButton} from '../../ui/keyboard-button';
import {
  RATING_COLORS,
  RATING_KEYS,
  RATING_LABELS,
  ratingSwitchTitle,
} from './shared/ratings';
import type {ScatterMode, ScatterRating} from './scatter-state';

/**
 * What one plot holds outside its own subtree: its listeners on `window`
 * and `document`, and whatever is released with them (the popover and the
 * Y=10 tooltip on `<body>`, the two-step tap controller).
 *
 * The dashboard releases it when the next open destroys it (the `signal`
 * the plot is given). A plot drawn without one lets go by itself, on the
 * first of its global events that finds its wrapper out of the document.
 * Before either, every dashboard open left five listeners behind, each
 * keeping that open's points and canvas alive, and one more popover and
 * tooltip on `<body>`.
 */
interface ScatterLifetime {
  /** `addEventListener` on `window` / `document`, removed with the plot. */
  listen<K extends keyof GlobalEventHandlersEventMap>(
    target: Window | Document,
    type: K,
    handler: (e: GlobalEventHandlersEventMap[K]) => void,
    options?: {capture?: boolean},
  ): void;
  /** Runs once, when the plot is released. */
  onRelease(fn: () => void): void;
  /**
   * Releases the plot if it has left the document; true when it is gone.
   * A plot that was never in the document is not gone yet.
   */
  releaseIfGone(): boolean;
}

function createScatterLifetime(
  wrapper: HTMLElement,
  signal?: AbortSignal,
): ScatterLifetime {
  const controller = new AbortController();
  if (signal) {
    if (signal.aborted) controller.abort();
    else {
      signal.addEventListener('abort', () => controller.abort(), {
        once: true,
      });
    }
  }
  let wasInDocument = false;
  const releaseIfGone = (): boolean => {
    if (wrapper.isConnected) {
      wasInDocument = true;
      return false;
    }
    if (wasInDocument) controller.abort();
    return wasInDocument;
  };
  return {
    listen(target, type, handler, options) {
      target.addEventListener(
        type,
        e => {
          if (!releaseIfGone()) {
            handler(e as GlobalEventHandlersEventMap[typeof type]);
          }
        },
        {...options, signal: controller.signal},
      );
    },
    onRelease(fn) {
      controller.signal.addEventListener('abort', fn, {once: true});
    },
    releaseIfGone,
  };
}

/**
 * Bundle of all DOM elements created by `buildScatterDom`. Helpers receive
 * this struct so signatures stay stable as the decomposition evolves.
 */
export interface ScatterDom {
  /** The plot's global listeners and `<body>` nodes ({@link ScatterLifetime}). */
  lifetime: ScatterLifetime;

  // Top-level containers
  wrapper: HTMLElement;
  scatterDiv: HTMLElement;
  canvasContainer: HTMLElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  overlayDiv: HTMLElement;

  // Top-bar controls
  toggleButtons: HTMLButtonElement[];
  /** Shows or hides the median / quartile band. */
  bandButton: HTMLButtonElement;
  downvoteContainer: HTMLElement;
  downvoteButtons: HTMLButtonElement[];
  countLabel: HTMLElement;
  ratingButtons: Array<{
    key: ScatterRating;
    root: HTMLElement;
    circle: HTMLElement;
    color: string;
  }>;

  /** Under the plot: what a click or a drag on it does. */
  hint: HTMLElement;
  /** Names the dashed lines drawn (filled each render pass). */
  linesKey: HTMLElement;
  resetBtn: HTMLButtonElement;
  yearLabel: HTMLElement;

  // Y=10 affordance
  y10Hit: HTMLElement;
  y10Tooltip: HTMLElement;

  // Per-render Y-grid hit areas (regenerated each render pass)
  gridHitsContainer: HTMLElement;

  // Drag selection
  selectionDiv: HTMLElement;
  rangeLabel: HTMLElement;

  // Popover (appended to document.body)
  popover: HTMLElement;
}

/**
 * Marks a choice (a mode, a downvote threshold) as taken or not:
 * `aria-pressed` and its colours (a button's background stays inline, see
 * the CSS notes).
 */
export function paintScatterToggle(btn: HTMLButtonElement, on: boolean): void {
  btn.setAttribute('aria-pressed', String(on));
  btn.style.background = on
    ? 'var(--di-btn-active-bg, #005ac3)'
    : 'var(--di-bg, #fff)';
  btn.style.color = on
    ? 'var(--di-btn-active-text, #fff)'
    : 'var(--di-text, #333)';
}

// Over the limit since before the rule: 263 LOC. Pure DOM scaffolding for
// header + filters +
// canvas wrapper. Decomposition would split per-section but adds noise
// for a fundamentally flat structure.
export function buildScatterDom(signal?: AbortSignal): ScatterDom {
  // Wrapper for Header + Widget
  const wrapper = document.createElement('div');
  wrapper.className = 'di-scatter-wrap';

  wrapper.appendChild(sectionHead('Post Performance'));

  // Widget Box
  const scatterDiv = document.createElement('div');
  scatterDiv.className = 'dashboard-widget di-scatter-box';

  wrapper.appendChild(scatterDiv);

  // Metric Toggle (Top Left inside Widget)
  const toggleContainer = document.createElement('div');
  toggleContainer.className = 'di-scatter-toggle di-scatter-toggle-bar';

  const toggleSpecs: Array<{id: ScatterMode; label: string; tooltip?: string}> =
    [
      {id: 'score', label: 'Score'},
      {id: 'tags', label: 'Tag Count', tooltip: 'General Tags Only'},
    ];
  const toggleButtons: HTMLButtonElement[] = [];
  toggleSpecs.forEach((spec, i) => {
    const btn = document.createElement('button');
    btn.className = 'di-scatter-toggle-btn';
    btn.dataset.mode = spec.id;
    paintScatterToggle(btn, i === 0);

    const span = document.createElement('span');
    span.textContent = spec.label;
    btn.appendChild(span);

    if (spec.tooltip) {
      const help = document.createElement('span');
      help.textContent = '❔';
      help.className = 'di-scatter-toggle-help';
      help.title = spec.tooltip;
      btn.appendChild(help);
    }

    toggleContainer.appendChild(btn);
    toggleButtons.push(btn);
  });

  // The quantile band's switch, apart from the two modes: it applies to
  // both, so it looks like the rating switches (a key that is on or off),
  // not like a third mode.
  const bandButton = document.createElement('button');
  bandButton.className = 'di-scatter-band-btn';
  bandButton.style.background = 'transparent';
  bandButton.title =
    'The median of each month (each quarter over five years) and its ' +
    'middle half, Q1 to Q3. Months with fewer than 10 uploads are left out.';
  const bandSwatch = document.createElement('span');
  bandSwatch.className = 'di-scatter-band-swatch';
  bandSwatch.setAttribute('aria-hidden', 'true');
  const bandLabel = document.createElement('span');
  bandLabel.textContent = 'Median';
  bandButton.append(bandSwatch, bandLabel);
  bandButton.setAttribute('aria-pressed', 'true');
  toggleContainer.appendChild(bandButton);

  scatterDiv.appendChild(toggleContainer);

  // Downvote filter (Score mode only): mutually exclusive single selection
  const downvoteThresholds = [0, 2, 5, 10] as const;

  const downvoteContainer = document.createElement('div');
  downvoteContainer.className = 'di-scatter-downvote di-scatter-downvote-bar';
  // display is written later (updateDownvoteVisibility): stays inline.
  downvoteContainer.style.display = 'flex';

  const downvoteLabel = document.createElement('span');
  downvoteLabel.textContent = '👎';
  downvoteLabel.className = 'di-scatter-downvote-label';
  downvoteLabel.title = 'Downvote filter';
  downvoteContainer.appendChild(downvoteLabel);

  const downvoteButtons: HTMLButtonElement[] = [];
  downvoteThresholds.forEach(t => {
    const btn = document.createElement('button');
    btn.textContent = `>${t}`;
    btn.dataset.threshold = String(t);
    btn.className = 'di-scatter-downvote-btn';
    // These can be disabled and borderColor is written later: they stay inline.
    btn.style.border = '1px solid var(--di-border-input, #ddd)';
    btn.style.background = 'var(--di-bg, #fff)';
    btn.style.color = 'var(--di-text, #333)';
    btn.style.cursor = 'pointer';

    downvoteContainer.appendChild(btn);
    downvoteButtons.push(btn);
  });

  // Reset Scale Button (year drill-down)
  const resetBtn = document.createElement('button');
  resetBtn.textContent = '<';
  resetBtn.title = 'Back to all uploads';
  resetBtn.setAttribute('aria-label', 'Back to all uploads');
  resetBtn.className = 'di-scatter-reset';
  resetBtn.style.background = 'var(--di-bg, #fff)';
  resetBtn.style.display = 'none';

  // Year Indicator
  const yearLabel = document.createElement('div');
  yearLabel.className = 'di-scatter-year';
  yearLabel.style.display = 'none';

  // Filters UI (Top Right)
  const filterContainer = document.createElement('div');
  filterContainer.className = 'di-scatter-filter di-scatter-filter-bar';

  const countLabel = document.createElement('span');
  countLabel.textContent = '…';
  countLabel.className = 'di-scatter-count';
  filterContainer.appendChild(countLabel);

  const ratingButtons: ScatterDom['ratingButtons'] = [];
  RATING_KEYS.forEach(key => {
    const label = key.toUpperCase();
    const color = RATING_COLORS[key];
    const root = document.createElement('div');
    root.className = 'di-scatter-rating';

    const labelEl = document.createElement('span');
    labelEl.textContent = label;
    labelEl.className = 'di-scatter-rating-label';

    const circle = document.createElement('div');
    circle.className = 'di-scatter-rating-dot';
    circle.style.background = color;

    root.appendChild(labelEl);
    root.appendChild(circle);
    // A switch: Tab reaches it, Enter or Space turns the rating on or off.
    root.title = ratingSwitchTitle(key);
    actAsButton(root, `${label}: ${RATING_LABELS[key]}`);
    root.setAttribute('aria-pressed', 'true');

    filterContainer.appendChild(root);
    ratingButtons.push({key, root, circle, color});
  });

  // Canvas Container
  const canvasContainer = document.createElement('div');
  canvasContainer.className = 'di-scatter-canvas-box';
  scatterDiv.appendChild(canvasContainer);

  const canvas = document.createElement('canvas');
  canvas.className = 'di-scatter-canvas';
  canvasContainer.appendChild(canvas);

  // In the canvas's blank bottom, under the years.
  const hint = el('span', 'di-scatter-hint');
  const linesKey = el('span', 'di-scatter-lines');
  const foot = el('div', 'di-scatter-foot');
  foot.append(resetBtn, yearLabel, hint, linesKey);
  scatterDiv.appendChild(foot);
  scatterDiv.appendChild(filterContainer);
  // Append downvote AFTER filter so the mobile static-flow stack ends with
  // [toggle][canvas][filter][downvote] (downvote below the bottom badge).
  // PC layout (>768px) is unaffected: both remain absolute-positioned at
  // top:15px / top:45px right:15px regardless of DOM order.
  scatterDiv.appendChild(downvoteContainer);

  const ctx = canvas.getContext('2d', {alpha: false});

  // Overlay Container for Lines
  const overlayDiv = document.createElement('div');
  overlayDiv.className = 'di-scatter-overlay';
  canvasContainer.appendChild(overlayDiv);

  // Y=10 click hit-area (Tag Count mode only)
  const y10Hit = document.createElement('div');
  y10Hit.className = 'di-scatter-y10-hit';
  // display is toggled later (renderScatterCanvas): stays inline.
  y10Hit.style.display = 'none';
  // A click opens the tooltip with the count and its link.
  y10Hit.setAttribute('role', 'button');
  y10Hit.setAttribute('aria-label', 'Uploads with fewer than 10 tags');
  actAsButton(y10Hit);
  canvasContainer.appendChild(y10Hit);

  // Y-grid threshold hit areas (regenerated each render). The container is
  // pointer-events:none so it doesn't block underlying canvas events; each
  // child div re-enables pointer-events for its own bbox. Same z-index tier
  // as y10Hit but never overlaps (Y=10 is excluded in tag mode hits).
  const gridHitsContainer = document.createElement('div');
  gridHitsContainer.className = 'di-scatter-grid-hits';
  canvasContainer.appendChild(gridHitsContainer);

  // Y=10 tooltip
  const y10Tooltip = document.createElement('div');
  y10Tooltip.className = 'di-scatter-y10-tooltip';
  // display is toggled and read later (the click handlers): stays inline.
  y10Tooltip.style.display = 'none';
  y10Tooltip.setAttribute('role', 'dialog');
  y10Tooltip.setAttribute('aria-label', 'Uploads with fewer than 10 tags');
  document.body.appendChild(y10Tooltip);

  // Drag Selection UI
  const selectionDiv = document.createElement('div');
  selectionDiv.className = 'di-scatter-selection';
  selectionDiv.style.display = 'none';
  canvasContainer.appendChild(selectionDiv);

  // Range label shown during drag
  const rangeLabel = document.createElement('div');
  rangeLabel.className = 'di-scatter-range-label';
  rangeLabel.style.display = 'none';
  selectionDiv.appendChild(rangeLabel);

  // Popover UI (appended to document.body so it can escape overflow:hidden parents)
  const popover = document.createElement('div');
  popover.id = 'scatter-popover-ui';
  popover.className = 'di-scatter-popover';
  // display is toggled later (show / dismiss): stays inline.
  popover.style.display = 'none';
  document.body.appendChild(popover);

  const lifetime = createScatterLifetime(wrapper, signal);
  lifetime.onRelease(() => {
    y10Tooltip.remove();
    popover.remove();
  });

  return {
    lifetime,
    wrapper,
    scatterDiv,
    canvasContainer,
    canvas,
    ctx,
    overlayDiv,
    toggleButtons,
    bandButton,
    downvoteContainer,
    downvoteButtons,
    countLabel,
    ratingButtons,
    hint,
    linesKey,
    resetBtn,
    yearLabel,
    y10Hit,
    y10Tooltip,
    gridHitsContainer,
    selectionDiv,
    rangeLabel,
    popover,
  };
}
