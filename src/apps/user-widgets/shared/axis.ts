/** The numbers on a count axis, for the charts that have one. */

/**
 * The top of an axis: a round number cut in `steps` round steps,
 * as many as the chart's grid has lines, so each label sits on a line.
 */
export function totalAxisMax(total: number, steps: number): number {
  const raw = Math.max(total, 1) / steps;
  let pow = 10 ** Math.floor(Math.log10(raw));
  if (pow * 10 <= raw) pow *= 10;
  // 2.5 only where it stays whole: uploads are counted in whole numbers.
  const mults = pow >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  const mult = mults.find(m => m * pow >= raw) ?? 10;
  return Math.max(1, mult * pow) * steps;
}

/** "950", "2.5k", "12k", "1.2M": a count on an axis. */
export function compactCount(n: number): string {
  if (n >= 1e6) return `${+(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(2)}k`;
  return String(n);
}
