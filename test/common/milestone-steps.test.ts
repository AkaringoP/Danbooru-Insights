import {describe, expect, it} from 'vitest';
import {
  milestoneAfter,
  milestoneLabel,
  milestonesUpTo,
} from '../../src/core/milestone-steps';
import {
  buildMilestoneTargets,
  getNextMilestone,
} from '../../src/core/analytics/milestones';

describe('milestone steps', () => {
  it.each([
    [2499, 100],
    [2500, 250],
    [5000, 500],
    [10000, 1000],
    [25000, 2500],
    [50000, 5000],
    [100000, 10000],
    [250000, 25000],
    [500000, 50000],
    [1000000, 100000],
    [2500000, 250000],
    [5000000, 500000],
  ])('counts %i in steps of %i', (total, step) => {
    const list = milestonesUpTo(total);
    const onStep = list.filter(n => n % step === 0);
    expect(onStep).toHaveLength(Math.floor(total / step));
    // What is not on a step is one of the numbers always marked.
    for (const n of list.filter(m => m % step !== 0)) {
      expect([1, 100, 1000, 10000, 100000, 1000000]).toContain(n);
    }
  });

  it('writes the whole list of a middling total', () => {
    expect(milestonesUpTo(30000)).toEqual([
      1, 100, 1000, 2500, 5000, 7500, 10000, 12500, 15000, 17500, 20000, 22500,
      25000, 27500, 30000,
    ]);
  });

  it('starts at the first', () => {
    expect(milestonesUpTo(0)).toEqual([1]);
    expect(milestonesUpTo(99)).toEqual([1]);
    expect(milestoneAfter(0)).toBe(1);
    expect(milestoneAfter(1)).toBe(100);
  });

  it.each([
    0, 1, 99, 100, 999, 1000, 2499, 2500, 4999, 5000, 9999, 10000, 24999, 25000,
    49999, 50000, 99999, 100000, 249999, 250000, 499999, 500000, 999999,
    1000000, 2499999, 2500000, 4999999, 5000000, 9999999, 10000000,
  ])('promises after %i a milestone that is listed once reached', total => {
    const next = milestoneAfter(total);
    expect(next).toBeGreaterThan(total);
    // The list of the day it is reached ends with it, and skips nothing.
    const reached = milestonesUpTo(next);
    expect(reached.at(-1)).toBe(next);
    expect(reached.filter(n => n > total)).toEqual([next]);
  });

  it("is the user dashboard's Auto", () => {
    for (const total of [50, 1800, 30000, 120000, 3000000]) {
      expect(buildMilestoneTargets(total, 'auto')).toEqual(
        milestonesUpTo(total),
      );
      expect(getNextMilestone(total, 'auto')).toBe(milestoneAfter(total));
    }
  });
});

describe('milestoneLabel', () => {
  it.each([
    [1, '1st'],
    [100, '100'],
    [500, '500'],
    [1000, '1k'],
    [1250, '1.25k'],
    [12000, '12k'],
    [111, '111'],
    [1111, '1,111'],
    [111111, '111,111'],
    [975000, '975k'],
    [1000000, '1M'],
    [2250000, '2.25M'],
  ])('writes %i as %s', (n, label) => {
    expect(milestoneLabel(n)).toBe(label);
  });

  it('gives no two milestones of a list the same name', () => {
    for (const total of [1499, 4999, 49999, 999999, 9999999]) {
      const names = milestonesUpTo(total).map(milestoneLabel);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
