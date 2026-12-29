// @vitest-environment jsdom

import {describe, it, expect, vi, afterEach} from 'vitest';
import {
  hideGrassMonthPopover,
  isGrassMonthPopoverHidePending,
  keepGrassMonthPopoverOpen,
  momFragment,
  scheduleHideGrassMonthPopover,
  showGrassMonthPopover,
  sparklineSvg,
  yearBarsHtml,
} from '../../src/ui/grass-month-popover';
import type {MonthStats} from '../../src/types';

/** MonthStats stub carrying only the fields the sparkline reads. */
function stats(overrides: Partial<MonthStats> = {}): MonthStats {
  return {
    year: 2026,
    month: 6,
    metric: 'uploads',
    total: 0,
    activeDays: 0,
    denominatorDays: 31,
    activeRatio: 0,
    busiest: null,
    average: 0,
    momPct: null,
    momIsNew: false,
    inProgress: false,
    empty: false,
    series: [],
    yearSeries: [],
    ...overrides,
  };
}

/** Count of <rect> elements in the returned markup. */
function barCount(svg: string): number {
  return (svg.match(/<rect/g) ?? []).length;
}

describe('sparklineSvg', () => {
  it('draws one bar per day that has activity', () => {
    const svg = sparklineSvg(stats({series: [3, 0, 5, 0, 1]}));
    // Zero days are left blank rather than drawn at zero height.
    expect(barCount(svg)).toBe(3);
    expect(svg).toContain('<svg');
  });

  it('marks the busiest day so it matches the "Busiest" row', () => {
    const svg = sparklineSvg(
      stats({
        series: [1, 9, 2],
        busiest: {date: '2026-07-02', count: 9},
      }),
    );
    expect(barCount(svg)).toBe(3);
    expect((svg.match(/di-gmp-spark-peak/g) ?? []).length).toBe(1);
    // The peak class belongs to the 2nd bar, not the first one drawn.
    const peakIndex = svg.indexOf('di-gmp-spark-peak');
    const firstRect = svg.indexOf('<rect');
    expect(peakIndex).toBeGreaterThan(firstRect);
  });

  it("scales heights to the month's own peak", () => {
    const svg = sparklineSvg(stats({series: [10, 5]}));
    const heights = [...svg.matchAll(/height="([\d.]+)"/g)]
      .map(m => parseFloat(m[1]))
      // The first height match is the <svg> box itself.
      .slice(1);
    expect(heights).toHaveLength(2);
    expect(heights[0]).toBeGreaterThan(heights[1]);
    // Normalised to the peak: the tallest bar fills the box.
    expect(heights[0]).toBe(30);
  });

  it('keeps a tiny day visible against the baseline', () => {
    // 1 of 1000 would round to a sub-pixel sliver and vanish.
    const svg = sparklineSvg(stats({series: [1000, 1]}));
    const heights = [...svg.matchAll(/height="([\d.]+)"/g)]
      .map(m => parseFloat(m[1]))
      .slice(1);
    expect(heights[1]).toBeGreaterThanOrEqual(1.5);
  });

  it('draws nothing for a future month', () => {
    expect(sparklineSvg(stats({series: []}))).toBe('');
  });

  it('draws nothing when every day is zero', () => {
    // A month can be all-zero yet still have a full-length series; without
    // this guard the peak would be 0 and every bar a divide-by-zero NaN.
    const svg = sparklineSvg(stats({series: [0, 0, 0]}));
    expect(svg).toBe('');
  });

  it('produces no NaN coordinates', () => {
    const svg = sparklineSvg(
      stats({series: [0, 7, 0, 2], busiest: {date: '2026-07-02', count: 7}}),
    );
    expect(svg).not.toContain('NaN');
  });
});

describe('momFragment', () => {
  it("names December as January's predecessor", () => {
    // month - 1 reached index -1 here and rendered a bare "vs ".
    const html = momFragment(stats({month: 0, momPct: -51}));
    expect(html).toContain('vs December');
    expect(html).toContain('51%');
    expect(html).toContain('▼');
  });

  it('names the in-year predecessor for every other month', () => {
    expect(momFragment(stats({month: 6, momPct: 23}))).toContain('vs June');
    expect(momFragment(stats({month: 11, momPct: 5}))).toContain('vs November');
  });

  it('says "a day" for a month in progress, whose figures are daily averages', () => {
    const whole = momFragment(stats({month: 11, momPct: -5, momBefore: 269}));
    expect(whole).toContain('5% vs November');
    expect(whole).toContain('(269)');
    const running = momFragment(
      stats({month: 11, momPct: -5, momBefore: 9, inProgress: true}),
    );
    expect(running).toContain('5% a day vs November');
    expect(running).toContain('(9)');
  });

  it('shows "new" instead of a percentage when the previous month was empty', () => {
    const html = momFragment(stats({month: 0, momIsNew: true}));
    expect(html).toContain('new');
    expect(html).not.toContain('vs');
  });

  it('renders nothing when there is no delta to show', () => {
    expect(momFragment(stats({month: 0, momPct: null}))).toBe('');
  });
});

