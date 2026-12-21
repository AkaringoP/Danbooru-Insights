// @vitest-environment jsdom
/**
 * Taste Timeline's drawing: the columns' segments, the year buttons, the
 * Copyright / Character switch and the chosen year's detail.
 */
import {describe, expect, it, vi} from 'vitest';
import type {TasteTimeline} from '../src/core/taste-timeline';
import {
  TASTE_COLORS,
  renderTasteTimeline,
  yearSegments,
} from '../src/apps/user-widgets/taste-timeline-render';

const timeline = (): TasteTimeline => ({
  years: ['2024', '2025'],
  posts: [10, 20],
  best: [{id: 11, score: 50}, null],
  copyright: {
    series: [
      {tag: 'touhou', counts: [6, 4]},
      {tag: 'blue_archive', counts: [0, 12]},
    ],
    top: [
      [{tag: 'touhou', count: 6}],
      [
        {tag: 'blue_archive', count: 12},
        {tag: 'touhou', count: 4},
      ],
    ],
  },
  character: {
    series: [{tag: 'cirno', counts: [3, 1]}],
    top: [[{tag: 'cirno', count: 3}], [{tag: 'cirno', count: 1}]],
  },
});

function draw(data: TasteTimeline | null) {
  const host = document.createElement('div');
  document.body.append(host);
  const controller = new AbortController();
  renderTasteTimeline(host, data, {
    userName: 'some_user',
    signal: controller.signal,
    listen: vi.fn(),
    fetchPostDetails: async () => null,
  });
  return host;
}

describe('yearSegments', () => {
  it('stacks the series, then Others for the rest of the year', () => {
    const segs = yearSegments(timeline().copyright, 20, 1);
    expect(segs.map(s => [s.tag, s.count, s.color])).toEqual([
      ['touhou', 4, TASTE_COLORS[0]],
      ['blue_archive', 12, TASTE_COLORS[1]],
      [null, 4, '#9e9e9e'],
    ]);
  });

  it('leaves Others empty when crossovers add up past the year', () => {
    const kind = {
      series: [
        {tag: 'a', counts: [8]},
        {tag: 'b', counts: [5]},
      ],
      top: [[]],
    };
    expect(yearSegments(kind, 10, 0).at(-1)?.count).toBe(0);
  });
});

describe('renderTasteTimeline', () => {
  it('says why it is empty while the rows cannot stand for the uploads', () => {
    const host = draw(null);
    expect(host.querySelector('.di-taste-note')?.textContent).toContain(
      'synced',
    );
    expect(host.querySelector('svg')).toBeNull();
  });

  it('needs two years', () => {
    const one = timeline();
    one.years = ['2025'];
    one.posts = [20];
    expect(draw(one).querySelector('.di-taste-note')?.textContent).toContain(
      'two years',
    );
  });

  it('draws one column per year, hidden from assistive technology', () => {
    const host = draw(timeline());
    const svg = host.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelectorAll('.di-taste-column')).toHaveLength(2);
    // 2025: touhou, blue archive, Others.
    expect(
      host.querySelectorAll('[data-year="2025"] .di-taste-seg'),
    ).toHaveLength(3);
  });

  it('starts on the latest year, and a year button chooses another', () => {
    const host = draw(timeline());
    const years = () => [
      ...host.querySelectorAll<HTMLButtonElement>('button.di-taste-year'),
    ];
    expect(years().map(b => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
    ]);
    expect(host.querySelector('.di-taste-detail')?.textContent).toContain(
      'blue archive 60%',
    );

    years()[0].click();

    expect(years().map(b => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
    ]);
    const detail = host.querySelector('.di-taste-detail');
    expect(detail?.textContent).toContain('touhou 60%');
    expect(detail?.querySelector('a[href="/posts/11"]')?.textContent).toBe(
      '#11',
    );
  });

  it('is never measured or laid out empty while it redraws', () => {
    // A layout with the widget empty let Firefox's scroll anchoring move to
    // the widget below and scroll the page by the widget's height.
    const host = draw(timeline());
    const childrenAtRead: number[] = [];
    vi.spyOn(host, 'clientWidth', 'get').mockImplementation(() => {
      childrenAtRead.push(host.childElementCount);
      return 600;
    });
    const emptied = vi.fn();
    new MutationObserver(records => {
      for (const r of records) {
        if (r.removedNodes.length > 0 && r.addedNodes.length === 0) emptied();
      }
    }).observe(host, {childList: true});

    host.querySelector<HTMLButtonElement>('button.di-taste-year')!.click();

    expect(childrenAtRead.length).toBeGreaterThan(0);
    expect(childrenAtRead.every(n => n > 0)).toBe(true);
    return Promise.resolve().then(() => expect(emptied).not.toHaveBeenCalled());
  });

  it('links each year to its uploads and its tags, in the account zone', () => {
    const host = draw(timeline());
    const hrefs = [...host.querySelectorAll('.di-taste-detail a')].map(a =>
      decodeURIComponent(a.getAttribute('href') ?? ''),
    );
    expect(hrefs).toContain(
      '/posts?tags=user:some_user date:2025-01-01...2026-01-01',
    );
    expect(hrefs).toContain(
      '/posts?tags=user:some_user blue_archive date:2025-01-01...2026-01-01',
    );
  });

  it('switches to the characters', () => {
    const host = draw(timeline());
    const tab = [...host.querySelectorAll('button.di-pie-tab')].find(
      b => b.textContent === 'Character',
    ) as HTMLButtonElement;

    tab.click();

    const legend = [...host.querySelectorAll('.di-taste-legend li')].map(
      li => li.textContent,
    );
    expect(legend).toEqual(['cirno', 'Others']);
    const pressed = host.querySelector(
      'button.di-pie-tab[aria-pressed="true"]',
    );
    expect(pressed?.textContent).toBe('Character');
  });

  it("moves the columns from the works' shares to the characters'", async () => {
    const host = draw(timeline());
    const tab = [...host.querySelectorAll('button.di-pie-tab')].find(
      b => b.textContent === 'Character',
    ) as HTMLButtonElement;
    tab.click();

    // 2025: the works filled 160 of 200 (16 of 20 uploads), cirno fills 10
    // (1 of 20). cirno starts stretched to 160, Others above it from 40.
    const rects = () =>
      [
        ...host.querySelectorAll<SVGRectElement>(
          '[data-year="2025"] .di-taste-seg',
        ),
      ].map(r => [
        Math.round(Number(r.getAttribute('y'))),
        Math.round(Number(r.getAttribute('height'))),
      ]);
    expect(rects()).toEqual([
      [48, 160],
      [8, 40],
    ]);
    expect(
      host
        .querySelector('[data-year="2024"] .di-taste-share')
        ?.getAttribute('opacity'),
    ).toBe('0');

    await new Promise(r => setTimeout(r, 1000));
    expect(rects()).toEqual([
      [198, 10],
      [8, 190],
    ]);
  });

  it('switches at once under reduced motion', () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    try {
      const host = draw(timeline());
      (
        [...host.querySelectorAll('button.di-pie-tab')].find(
          b => b.textContent === 'Character',
        ) as HTMLButtonElement
      ).click();
      const cirno = host.querySelector('[data-year="2025"] .di-taste-seg')!;
      expect(Number(cirno.getAttribute('height'))).toBeCloseTo(10, 6);
    } finally {
      delete (window as {matchMedia?: unknown}).matchMedia;
    }
  });
});
