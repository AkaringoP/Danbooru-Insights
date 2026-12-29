// @vitest-environment jsdom
/**
 * The tag page's Post History chart (the running total is a line over the
 * monthly bars, not a chart of its own). The bars count calendar months of
 * the viewer's Danbooru account time zone, as Danbooru's reports do; the
 * month a click opens, the year ticks and the milestone stars must follow
 * the same months whatever the browser's time zone. Most tests set the
 * account to UTC and move the browser elsewhere.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as d3 from 'd3';
import {
  renderTagHistoryChart,
  wholeTicks,
} from '../../src/apps/tag-history-chart';
import type {HistoryEntry, MilestoneEntry} from '../../src/types';
import * as twoStepTap from '../../src/ui/two-step-tap';

const ORIGINAL_TZ = process.env.TZ;

/** Runs `fn` with the process in `tz`, checking the switch took effect. */
function inTimeZone(tz: string, fn: () => void): void {
  process.env.TZ = tz;
  try {
    // Guard against a vacuous pass: the local calendar must really move.
    const localDay = new Date('2024-03-01T00:00:00Z').getDate();
    expect(localDay).toBe(tz === 'America/Los_Angeles' ? 29 : 1);
    fn();
  } finally {
    process.env.TZ = ORIGINAL_TZ;
  }
}

const history = (dates: string[]): HistoryEntry[] => {
  let cumulative = 0;
  return dates.map(date => {
    cumulative += 5;
    return {date, count: 5, cumulative};
  });
};

function render(data: HistoryEntry[], milestones?: MilestoneEntry[]) {
  document.body.innerHTML = '<div id="chart"></div>';
  const chart = document.getElementById('chart')!;
  const {key} = renderTagHistoryChart(
    chart,
    data,
    'fate/grand_order',
    milestones,
  );
  document.body.append(key);
  return chart;
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['setTimeout']});
  // jsdom's window carries `ontouchstart`: the mouse paths are the default.
  vi.spyOn(twoStepTap, 'isTouchDevice').mockReturnValue(false);
  document.body.dataset.currentUserTimeZone = 'UTC';
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  delete document.body.dataset.currentUserTimeZone;
});

const months = ['2023-12-01', '2024-01-01', '2024-02-01', '2024-03-01'];

describe('monthly chart click', () => {
  for (const tz of ['America/Los_Angeles', 'Asia/Seoul', 'UTC']) {
    it(`opens exactly the month of the bar (browser in ${tz})`, () => {
      inTimeZone(tz, () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null);
        const chart = render(history(months));

        const overlays = chart.querySelectorAll('.monthly-overlays rect');
        expect(overlays).toHaveLength(4);
        overlays[3].dispatchEvent(new MouseEvent('click'));

        expect(open).toHaveBeenCalledWith(
          `/posts?tags=${encodeURIComponent(
            // Bare dates: Danbooru reads them in the account's zone.
            'fate/grand_order date:2024-03-01...2024-04-01',
          )}`,
          '_blank',
        );
      });
    });
  }

  it('rolls over the year for December', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const chart = render(history(months));
    chart
      .querySelectorAll('.monthly-overlays rect')[0]
      .dispatchEvent(new MouseEvent('click'));
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain(
      'date:2023-12-01...2024-01-01',
    );
  });
});