describe('yearBarsHtml', () => {
  /** The bars of a class: [x, height] in the chart's units. */
  const bars = (html: string, cls: string) => {
    const box = document.createElement('div');
    box.innerHTML = html;
    return [...box.querySelectorAll(`rect.${cls}`)].map(r => [
      Number(r.getAttribute('x')),
      Number(r.getAttribute('height')),
    ]);
  };
  const text = (html: string) => {
    const box = document.createElement('div');
    box.innerHTML = html;
    return box.textContent!.replace(/\s+/g, ' ').trim();
  };
  const year = (value: number) => new Array<number>(12).fill(value);

  it('draws a bar a month against the busiest, and names all twelve', () => {
    const html = yearBarsHtml(stats({month: 2, yearSeries: [10, 0, 40]}));
    // February had nothing: a gap, not a bar.
    expect(bars(html, 'di-gmp-year-bar').map(b => b[1])).toEqual([11, 44]);
    expect(bars(html, 'di-gmp-year-bar--now')).toHaveLength(1);
    expect(text(html)).toBe('By month JFMAMJJASOND');
    expect(html).not.toContain('NaN');
  });

  it('stands a year begun beside the whole year before', () => {
    const html = yearBarsHtml(
      stats({
        month: 4,
        yearSeries: [5, 5, 5, 5, 5],
        lastYearSeries: year(10),
      }),
    );
    const now = bars(html, 'di-gmp-year-bar');
    const before = bars(html, 'di-gmp-year-before');
    expect(now).toHaveLength(5);
    expect(before).toHaveLength(12);
    // One scale for both years, and no bar over another.
    expect([now[0][1], before[0][1]]).toEqual([22, 44]);
    now.forEach(([x], m) => expect(x).toBeGreaterThanOrEqual(before[m][0] + 7));
    expect(text(html)).toContain('By month20262025');
  });

  it('keeps every bar inside the chart', () => {
    const html = yearBarsHtml(
      stats({month: 11, yearSeries: year(3), lastYearSeries: year(3)}),
    );
    for (const [x] of [
      ...bars(html, 'di-gmp-year-bar'),
      ...bars(html, 'di-gmp-year-before'),
    ]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + 7).toBeLessThanOrEqual(246);
    }
  });

  it('draws nothing without any activity', () => {
    expect(yearBarsHtml(stats({yearSeries: []}))).toBe('');
    expect(yearBarsHtml(stats({month: 0, yearSeries: [0, 0]}))).toBe('');
  });
});

describe('isGrassMonthPopoverHidePending', () => {
  afterEach(() => {
    hideGrassMonthPopover();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  function open(): void {
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    showGrassMonthPopover({
      anchor,
      stats: stats({total: 5, series: [5], yearSeries: [5]}),
      themeKey: 'light',
    });
  }

  it('is false while the popover is simply open', () => {
    open();
    expect(isGrassMonthPopoverHidePending()).toBe(false);
  });

  it('is true through both dismissal phases: the linger and the fade', () => {
    vi.useFakeTimers();
    open();

    scheduleHideGrassMonthPopover();
    // Linger: still fully visible, but already on its way out. This is the
    // window a naive isVisible() check reads as "safe to re-show".
    expect(isGrassMonthPopoverHidePending()).toBe(true);

    // Cross into the fade (HIDE_GRACE_MS = 400).
    vi.advanceTimersByTime(400);
    expect(
      document.getElementById('danbooru-grass-month-popover'),
    ).not.toBeNull();
    expect(isGrassMonthPopoverHidePending()).toBe(true);

    // FADE_MS = 200 later the node is gone.
    vi.advanceTimersByTime(200);
    expect(document.getElementById('danbooru-grass-month-popover')).toBeNull();
    expect(isGrassMonthPopoverHidePending()).toBe(false);
  });

  it('goes back to false when the cursor returns and cancels the dismissal', () => {
    vi.useFakeTimers();
    open();
    scheduleHideGrassMonthPopover();
    expect(isGrassMonthPopoverHidePending()).toBe(true);

    keepGrassMonthPopoverOpen();
    expect(isGrassMonthPopoverHidePending()).toBe(false);
    // And the popover really does survive the window it would have died in.
    vi.advanceTimersByTime(1000);
    expect(
      document.getElementById('danbooru-grass-month-popover'),
    ).not.toBeNull();
  });
});
