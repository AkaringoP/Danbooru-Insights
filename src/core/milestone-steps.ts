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
