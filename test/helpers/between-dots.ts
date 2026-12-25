/** A drawn circle. */
interface Dot {
  x: number;
  y: number;
  r: number;
}

/** Uploader Type's dots, as they are drawn. Runs in the page too. */
export function dotsOf(root: Element): Dot[] {
  return [...root.querySelectorAll('.di-utype-dot')].map(dot => ({
    x: Number(dot.getAttribute('cx')),
    y: Number(dot.getAttribute('cy')),
    r: Number(dot.getAttribute('r')),
  }));
}

/**
 * The point as far from the one's edge as from the other's, of the two dots
 * whose edges are nearest to each other: a tap there could mean either.
 */
export function betweenDots(dots: Dot[]): {x: number; y: number} {
  let least = Infinity;
  let point = {x: 0, y: 0};
  for (const [i, a] of dots.entries()) {
    for (const b of dots.slice(i + 1)) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const gap = Math.abs(d - a.r - b.r);
      if (gap >= least) continue;
      least = gap;
      const t = (d + a.r - b.r) / 2 / d;
      point = {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
    }
  }
  return point;
}
