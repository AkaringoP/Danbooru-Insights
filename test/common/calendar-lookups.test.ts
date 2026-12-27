// @vitest-environment jsdom
/** One time zone lookup for many timestamps: ours and cal-heatmap's. */
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {localYear, periodLookup} from '../../src/core/calendar-period';
import {keepCalHeatmapDates} from '../../src/ui/cal-heatmap-dates';
import {
  bandPeriodFor,
  buildQuantileBuckets,
} from '../../src/apps/user-widgets/scatter-bands';

describe('periodLookup', () => {
  it('gives each time its own period, asking once per period in order', () => {
    const periodOf = vi.fn(localYear);
    const yearOf = periodLookup(periodOf);
    const times = [
      new Date(2024, 0, 1).getTime(),
      new Date(2024, 6, 1).getTime(),
      new Date(2025, 0, 1).getTime() - 1,
      new Date(2025, 0, 1).getTime(),
      new Date(2025, 11, 31, 23, 59).getTime(),
      new Date(2023, 5, 1).getTime(),
    ];
    expect(times.map(yearOf)).toEqual([2024, 2024, 2024, 2025, 2025, 2023]);
    expect(periodOf).toHaveBeenCalledTimes(3);
  });

  it('does not take an invalid time for a period', () => {
    const yearOf = periodLookup(localYear);
    expect(yearOf(NaN)).toBeNaN();
    expect(yearOf(new Date(2024, 3, 1).getTime())).toBe(2024);
  });

  it("keeps the scatter's months, whatever the order of the points", () => {
    const at = (m: number, d: number) => ({
      d: new Date(2025, m, d).getTime(),
    });
    const points = Array.from({length: 24}, (_, i) =>
      at(i % 2, 1 + Math.floor(i / 2)),
    );
    const buckets = buildQuantileBuckets(
      points,
      () => 1,
      bandPeriodFor(points[0].d, points[1].d),
    );
    expect(buckets.map(b => [b.start, b.end, b.n])).toEqual([
      [at(0, 1).d, at(1, 1).d, 12],
      [at(1, 1).d, at(2, 1).d, 12],
    ]);
  });
});

describe('keepCalHeatmapDates', () => {
  type Helper = {
    date(d?: unknown): {format(): string};
    timezone: string;
  };
  let CalHeatmap: new () => {dateHelper: Helper};
  beforeAll(async () => {
    // By a name tsc does not follow: the package's own sources do not
    // pass our type check.
    const name: string = 'cal-heatmap';
    CalHeatmap = (await import(name)).default;
  });
  const helperOf = () => {
    const cal = new CalHeatmap();
    return {cal, helper: cal.dateHelper};
  };

  it('answers as the library does, once per time', () => {
    const plain = helperOf().helper;
    const {cal, helper} = helperOf();
    const convert = vi.spyOn(helper, 'date');
    keepCalHeatmapDates(cal);
    const inputs: unknown[] = [];
    for (let day = 0; day < 366; day += 5) {
      const t = Date.UTC(2024, 0, 1 + day);
      inputs.push(t, new Date(t), new Date(t).toISOString().slice(0, 10));
    }
    for (const round of [0, 1]) {
      for (const d of inputs) {
        expect([round, helper.date(d).format()]).toEqual([
          round,
          plain.date(d).format(),
        ]);
      }
    }
    // A number and a Date of the same time share theirs.
    expect(convert).toHaveBeenCalledTimes((inputs.length / 3) * 2);
  });

  it('starts over when the time zone changes', () => {
    const {cal, helper} = helperOf();
    keepCalHeatmapDates(cal);
    const t = Date.UTC(2024, 0, 1, 12);
    helper.timezone = 'Asia/Seoul';
    const seoul = helper.date(t);
    expect(helper.date(t)).toBe(seoul);
    helper.timezone = 'America/New_York';
    expect(helper.date(t)).not.toBe(seoul);
  });

  it('leaves a library without that helper alone', () => {
    expect(() => keepCalHeatmapDates({})).not.toThrow();
  });
});
