import {describe, expect, it} from 'vitest';
import {
  BAND_MIN_POINTS,
  bandPeriodFor,
  buildQuantileBuckets,
  consecutiveRuns,
  quantileSorted,
} from '../../../src/apps/user-widgets/scatter-bands';

const at = (y: number, m: number, day = 15) => new Date(y, m, day).getTime();

/** `n` points in one month, valued 1..n. */
function month(y: number, m: number, n: number) {
  return Array.from({length: n}, (_, i) => ({d: at(y, m), v: i + 1}));
}

describe('quantileSorted', () => {
  it('interpolates between the nearest ranks', () => {
    const v = [1, 2, 3, 4];
    expect(quantileSorted(v, 0.5)).toBe(2.5);
    expect(quantileSorted(v, 0.25)).toBe(1.75);
    expect(quantileSorted(v, 0.75)).toBe(3.25);
  });

  it('gives the value itself for one value and NaN for none', () => {
    expect(quantileSorted([7], 0.25)).toBe(7);
    expect(quantileSorted([], 0.5)).toBeNaN();
  });
});

describe('bandPeriodFor', () => {
  it('counts months up to five years, quarters past them', () => {
    expect(bandPeriodFor(at(2021, 0, 1), at(2025, 11, 31))).toBe('month');
    expect(bandPeriodFor(at(2021, 0, 1), at(2026, 0, 31))).toBe('quarter');
  });
});

describe('buildQuantileBuckets', () => {
  it('gives each month its quartiles, oldest first', () => {
    const points = [...month(2024, 2, 11), ...month(2024, 0, 10)];
    const buckets = buildQuantileBuckets(points, p => p.v, 'month');
    expect(buckets.map(b => [b.start, b.n, b.median])).toEqual([
      [new Date(2024, 0, 1).getTime(), 10, 5.5],
      [new Date(2024, 2, 1).getTime(), 11, 6],
    ]);
    expect(buckets[1]).toMatchObject({q1: 3.5, q3: 8.5});
    expect(buckets[0].end).toBe(new Date(2024, 1, 1).getTime());
  });

  it(`leaves out a period with fewer than ${BAND_MIN_POINTS} points`, () => {
    const points = [
      ...month(2024, 0, BAND_MIN_POINTS),
      ...month(2024, 1, BAND_MIN_POINTS - 1),
    ];
    const buckets = buildQuantileBuckets(points, p => p.v, 'month');
    expect(buckets).toHaveLength(1);
  });

  it('groups quarters from their first month', () => {
    const points = [...month(2024, 3, 5), ...month(2024, 5, 5)];
    const [q] = buildQuantileBuckets(points, p => p.v, 'quarter');
    expect(q.start).toBe(new Date(2024, 3, 1).getTime());
    expect(q.end).toBe(new Date(2024, 6, 1).getTime());
    expect(q.n).toBe(10);
  });
});

describe('consecutiveRuns', () => {
  it('breaks the band where a period is missing', () => {
    const points = [
      ...month(2024, 0, 10),
      ...month(2024, 1, 10),
      ...month(2024, 3, 10),
    ];
    const runs = consecutiveRuns(
      buildQuantileBuckets(points, p => p.v, 'month'),
    );
    expect(runs.map(r => r.length)).toEqual([2, 1]);
  });
});
