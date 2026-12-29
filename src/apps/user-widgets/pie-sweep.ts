/**
 * How the pie changes tab: its slices turn into the new tab's, and its
 * legend crossfades.
 */
import * as d3 from 'd3';
import {motionMs} from '../../ui/motion';
import type {D3Any} from '../../types';

/** How long the slices take to turn into another tab's, as the tag pie. */
const SWEEP_MS = 500;

/** Where a slice that was not drawn opens from: closed, at the top. */
export const CLOSED_SLICE = {startAngle: 0, endAngle: 0, padAngle: 0};

/**
 * Gives the slices their shape: at once, or on a sweep turning each from
 * the angles it has (`from`) to its own. A path keeps the angles it shows
 * in `_current`, which is where its next sweep starts.
 */
export function settleSlices(
  paths: D3Any,
  arc: D3Any,
  sweep: boolean,
  from: (node: D3Any) => unknown,
): D3Any {
  if (!sweep) {
    return paths.attr('d', arc).each(function (this: D3Any, d: D3Any) {
      this._current = d;
    });
  }
  paths
    .transition()
    .duration(motionMs(SWEEP_MS))
    .attrTween('d', function (this: D3Any, d: D3Any) {
      const turn = d3.interpolate(from(this), d);
      return (t: number) => {
        this._current = turn(t);
        return arc(this._current) ?? '';
      };
    });
  return paths;
}

/**
 * Closes the slices that are not in the new tab, then removes them. While
 * it closes, one is no slice to the code that looks for them and takes no
 * pointer: a hover would start a transition of its own and keep it on the
 * chart for good.
 */
export function closeSlices(exit: D3Any, arc: D3Any): void {
  exit
    .attr('class', 'di-pie-slice di-pie-slice--leaving')
    .transition()
    .duration(motionMs(SWEEP_MS))
    .attrTween('d', function (this: D3Any, d: D3Any) {
      const from = this._current ?? d;
      const start = d3.interpolate(from.startAngle, from.endAngle);
      return (t: number) => {
        this._current = {...from, startAngle: start(t)};
        return arc(this._current) ?? '';
      };
    })
    .remove();
}

/**
 * The legend's crossfade for tab switches (the chart turns by its own
 * slices, see `settleSlices`). Clones the current pieContent children
 * into an absolutely-positioned overlay, the chart's copy unseen, so the
 * originals can re-render in place via the d3 join, then fades the
 * overlay out once loadTabFn resolves. Bails (drops the snapshot) if
 * the user has switched to a different tab while the fetch was in
 * flight.
 */
export function runTabCrossfade(args: {
  pieContent: HTMLElement;
  mode: string;
  loadTab: (mode: string) => Promise<void>;
  getCurrentTab: () => string;
}): void {
  const {pieContent, mode, loadTab, getCurrentTab} = args;
  // Crossfade: same pattern the tag-cloud widget uses (350 ms opacity
  // transition between two overlapping wrappers). The current children
  // (chart wrapper + legend) are cloneNode'd into an absolutely
  // positioned snapshot that overlays the originals; the originals
  // re-render in place via d3 join behind it; once the new data is
  // ready, the snapshot fades to 0, revealing the freshly rendered
  // content underneath. Keeping d3 references on the live chart
  // wrapper means tooltip / hover bindings survive the transition.
  const TRANSITION_MS = 350;
  // Drop any in-flight snapshot from a previous rapid tab tap so we
  // don't pile up overlays.
  pieContent.querySelectorAll('.di-pie-snapshot').forEach(n => n.remove());
  const piStyles = window.getComputedStyle(pieContent);
  const snapshot = document.createElement('div');
  snapshot.className = 'di-pie-snapshot';
  // Fill the parent (pieContent) exactly: `position: absolute` +
  // 0/0/100%/100% relative to a positioned ancestor avoids any
  // bounding-rect math / containing-block ambiguity that would upset
  // the alignment. Innerlay snapshot in pieContent
  // (not the outer card) so it tracks pieContent's exact rect even
  // if the dashboard layout shifts. Trade-off: loadTab's uncached
  // path wipes pieContent.innerHTML, which removes the snapshot
  // and skips the transition for first-time tab visits: that's
  // fine because the user still sees a Loading message there.
  snapshot.style.display = piStyles.display;
  snapshot.style.flexDirection = piStyles.flexDirection;
  snapshot.style.alignItems = piStyles.alignItems;
  snapshot.style.justifyContent = piStyles.justifyContent;
  // Preserve the parent's 3D context so the cloned chart wrapper
  // keeps its rotateX(40deg) tilt during the fade.
  snapshot.style.perspective = piStyles.perspective;
  for (const child of Array.from(pieContent.children) as HTMLElement[]) {
    const copy = child.cloneNode(true) as HTMLElement;
    // The chart turns into the new tab's by its own slices: its copy only
    // holds the legend's copy in place.
    if (child.classList.contains('pie-chart-wrapper')) {
      copy.classList.add('di-pie-snapshot-chart');
    }
    snapshot.appendChild(copy);
  }
  pieContent.classList.add('di-pie-content--fading');
  pieContent.appendChild(snapshot);
  // Force layout commit so the browser has a "before" frame
  // (opacity:1) to interpolate from. Without this, when loadTab
  // resolves synchronously (cached tab), the microtask + RAF can
  // batch the opacity 1→0 change with the initial style and skip
  // the transition entirely.
  void snapshot.getBoundingClientRect();

  void loadTab(mode).then(() => {
    if (getCurrentTab() !== mode) {
      // User switched again before this tab finished: drop the
      // stale snapshot immediately so it doesn't sit on top of the
      // newer transition's snapshot.
      snapshot.remove();
      return;
    }
    requestAnimationFrame(() => {
      snapshot.classList.add('di-pie-snapshot--out');
      setTimeout(() => snapshot.remove(), TRANSITION_MS);
    });
  });
}
