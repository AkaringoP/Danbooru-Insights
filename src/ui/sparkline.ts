/**
 * A small line chart without axes: a line over a filled area, drawn as SVG
 * nodes (no d3). It stretches to its box's width (`preserveAspectRatio:
 * none`, the stroke kept at its width by `vector-effect`), so a caller sets
 * only the height. Its colours come from the CSS (`currentColor` by
 * default: `.di-sparkline-line`, `.di-sparkline-area`).
 *
 * Shared by the profile card's monthly uploads and, later, the tag page's
 * recent trend.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The viewBox's width; the drawing is scaled to the box. */
const VIEW_WIDTH = 1000;

export interface SparklineOptions {
  /** The box's height in px. */
  height: number;
  /** What the chart says, read by a screen reader (`role="img"`). */
  label: string;
}

/** The points of `values` in a `VIEW_WIDTH` × `height` box, 1px inset. */
export function sparklinePoints(
  values: readonly number[],
  height: number,
): Array<[number, number]> {
  if (!values.length) return [];
  const max = Math.max(...values, 0);
  const span = Math.max(1, values.length - 1);
  const usable = height - 2;
  return values.map((v, i) => [
    values.length === 1 ? VIEW_WIDTH / 2 : (i / span) * VIEW_WIDTH,
    max > 0 ? 1 + usable - (Math.max(0, v) / max) * usable : height - 1,
  ]);
}

function round(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** The line chart of `values`, oldest first. */
export function createSparkline(
  values: readonly number[],
  opts: SparklineOptions,
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'di-sparkline');
  svg.setAttribute('viewBox', `0 0 ${VIEW_WIDTH} ${opts.height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('height', String(opts.height));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', opts.label);
  const pts = sparklinePoints(values, opts.height);
  if (!pts.length) return svg;
  const line = pts.map(([x, y]) => `${round(x)},${round(y)}`).join(' L');
  const area = document.createElementNS(SVG_NS, 'path');
  area.setAttribute('class', 'di-sparkline-area');
  area.setAttribute(
    'd',
    `M${round(pts[0][0])},${opts.height} L${line} L${round(pts[pts.length - 1][0])},${opts.height} Z`,
  );
  const stroke = document.createElementNS(SVG_NS, 'path');
  stroke.setAttribute('class', 'di-sparkline-line');
  stroke.setAttribute('d', `M${line}`);
  stroke.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(area, stroke);
  return svg;
}
