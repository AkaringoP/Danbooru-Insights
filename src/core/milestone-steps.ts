/**
 * Which counts are milestones, in steps that fit the total: a tag's posts on
 * the tag dashboard and a user's uploads (Auto) on the user dashboard and the
 * profile card.
 */

/** The steps, each for totals below its limit. */
const STEPS: ReadonlyArray<readonly [below: number, step: number]> = [
  [2500, 100],
  [5000, 250],
  [10000, 500],
  [25000, 1000],
  [50000, 2500],
  [100000, 5000],
  [250000, 10000],
  [500000, 25000],
  [1000000, 50000],
  [2500000, 100000],
  [5000000, 250000],
  [Infinity, 500000],
];

/** Milestones at any total, on a step or not. */
const ALWAYS = [1, 100, 1000, 10000, 100000, 1000000];

function stepFor(total: number): number {
  return STEPS.find(([below]) => total < below)![1];
}

/** The milestones up to a total, ascending; 1 is always there. */
export function milestonesUpTo(total: number): number[] {
  const found = new Set(ALWAYS.filter(n => n === 1 || n <= total));
  const step = stepFor(total);
  for (let n = step; n <= total; n += step) found.add(n);
  return [...found].sort((a, b) => a - b);
}

/**
 * The first milestone above a total. Every limit of `STEPS` and every number
 * of `ALWAYS` is a multiple of the step before it, so the next multiple
 * skips none of them and is still a milestone once reached.
 */
export function milestoneAfter(total: number): number {
  if (total < 1) return 1;
  const step = stepFor(total);
  return Math.floor(total / step) * step + step;
}

/**
 * A milestone as its card names it: "1st", "500", "1.5k", "12k", "2.5M".
 * One that two decimals cannot hold is written out ("1,111").
 */
export function milestoneLabel(n: number): string {
  if (n === 1) return '1st';
  if (n >= 1e6 && n % 1e4 === 0) return `${n / 1e6}M`;
  if (n >= 1e3 && n < 1e6 && n % 10 === 0) return `${n / 1e3}k`;
  return n.toLocaleString('en-US');
}

/** The widget's fixed intervals; the wide ones once a user has the uploads. */
const INTERVALS: ReadonlyArray<readonly [step: number, above: number]> = [
  [1000, 0],
  [2500, 0],
  [5000, 0],
  [10000, 0],
  [25000, 500000],
  [50000, 1000000],
];

/** The intervals a user of `total` uploads can choose, narrowest first. */
export function milestoneIntervals(total: number): number[] {
  return INTERVALS.filter(([, above]) => above === 0 || total > above).map(
    ([step]) => step,
  );
}