describe('monthly chart axis and key', () => {
  it('puts the year ticks on January west of UTC too', () => {
    inTimeZone('America/Los_Angeles', () => {
      const chart = render(history(months));
      // The x axis lives in the scrolling part; the grid there has no text.
      const labelled = [
        ...chart.querySelectorAll('.scroll-wrapper .tick'),
      ].filter(g => g.textContent);
      expect(labelled.map(g => g.textContent)).toEqual(['2024']);

      // ...and it stands on the January bar, not February's.
      const tickX = Number(
        /translate\(([\d.]+)/.exec(labelled[0].getAttribute('transform')!)![1],
      );
      const centers = [...chart.querySelectorAll('.monthly-overlays rect')].map(
        r => Number(r.getAttribute('x')) + Number(r.getAttribute('width')) / 2,
      );
      const nearest = centers.findIndex(c => Math.abs(c - tickX) <= 1);
      expect(months[nearest]).toBe('2024-01-01');
    });
  });

  it('names the two marks without the time zone, which the footer names', () => {
    document.body.dataset.currentUserTimeZone = 'Seoul';
    render(history(months));
    expect(document.querySelector('.di-history-key')?.textContent).toBe(
      'Monthly postsCumulative',
    );
  });
});

describe('milestone stars', () => {
  const star = (createdAt: string): MilestoneEntry => ({
    milestone: 1,
    post: {id: 1, created_at: createdAt, uploader_id: 1, rating: 'g'},
  });

  it("sits on the account's month of the post, the browser east of it", () => {
    // March 31 23:30 UTC is already April 1 in Seoul; there is no April bar.
    inTimeZone('Asia/Seoul', () => {
      const chart = render(history(months), [star('2024-03-31T23:30:00Z')]);
      expect(chart.querySelectorAll('.di-milestone-stars text')).toHaveLength(
        1,
      );
    });
  });

  it("sits on the account's month of the post, the browser west of it", () => {
    // March 1 03:00 UTC is still February 29 in Los Angeles; with no
    // February bar the star would have vanished.
    inTimeZone('America/Los_Angeles', () => {
      const chart = render(history(['2024-01-01', '2024-03-01']), [
        star('2024-03-01T03:00:00Z'),
      ]);
      expect(chart.querySelectorAll('.di-milestone-stars text')).toHaveLength(
        1,
      );
    });
  });

  it("names the account's date in its tooltip, as the milestone card does", () => {
    // March 1 03:00 UTC is February 29 in Los Angeles: the browser's date
    // would disagree with the card for the same post.
    inTimeZone('America/Los_Angeles', () => {
      const chart = render(history(['2024-01-01', '2024-03-01']), [
        star('2024-03-01T03:00:00Z'),
      ]);
      expect(
        chart.querySelector('.di-milestone-stars title')?.textContent,
      ).toBe('Milestone #1 (2024-03-01)');
    });
  });

  it("follows the account's zone, not UTC", () => {
    // March 31 23:30 UTC is April 1 for an account in Seoul: no April bar.
    document.body.dataset.currentUserTimeZone = 'Seoul';
    const chart = render(history(months), [star('2024-03-31T23:30:00Z')]);
    expect(chart.querySelectorAll('.di-milestone-stars text')).toHaveLength(0);
  });
});

describe('running total over the bars', () => {
  const data: HistoryEntry[] = [
    {date: '2023-12-01', count: 40, cumulative: 40},
    {date: '2024-01-01', count: 10, cumulative: 50},
    {date: '2024-02-01', count: 50, cumulative: 100},
  ];

  it('draws one line through every month and an axis of its own', () => {
    const chart = render(data);
    const d = chart.querySelector('.di-history-line')?.getAttribute('d') ?? '';
    // One point a month: a move and two lines.
    expect(d.match(/[ML]/g)).toHaveLength(3);
    const axis = chart.querySelector('.di-history-axis--total');
    expect(axis?.textContent).toContain('100');
    // The bars keep theirs, on the other side.
    expect(chart.querySelector('.y-axis-container')?.textContent).toContain(
      '50',
    );
    expect(chart.querySelectorAll('.di-history-axis--total')).toHaveLength(1);
  });

  it("shows a month's count and running total under the mouse", () => {
    const chart = render(data);
    const hits = chart.querySelectorAll('.monthly-overlays rect');
    hits[1].dispatchEvent(new MouseEvent('mouseenter'));
    const tooltip = document.querySelector('.di-history-tooltip')!;
    expect(tooltip.classList.contains('di-history-tooltip--shown')).toBe(true);
    expect([...tooltip.children].map(c => c.textContent)).toEqual([
      '2024-01',
      'Posts: 10',
      'Cumulative: 50',
    ]);
    expect(
      chart
        .querySelector('.di-history-dot')
        ?.classList.contains('di-history-mark--shown'),
    ).toBe(true);
    expect(chart.querySelectorAll('.di-history-bar--active')).toHaveLength(1);

    hits[1].dispatchEvent(new MouseEvent('mouseleave'));
    expect(tooltip.classList.contains('di-history-tooltip--shown')).toBe(false);
    expect(chart.querySelectorAll('.di-history-bar--active')).toHaveLength(0);
  });

  it('takes its tooltip down with the chart', () => {
    document.body.innerHTML = '<div id="chart"></div>';
    const handle = renderTagHistoryChart(
      document.getElementById('chart')!,
      data,
      'touhou',
    );
    expect(document.querySelectorAll('.di-history-tooltip')).toHaveLength(1);
    handle.destroy();
    expect(document.querySelectorAll('.di-history-tooltip')).toHaveLength(0);
  });

  it('stands the milestone stars in rows along the top, over their month', () => {
    const post = (id: number, day: string) => ({
      id,
      created_at: `${day}T00:00:00Z`,
      uploader_id: 1,
      rating: 'g',
    });
    const chart = render(data, [
      {milestone: 1, post: post(7, '2023-12-05')},
      {milestone: 1000, post: post(8, '2023-12-20')},
      {milestone: 2000, post: post(9, '2024-02-05')},
    ]);
    const at = () =>
      [...chart.querySelectorAll('.di-milestone-stars text')].map(s => ({
        x: Number(s.getAttribute('x')),
        y: Number(s.getAttribute('y')),
      }));
    const line = [
      ...chart
        .querySelector('.di-history-line')!
        .getAttribute('d')!
        .matchAll(/[ML]([\d.]+),/g),
    ].map(m => Number(m[1]));
    const [first, second, later] = at();
    expect(first.x).toBeCloseTo(line[0], 3);
    expect(later.x).toBeCloseTo(line[2], 3);
    // Above the plot whatever the month's count or total is; a month's
    // second star goes under its first.
    expect(first.y).toBeLessThan(0);
    expect(later.y).toBe(first.y);
    expect(second).toEqual({x: first.x, y: first.y + 18});

    // Switching the running total off leaves them where they are.
    const before = at();
    document
      .querySelector<HTMLButtonElement>('button.di-history-total-btn')!
      .click();
    expect(at()).toEqual(before);
  });
});

describe('on a touch screen', () => {
  const data = history(months);

  it('shows the month on a tap and opens it from the tooltip', () => {
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const chart = render(data);
    const hits = chart.querySelectorAll('.monthly-overlays rect');
    const tooltip = document.querySelector<HTMLElement>('.di-history-tooltip')!;

    hits[3].dispatchEvent(new MouseEvent('click'));
    expect(open).not.toHaveBeenCalled();
    expect(tooltip.classList.contains('di-history-tooltip--shown')).toBe(true);
    expect(tooltip.textContent).toContain('2024-03');

    tooltip.click();
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain(
      'date:2024-03-01...2024-04-01',
    );
    expect(tooltip.classList.contains('di-history-tooltip--shown')).toBe(false);
  });

  it('opens the month on a second tap', () => {
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const chart = render(data);
    const hit = chart.querySelectorAll('.monthly-overlays rect')[2];
    const tooltip = document.querySelector('.di-history-tooltip')!;

    hit.dispatchEvent(new MouseEvent('click'));
    hit.dispatchEvent(new MouseEvent('click'));
    expect(tooltip.classList.contains('di-history-tooltip--shown')).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('value axes of a tag with a handful of posts', () => {
  it('keeps whole numbers only', () => {
    const upTo = (max: number) =>
      d3.scaleLinear().domain([0, max]).nice().range([240, 0]);
    // d3 alone: 0, 0.5, 1, … which the SI format wrote "500m".
    expect(upTo(4).ticks(6)).toContain(0.5);
    expect(wholeTicks(upTo(4), 6)).toEqual([0, 1, 2, 3, 4]);
    expect(wholeTicks(upTo(1), 8)).toEqual([0, 1]);
    expect(wholeTicks(upTo(1200), 6)).toEqual(upTo(1200).ticks(6));
  });

  it('labels no fraction of a post on either axis', () => {
    const chart = render([
      {date: '2024-01-01', count: 1, cumulative: 1},
      {date: '2024-02-01', count: 0, cumulative: 1},
      {date: '2024-03-01', count: 2, cumulative: 3},
    ]);
    const labels = [
      ...chart.querySelectorAll('.di-history-axis .tick text'),
    ].map(t => t.textContent ?? '');
    expect(labels.length).toBeGreaterThan(3);
    for (const label of labels) expect(label).toMatch(/^\d+$/);
  });

  it('keeps the thousands separator on the monthly axis', () => {
    const chart = render([{date: '2024-01-01', count: 2400, cumulative: 2400}]);
    const labels = [
      ...chart.querySelectorAll('.y-axis-container .tick text'),
    ].map(t => t.textContent);
    expect(labels).toContain('2,000');
  });
});

describe('running total switch', () => {
  const key = () =>
    document.querySelector<HTMLButtonElement>('button.di-history-total-btn')!;
  const point = (chart: HTMLElement) => {
    chart
      .querySelectorAll('.monthly-overlays rect')[1]
      .dispatchEvent(new MouseEvent('mouseenter'));
    return document.querySelector('.di-history-tooltip')?.textContent ?? '';
  };

  it('hides the line, the total and its point, and shows them again', () => {
    const chart = render(history(months));
    expect(key().getAttribute('aria-pressed')).toBe('true');
    expect(point(chart)).toContain('Cumulative: 10');

    key().click();
    expect(key().getAttribute('aria-pressed')).toBe('false');
    expect(chart.classList).toContain('di-history--no-total');
    expect(point(chart)).not.toContain('Cumulative');
    expect(chart.querySelector('.di-history-dot')?.classList).not.toContain(
      'di-history-mark--shown',
    );

    key().click();
    expect(chart.classList).not.toContain('di-history--no-total');
    expect(point(chart)).toContain('Cumulative: 10');
  });

  it('keeps the choice when the chart is drawn again', () => {
    document.body.innerHTML = '<div id="chart"></div>';
    const chart = document.getElementById('chart')!;
    const view = {total: true};
    const drawn = () => {
      const handle = renderTagHistoryChart(
        chart,
        history(months),
        'tag',
        undefined,
        view,
      );
      document.body.replaceChildren(chart, handle.key);
      return handle;
    };
    const first = drawn();
    key().click();
    first.destroy();
    drawn();
    expect(key().getAttribute('aria-pressed')).toBe('false');
    expect(chart.classList).toContain('di-history--no-total');
  });
});
