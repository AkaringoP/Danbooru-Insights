// @vitest-environment jsdom
/**
 * Taste Timeline's drawing: the columns' segments, the year buttons, the
 * Copyright / Character switch and the chosen year's detail.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {TasteTimeline} from '../../../src/core/taste-timeline';
import {
  renderTasteTimeline,
  segmentLabel,
  yearShare,
  yearSegments,
} from '../../../src/apps/user-widgets/taste-timeline-render';
import {createTagColors} from '../../../src/apps/user-widgets/shared/tag-colors';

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
    rising: [[], [{tag: 'blue_archive', count: 12, before: 0}]],
    tags: [3, 7],
  },
  character: {
    series: [{tag: 'cirno', counts: [3, 1]}],
    top: [[{tag: 'cirno', count: 3}], [{tag: 'cirno', count: 1}]],
    rising: [[], []],
    tags: [5, 2],
  },
});

function draw(data: TasteTimeline | null, updating = false) {
  const host = document.createElement('div');
  document.body.append(host);
  const controller = new AbortController();
  renderTasteTimeline(host, data, {
    userName: 'some_user',
    signal: controller.signal,
    listen: vi.fn(),
    tagColors: createTagColors(),
    fetchPostDetails: async () => null,
    updating,
  });
  return host;
}

describe('yearSegments', () => {
  it("stacks each year's series by its uploads, Others on top", () => {
    const {copyright} = timeline();
    const stack = (i: number, posts: number) =>
      yearSegments(copyright, posts, i, ['#111', '#222']).map(s => [
        s.series,
        s.tag,
        s.color,
      ]);
    expect(stack(0, 10)).toEqual([
      [0, 'touhou', '#111'],
      [1, 'blue_archive', '#222'],
      [null, null, '#9e9e9e'],
    ]);
    expect(stack(1, 20)).toEqual([
      [1, 'blue_archive', '#222'],
      [0, 'touhou', '#111'],
      [null, null, '#9e9e9e'],
    ]);
  });

  it('keeps equal series in the order of the legend', () => {
    const kind = {
      series: [
        {tag: 'a', counts: [5]},
        {tag: 'b', counts: [5]},
      ],
      top: [[]],
      rising: [[]],
      tags: [2],
    };
    const segs = yearSegments(kind, 20, 0, ['#111', '#222']);
    expect(segs.map(s => s.tag)).toEqual(['a', 'b', null]);
  });

  it('gives Others the rest of the year', () => {
    const segs = yearSegments(timeline().copyright, 20, 1, ['#111', '#222']);
    expect(segs.map(s => [s.tag, s.count, s.color])).toEqual([
      ['blue_archive', 12, '#222'],
      ['touhou', 4, '#111'],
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
      rising: [[]],
      tags: [0],
    };
    expect(yearSegments(kind, 10, 0, ['#111', '#222']).at(-1)?.count).toBe(0);
  });
});

describe('yearShare', () => {
  it('keeps one decimal, a whole number only when it is exact', () => {
    expect(yearShare(1, 66)).toBe('1.5%');
    expect(yearShare(12, 20)).toBe('60%');
    expect(yearShare(66, 66)).toBe('100%');
  });

  it('never rounds up to all or down to none', () => {
    expect(yearShare(3999, 4000)).toBe('99.9%');
    expect(yearShare(1, 4000)).toBe('<0.1%');
    expect(yearShare(0, 4000)).toBe('0%');
    expect(yearShare(0, 0)).toBe('0%');
  });

  it('drops the decimal on a narrow bar, still never to 100', () => {
    expect(segmentLabel(264, 1001, 72)).toBe('26.4%');
    expect(segmentLabel(264, 1001, 28)).toBe('26%');
    expect(segmentLabel(3999, 4000, 28)).toBe('99%');
    expect(segmentLabel(66, 66, 28)).toBe('100%');
  });
});

describe('renderTasteTimeline', () => {
  it('says why it is empty while the rows cannot stand for the uploads', () => {
    const host = draw(null);
    expect(host.querySelector('.di-taste-note')?.textContent).toBe(
      'Shown once the stored posts are complete and up to date.',
    );
    expect(host.querySelector('svg')).toBeNull();
  });

  it('says it waits for the update of the stored posts while that runs', () => {
    const host = draw(null, true);
    expect(host.querySelector('.di-taste-note')?.textContent).toBe(
      'Shown once the stored posts are updated.',
    );
  });

  it('a second draw replaces the first', () => {
    const host = draw(null, true);
    renderTasteTimeline(host, null, {
      userName: 'some_user',
      signal: new AbortController().signal,
      listen: vi.fn(),
      tagColors: createTagColors(),
      fetchPostDetails: async () => null,
    });
    expect(host.querySelectorAll('.di-taste-note')).toHaveLength(1);
    expect(host.querySelectorAll('.di-section-head')).toHaveLength(1);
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
      'blue archive 12\u00a0(60%)',
    );

    years()[0].click();

    expect(years().map(b => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
    ]);
    const detail = host.querySelector('.di-taste-detail');
    expect(detail?.textContent).toContain('touhou 6\u00a0(60%)');
    expect(detail?.querySelector('a[href="/posts/11"]')?.textContent).toBe(
      '#11',
    );
  });

  it('slides the marker to another year and brings its detail in', () => {
    const host = draw(timeline());
    const marker = host.querySelector<HTMLElement>('.di-taste-year-marker')!;
    const years = [
      ...host.querySelectorAll<HTMLButtonElement>('button.di-taste-year'),
    ];
    const at2025 = marker.style.transform;
    // The first drawing stands still.
    expect(host.querySelector('.di-taste-detail')?.className).toBe(
      'di-taste-detail',
    );

    years[0].click();
    // The same elements: a transition runs only on one that stays.
    expect(host.querySelector('.di-taste-year-marker')).toBe(marker);
    expect(host.querySelector('button.di-taste-year')).toBe(years[0]);
    expect(marker.style.transform).toBe('translateX(0px)');
    expect(host.querySelectorAll('.di-taste-detail')).toHaveLength(1);
    expect(host.querySelector('.di-taste-detail--earlier')).not.toBeNull();
    const active = host.querySelectorAll('.di-taste-column--active');
    expect([...active].map(g => g.getAttribute('data-year'))).toEqual(['2024']);

    years[1].click();
    expect(marker.style.transform).toBe(at2025);
    expect(host.querySelector('.di-taste-detail--later')).not.toBeNull();

    // The year already chosen changes nothing.
    const detail = host.querySelector('.di-taste-detail');
    years[1].click();
    expect(host.querySelector('.di-taste-detail')).toBe(detail);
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

    // The kind switch redraws the widget; a year does not.
    [...host.querySelectorAll<HTMLButtonElement>('button.di-pie-tab')]
      .find(b => b.textContent === 'Character')!
      .click();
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

  it('searches the Others of the chosen year, from Gold', () => {
    document.body.dataset.currentUserLevel = '30';
    try {
      const host = draw(timeline());
      const others = () =>
        decodeURIComponent(
          host
            .querySelector('.di-taste-legend li[data-series="others"] a')!
            .getAttribute('href')!,
        );
      const without = timeline()
        .copyright.series.map(s => `-${s.tag}`)
        .join(' ');
      expect(others()).toBe(
        `/posts?tags=user:some_user ${without} date:2025-01-01...2026-01-01`,
      );
      host.querySelector<HTMLButtonElement>('.di-taste-year')!.click();
      expect(others()).toBe(
        `/posts?tags=user:some_user ${without} date:${timeline().years[0]}-01-01...${Number(timeline().years[0]) + 1}-01-01`,
      );
    } finally {
      document.body.removeAttribute('data-current-user-level');
    }
  });

  it('gives Others no link the viewer could not follow', () => {
    document.body.dataset.currentUserLevel = '0';
    try {
      const host = draw(timeline());
      expect(
        host.querySelector('.di-taste-legend li[data-series="others"] a'),
      ).toBeNull();
    } finally {
      document.body.removeAttribute('data-current-user-level');
    }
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
    expect(legend).toEqual(['Cirno', 'Others']);
    const pressed = host.querySelector(
      'button.di-pie-tab[aria-pressed="true"]',
    );
    expect(pressed?.textContent).toBe('Character');
  });

  it('describes the year by the kind shown, and by nothing of the other', () => {
    const host = draw(timeline());
    const keys = () =>
      [...host.querySelectorAll('.di-taste-detail-key')].map(
        k => k.textContent,
      );
    const head = () => host.querySelector('.di-taste-detail-part')?.textContent;
    expect(keys()).toEqual([
      '2025',
      'Top copyrights',
      'Up from 2024',
      'Best score',
    ]);
    expect(head()).toBe('202520 uploads · 7 copyright tags');
    expect(host.querySelector('.di-taste-detail')?.textContent).not.toContain(
      'Cirno',
    );

    const tab = [...host.querySelectorAll('button.di-pie-tab')].find(
      b => b.textContent === 'Character',
    ) as HTMLButtonElement;
    tab.click();

    expect(keys()).toEqual(['2025', 'Top characters', 'Best score']);
    expect(head()).toBe('202520 uploads · 2 character tags');
    const detail = host.querySelector('.di-taste-detail')?.textContent;
    expect(detail).toContain('Cirno 1\u00a0(5%)');
    expect(detail).not.toContain('blue archive');
  });

  it('names the tags that rose from the year before, none in the first', () => {
    const host = draw(timeline());
    const parts = () =>
      [...host.querySelectorAll('.di-taste-detail-part')].map(
        part => part.textContent,
      );
    expect(parts()[2]).toBe('Up from 2024blue archive 0%\u00a0→\u00a060%');
    const a = host
      .querySelectorAll('.di-taste-detail-part')[2]
      .querySelector('a');
    expect(decodeURIComponent(a!.href)).toContain(
      'user:some_user blue_archive date:2025-01-01...2026-01-01',
    );

    host.querySelector<HTMLButtonElement>('button.di-taste-year')!.click();

    // The first year has no year before: the part is left out.
    expect(parts().map(text => text?.slice(0, 3))).toEqual([
      '202',
      'Top',
      'Bes',
    ]);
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

  describe('the years compared', () => {
    const toggle = (host: HTMLElement) => {
      const input = host.querySelector<HTMLInputElement>('input.di-switch')!;
      input.click();
      return input;
    };
    const texts = (host: HTMLElement, of: string) =>
      [...host.querySelectorAll(of)].map(e => e.textContent);
    /** Each column's top and height, its segments together. */
    const columns = (host: HTMLElement) =>
      [...host.querySelectorAll('.di-taste-column')].map(g => {
        const rects = [...g.querySelectorAll('.di-taste-seg')];
        const of = (name: string) =>
          rects.map(r => Number(r.getAttribute(name)));
        return [
          Math.round(Math.min(...of('y'))),
          Math.round(of('height').reduce((a, b) => a + b, 0)),
        ];
      });
    const settled = () => new Promise(r => setTimeout(r, 1000));

    it('gives each column the height of its uploads, written on it', async () => {
      const host = draw(timeline());
      expect(columns(host)).toEqual([
        [8, 200],
        [8, 200],
      ]);
      expect(texts(host, '.di-taste-total')).toEqual([]);

      const input = toggle(host);
      // It starts from the full columns.
      expect(columns(host)).toEqual([
        [8, 200],
        [8, 200],
      ]);
      expect(texts(host, '.di-taste-axis')).toEqual([
        '0',
        '5',
        '10',
        '15',
        '20',
        '25',
      ]);
      await settled();
      // 10 and 20 uploads of 25.
      expect(columns(host)).toEqual([
        [128, 80],
        [48, 160],
      ]);
      expect(texts(host, '.di-taste-total')).toEqual(['10', '20']);
      // The shares are still of the year.
      expect(texts(host, '[data-year="2025"] .di-taste-share')).toEqual([
        '60%',
        '20%',
      ]);
      // The same switch, so it keeps the focus.
      expect(host.querySelector('input.di-switch')).toBe(input);

      toggle(host);
      await settled();
      expect(columns(host)).toEqual([
        [8, 200],
        [8, 200],
      ]);
      expect(texts(host, '.di-taste-axis')).toEqual([
        '0%',
        '25%',
        '50%',
        '75%',
        '100%',
      ]);
    });

    it("gives a marked series' uploads of each year, over its segment", () => {
      vi.stubGlobal('matchMedia', (q: string) => ({
        matches: false,
        media: q,
        addEventListener() {},
        removeEventListener() {},
      }));
      const host = draw(timeline());
      const mark = (key: string) =>
        host
          .querySelector(`.di-taste-legend li[data-series="${key}"]`)!
          .dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      const shown = () => texts(host, '.di-taste-marked-count.di-taste-on');
      // With every column full there is nothing to compare.
      mark('1');
      expect(texts(host, '.di-taste-marked-count')).toEqual([]);
      host
        .querySelector('.di-taste-legend')!
        .dispatchEvent(new MouseEvent('mouseleave'));

      toggle(host);
      expect(shown()).toEqual([]);
      // A year without any says so.
      mark('1');
      expect(shown()).toEqual(['0', '12']);
      mark('0');
      expect(shown()).toEqual(['6', '4']);
      mark('others');
      expect(shown()).toEqual(['4', '4']);
      host
        .querySelector('.di-taste-legend')!
        .dispatchEvent(new MouseEvent('mouseleave'));
      expect(shown()).toEqual([]);
      vi.unstubAllGlobals();
    });

    it('stays on over a change of kind, and a year can be chosen', async () => {
      const host = draw(timeline());
      toggle(host);
      [...host.querySelectorAll<HTMLButtonElement>('button.di-pie-tab')]
        .find(b => b.textContent === 'Character')!
        .click();
      expect(
        host.querySelector<HTMLInputElement>('input.di-switch')?.checked,
      ).toBe(true);
      await settled();
      expect(columns(host)).toEqual([
        [128, 80],
        [48, 160],
      ]);
      host
        .querySelector('.di-taste-column')!
        .dispatchEvent(new MouseEvent('click', {bubbles: true}));
      expect(
        host
          .querySelector('.di-taste-column--active')
          ?.getAttribute('data-year'),
      ).toBe('2024');
      expect(host.querySelector('.di-taste-detail-key')?.textContent).toBe(
        '2024',
      );
    });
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

  describe('the legend marks its series', () => {
    const marked = (host: HTMLElement) => ({
      focus: host
        .querySelector('svg')!
        .classList.contains('di-taste-svg--focus'),
      on: [
        ...new Set(
          [...host.querySelectorAll('svg .di-taste-on')].map(e =>
            e.getAttribute('data-series'),
          ),
        ),
      ],
    });
    const item = (host: HTMLElement, key: string) =>
      host.querySelector<HTMLElement>(
        `.di-taste-legend li[data-series="${key}"]`,
      )!;

    afterEach(() => {
      delete (window as {matchMedia?: unknown}).matchMedia;
    });

    it('under a mouse', () => {
      window.matchMedia = ((q: string) => ({
        matches: false,
        media: q,
        addEventListener() {},
        removeEventListener() {},
      })) as unknown as typeof window.matchMedia;
      const host = draw(timeline());
      // blue_archive is series 1: one segment (2025), and its share.
      item(host, '1').dispatchEvent(
        new MouseEvent('mouseover', {bubbles: true}),
      );
      expect(marked(host)).toEqual({focus: true, on: ['1']});
      expect(
        host.querySelectorAll('svg .di-taste-seg.di-taste-on'),
      ).toHaveLength(1);
      item(host, 'others').dispatchEvent(
        new MouseEvent('mouseover', {bubbles: true}),
      );
      expect(marked(host)).toEqual({focus: true, on: ['others']});
      host
        .querySelector('.di-taste-legend')!
        .dispatchEvent(new MouseEvent('mouseleave'));
      expect(marked(host)).toEqual({focus: false, on: []});
    });

    it('on a touch screen: a first tap marks, a second follows the link', () => {
      window.matchMedia = ((q: string) => ({
        matches: q.includes('hover: none'),
        media: q,
        addEventListener() {},
        removeEventListener() {},
      })) as unknown as typeof window.matchMedia;
      const host = draw(timeline());
      const link = item(host, '0').querySelector('a')!;
      const first = new MouseEvent('click', {bubbles: true, cancelable: true});
      link.dispatchEvent(first);
      expect(first.defaultPrevented).toBe(true);
      expect(marked(host)).toEqual({focus: true, on: ['0']});

      const second = new MouseEvent('click', {bubbles: true, cancelable: true});
      link.dispatchEvent(second);
      expect(second.defaultPrevented).toBe(false);
      expect(marked(host)).toEqual({focus: false, on: []});

      // A tap elsewhere clears a mark.
      link.dispatchEvent(
        new MouseEvent('click', {bubbles: true, cancelable: true}),
      );
      document.body.dispatchEvent(new MouseEvent('click', {bubbles: true}));
      expect(marked(host)).toEqual({focus: false, on: []});
    });
  });
});
