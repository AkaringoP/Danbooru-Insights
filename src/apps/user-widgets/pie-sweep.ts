/**
 * How the pie changes tab: its slices turn into the new tab's, and its
 * legend crossfades.
 */
import * as d3 from 'd3';
import {el} from '../../ui/dom';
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
 * Changes the tab under a copy of the old legend, which fades out over the
 * new one. The copy is the one that goes, not the live content: d3 keeps its
 * nodes, and with them their tooltips and hover.
 *
 * A tab opened for the first time shows "Loading…" instead, which takes the
 * copy away with the rest of the content.
 */
export function runTabCrossfade(args: {
  pieContent: HTMLElement;
  mode: string;
  loadTab: (mode: string) => Promise<void>;
  getCurrentTab: () => string;
}): void {
  const {pieContent, mode, loadTab, getCurrentTab} = args;
  const TRANSITION_MS = 350;
  // Tabs tapped quickly would pile their copies up.
  pieContent.querySelectorAll('.di-pie-snapshot').forEach(n => n.remove());
  const piStyles = window.getComputedStyle(pieContent);
  const snapshot = el('div', 'di-pie-snapshot');
  // The copy lays its children out as the content it covers does.
  snapshot.style.display = piStyles.display;
  snapshot.style.flexDirection = piStyles.flexDirection;
  snapshot.style.alignItems = piStyles.alignItems;
  snapshot.style.justifyContent = piStyles.justifyContent;
  // Without it the copy of the tilted chart would lie flat.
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
  // A tab already loaded comes back before the browser has drawn the copy
  // once: without a layout here there is no opacity to fade from, and the
  // copy would vanish at once.
  void snapshot.getBoundingClientRect();

  void loadTab(mode).then(() => {
    if (getCurrentTab() !== mode) {
      // Another tab was chosen meanwhile, and its copy lies under this one.
      snapshot.remove();
      return;
    }
    requestAnimationFrame(() => {
      snapshot.classList.add('di-pie-snapshot--out');
      setTimeout(() => snapshot.remove(), TRANSITION_MS);
    });
  });
}
