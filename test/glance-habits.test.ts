import {describe, expect, it} from 'vitest';
import {
  approxCount,
  seasonLean,
  tasteShift,
  weekLean,
} from '../src/core/glance-habits';
import type {YearLeader} from '../src/core/glance-habits';

const lead = (year: number, tag: string | null, count = 50, posts = 100) =>
  ({
    year: String(year),
    posts,
    top: tag ? {tag, count} : null,
  }) as YearLeader;

describe('tasteShift', () => {
  it('names the era before the latest one, led by another series', () => {
    const shift = tasteShift([
      lead(2016, 'touhou'),
      lead(2017, 'touhou'),
      lead(2018, 'touhou'),
      lead(2019, 'mixed', 10), // under a quarter: leads nothing
      lead(2020, 'blue_archive'),
      lead(2021, 'blue_archive'),
    ]);
    expect(shift).toEqual({
      before: {tag: 'touhou', from: '2016', to: '2018'},
      after: {tag: 'blue_archive', from: '2020', to: '2021'},
      current: true,
    });
  });

  it('marks an era that ended before the latest year', () => {
    const shift = tasteShift([
      lead(2016, 'touhou'),
      lead(2017, 'touhou'),
      lead(2018, 'blue_archive'),
      lead(2019, 'blue_archive'),
      lead(2020, 'original', 10),
    ]);
    expect(shift?.current).toBe(false);
    expect(shift?.after.to).toBe('2019');
  });

  it('needs two years in a row for an era', () => {
    expect(
      tasteShift([
        lead(2016, 'touhou'),
        lead(2017, 'blue_archive'),
        lead(2018, 'touhou'),
        lead(2019, 'blue_archive'),
      ]),
    ).toBeNull();
  });

  it('is null when one series leads throughout', () => {
    expect(tasteShift([lead(2016, 'touhou'), lead(2017, 'touhou')])).toBeNull();
  });

  it('ignores years with too few uploads, and a gap breaks an era', () => {
    expect(
      tasteShift([
        lead(2016, 'touhou', 10, 20),
        lead(2017, 'touhou', 10, 20),
        lead(2018, 'blue_archive'),
        lead(2019, 'blue_archive'),
      ]),
    ).toBeNull();
    expect(
      tasteShift([
        lead(2014, 'touhou'),
        lead(2016, 'touhou'),
        lead(2018, 'blue_archive'),
        lead(2019, 'blue_archive'),
      ]),
    ).toBeNull();
  });
});

/** `n` days spread over the weeks from 2024-01-01 (a Monday). */
function daysOn(weekdays: number[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < n; i++) {
    const d = new Date(Date.UTC(2024, 0, 1 + i));
    if (weekdays.includes(d.getUTCDay()))
      out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

describe('weekLean', () => {
  it('reads a weekend lean', () => {
    const days = [...daysOn([0, 6], 200), ...daysOn([1, 2, 3, 4, 5], 200)];
    expect(weekLean(days)).toEqual({kind: 'weekend', share: 0.5});
  });

  it('reads a weekday lean', () => {
    const days = [...daysOn([0, 6], 20), ...daysOn([1, 2, 3, 4, 5], 380)];
    expect(weekLean(days)).toEqual({kind: 'weekday', share: 0.05});
  });

  it('reads one busy weekday', () => {
    const days = [...daysOn([3], 150), ...daysOn([0, 1, 2, 3, 4, 5, 6], 350)];
    const lean = weekLean(days);
    expect(lean).toMatchObject({kind: 'day', day: 3});
  });

  it('says nothing about an even week or a small account', () => {
    expect(weekLean(daysOn([0, 1, 2, 3, 4, 5, 6], 700))).toBeNull();
    expect(weekLean(daysOn([0, 6], 100))).toBeNull();
  });
});

/** `n` uploads on the 10th of each listed month of `year`. */
function monthDays(year: number, months: number[], n: number): string[] {
  return Array.from(
    {length: n},
    (_, i) =>
      `${year}-${String(months[i % months.length]).padStart(2, '0')}-10`,
  );
}

describe('seasonLean', () => {
  const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  it('reads a season over whole years, each year as much as another', () => {
    const days = [
      ...monthDays(2020, [11], 50), // first year: not whole, left out
      ...monthDays(2021, [6, 7, 8, 6, 7, 8, ...all], 180),
      ...monthDays(2022, [6, 7, 8, 6, 7, 8, ...all], 900),
      ...monthDays(2023, [1], 50), // latest year: left out
    ];
    const lean = seasonLean(days);
    expect(lean?.season).toBe('summer');
    expect(lean?.share).toBeCloseTo(0.5, 6);
  });

  it('needs two whole years and a clear lean', () => {
    expect(
      seasonLean([
        ...monthDays(2020, [1], 10),
        ...monthDays(2021, [7], 400),
        ...monthDays(2022, [1], 10),
      ]),
    ).toBeNull();
    expect(
      seasonLean([
        ...monthDays(2020, [1], 10),
        ...monthDays(2021, all, 240),
        ...monthDays(2022, all, 240),
        ...monthDays(2023, [1], 10),
      ]),
    ).toBeNull();
  });

  it('puts December with winter', () => {
    const days = [
      ...monthDays(2020, [1], 10),
      ...monthDays(2021, [12, 1, 2, ...all], 300),
      ...monthDays(2022, [12, 1, 2, ...all], 300),
      ...monthDays(2023, [1], 10),
    ];
    expect(seasonLean(days)?.season).toBe('winter');
  });
});

describe('approxCount', () => {
  it('keeps small numbers and rounds larger ones', () => {
    expect([42, 404, 1912, 12_345].map(approxCount)).toEqual([
      42, 400, 1900, 12_300,
    ]);
  });
});
