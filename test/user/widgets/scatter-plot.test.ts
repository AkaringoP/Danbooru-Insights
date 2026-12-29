/**
 * @vitest-environment jsdom
 *
 * The scatter plot whole, on a canvas that records what is drawn on it:
 * 660 by 310, so 600 by 200 inside its padding (40 left, 60 top).
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const pointer = vi.hoisted(() => ({touch: false}));
vi.mock('../../../src/ui/two-step-tap', async importOriginal => ({
  ...(await importOriginal<object>()),
  isTouchDevice: () => pointer.touch,
}));

import {renderScatterPlot} from '../../../src/apps/user-widgets/scatter-render';
import type {ScatterPlotOptions} from '../../../src/apps/user-widgets/scatter-state';
import type {ChartContext} from '../../../src/apps/user-widgets/shared/chart-context';
import {RATING_COLORS} from '../../../src/apps/user-widgets/shared/ratings';
import type {LevelChangeEvent} from '../../../src/core/analytics/types';
import type {ScatterDataPoint} from '../../../src/types';
import {deferred} from '../../helpers/deferred';

interface Drawn {
  op: string;
  args: number[];
  text?: string;
  fill: string;
  stroke: string;
  alpha: number;
  dash: number[];
}

/** A 2D context that notes each call with the colours it was made in. */
function recorder() {
  const drawn: Drawn[] = [];
  let dash: number[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
  };
  const note =
    (op: string) =>
    (...args: unknown[]) => {
      const text = typeof args[0] === 'string' ? args.shift() : undefined;
      drawn.push({
        op,
        args: args as number[],
        text: text as string | undefined,
        fill: ctx.fillStyle as string,
        stroke: ctx.strokeStyle as string,
        alpha: ctx.globalAlpha as number,
        dash,
      });
    };
  for (const op of ['fillRect', 'fillText', 'moveTo', 'lineTo', 'stroke']) {
    ctx[op] = note(op);
  }
  for (const op of ['scale', 'beginPath', 'closePath', 'fill', 'save']) {
    ctx[op] = note(op);
  }
  ctx.setLineDash = (d: number[]) => (dash = d);
  // Six pixels a letter: enough to place a label, which is all it is for.
  ctx.measureText = (text: string) => ({width: text.length * 6});
  ctx.restore = () => {
    dash = [];
    ctx.globalAlpha = 1;
  };
  return {ctx, drawn};
}

const at = (y: number, month = 0, day = 1) =>
  new Date(y, month, day, 12).getTime();
const point = (
  id: number,
  d: number,
  s: number,
  more: Partial<ScatterDataPoint> = {},
): ScatterDataPoint => ({id, d, s, t: 20, r: 'g', ...more});

/** Four uploads over two years, one a rating. */
const FOUR = () => [
  point(1, at(2023, 0, 1), 10, {r: 'g', t: 5, dn: 0}),
  point(2, at(2023, 6, 1), 40, {r: 's', t: 15, dn: -1}),
  point(3, at(2024, 0, 1), 25, {r: 'q', t: 30, dn: -3}),
  point(4, at(2024, 11, 31), 58, {r: 'e', t: 44, dn: -11}),
];

describe('the scatter plot', () => {
  let drawn: Drawn[];
  let life: AbortController;

  beforeEach(() => {
    pointer.touch = false;
    vi.useFakeTimers();
    document.body.replaceChildren();
    life = new AbortController();
    const made = recorder();
    drawn = made.drawn;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      made.ctx as never,
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 660,
      bottom: 310,
      width: 660,
      height: 310,
    } as DOMRect);
    vi.stubGlobal('open', vi.fn());
  });
  afterEach(() => {
    life.abort();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function plot(
    points = FOUR(),
    options: ScatterPlotOptions = {},
    {levelChanges = [] as LevelChangeEvent[], joinDate = null as unknown} = {},
  ) {
    const host = document.createElement('div');
    document.body.append(host);
    renderScatterPlot(
      host,
      points,
      {
        targetUser: {name: 'a b', normalizedName: 'a_b', joinDate},
      } as unknown as ChartContext,
      levelChanges,
      {signal: life.signal, ...options},
    );
    vi.advanceTimersByTime(20);
    const canvas = host.querySelector('canvas')!;
    const button = (label: string) =>
      [
        ...host.querySelectorAll<HTMLButtonElement>('button, [role="button"]'),
      ].find(b => b.textContent!.replace('❔', '') === label)!;
    /** What the last pass drew: everything since the background's fill. */
    const last = () => {
      const from = drawn.findLastIndex(
        d => d.op === 'fillRect' && d.args[2] === 660,
      );
      return drawn.slice(from + 1);
    };
    const dots = () => last().filter(d => d.op === 'fillRect');
    const texts = () =>
      last()
        .filter(d => d.op === 'fillText')
        .map(d => d.text);
    const mouse = (
      target: EventTarget,
      type: string,
      x: number,
      y: number,
      init: MouseEventInit = {},
    ) =>
      target.dispatchEvent(
        new MouseEvent(type, {clientX: x, clientY: y, bubbles: true, ...init}),
      );
    /** Drags a box over the plot. */
    const drag = (x1: number, y1: number, x2: number, y2: number) => {
      mouse(canvas, 'mousedown', x1, y1);
      mouse(window, 'mousemove', x2, y2);
      vi.advanceTimersByTime(50);
      const label = host.querySelector<HTMLElement>('.di-scatter-range-label');
      const said = label?.innerHTML;
      mouse(window, 'mouseup', x2, y2);
      return said;
    };
    const count = () =>
      host.querySelector('.di-scatter-count')?.textContent ?? null;
    return {host, canvas, button, dots, texts, last, mouse, drag, count};
  }
  const list = () =>
    document.querySelector<HTMLElement>('body > .di-scatter-popover')!;
  const listed = () =>
    [...list().querySelectorAll<HTMLElement>('.pop-item')].map(
      i => i.dataset.id,
    );

  it('puts each upload at its day and score, in its rating', () => {
    const {dots, texts, count} = plot();
    // The scores' axis: 0 to 60 by 10, 200px high.
    expect(texts().slice(0, 7)).toEqual([
      '0',
      '10',
      '20',
      '30',
      '40',
      '50',
      '60',
    ]);
    expect(texts().slice(7)).toEqual(['2023', '2024']);
    const [first, , , latest] = dots();
    expect(first.args[1]).toBeCloseTo(260 - (10 / 60) * 200 - 1, 3);
    expect(first.args[0]).toBeCloseTo(40 - 1, 0);
    expect(latest.args[0]).toBeCloseTo(640 - 1, 3);
    expect(dots().map(d => d.fill)).toEqual([
      RATING_COLORS.g,
      RATING_COLORS.s,
      RATING_COLORS.q,
      RATING_COLORS.e,
    ]);
    expect(count()).toBe('4 uploads');
  });

  it('draws the empty axes of an account without points', () => {
    const {dots, count} = plot([]);
    expect(dots()).toEqual([]);
    expect(count()).toBe('0 uploads');
  });

  it('writes the last year whole when its middle is at the edge', () => {
    // The uploads end in June 2026: the label, centred on the year, would
    // be cut in half by the canvas's edge.
    const {last} = plot([
      point(1, at(2024, 2, 1), 5),
      point(2, at(2026, 5, 25), 5),
    ]);
    const label = last().find(d => d.op === 'fillText' && d.text === '2026');
    expect(label).toBeDefined();
    // (660 wide; the label is centred on its x, 24 wide by the stand-in.)
    expect(label!.args[0] + 12).toBeLessThanOrEqual(660);
  });

  it('writes the years short where they would run together', () => {
    const {texts} = plot([
      point(1, at(2005), 100),
      point(2, at(2026, 11, 31), 100),
    ]);
    expect(texts()).toContain('05');
    expect(texts()).toContain('26');
    expect(texts()).not.toContain('2005');
  });

  it('marks the day of joining, the promotions and the votes for all', () => {
    const {host} = plot(
      [point(1, at(2020), 5), point(2, at(2024), 5)],
      {},
      {
        joinDate: new Date(2020, 5, 1),
        levelChanges: [
          {
            date: new Date(2022, 2, 3),
            fromLevel: 'Member',
            toLevel: 'Builder',
          } as unknown as LevelChangeEvent,
          {
            date: new Date(2030, 0, 1),
            fromLevel: 'Builder',
            toLevel: 'Approver',
          } as unknown as LevelChangeEvent,
        ],
      },
    );
    const titles = () =>
      [...host.querySelectorAll<HTMLElement>('.di-scatter-overlay-line')].map(
        l => l.title,
      );
    expect(titles()).toEqual([
      '2020-06-01: Joined Danbooru',
      '2022-03-03: Member → Builder',
      'All users could vote since this day.',
    ]);
  });

  describe('its switches', () => {
    it('Tag Count puts the uploads by their general tags', () => {
      const {button, dots, texts, host} = plot();
      button('Tag Count').click();
      expect(dots()[0].args[1]).toBeCloseTo(260 - (5 / 50) * 200 - 1, 3);
      // The line at ten is drawn apart, in red.
      expect(texts().filter(t => t === '10')).toHaveLength(1);
      expect(button('Tag Count').getAttribute('aria-pressed')).toBe('true');
      expect(button('Score').getAttribute('aria-pressed')).toBe('false');
      expect(
        host.querySelector<HTMLElement>('.di-scatter-downvote')!.style.display,
      ).toBe('none');
    });

    it('the ratings keep the ones chosen', () => {
      const {button, dots, count} = plot();
      button('S').click();
      expect(dots().map(d => d.fill)).toEqual([RATING_COLORS.s]);
      expect(count()).toBe('1 of 4 uploads');
      button('E').click();
      expect(count()).toBe('2 of 4 uploads');
    });

    it('the downvotes keep the uploads with more than that many', () => {
      const {button, count} = plot();
      button('>2').click();
      expect(count()).toBe('2 of 4 uploads');
      button('>10').click();
      expect(count()).toBe('1 of 4 uploads');
      button('>10').click();
      expect(count()).toBe('4 uploads');
      button('>2').click();
      button('Tag Count').click();
      expect(count()).toBe('4 uploads');
    });

    it('Median takes the band off and on', () => {
      const month = Array.from({length: 12}, (_, i) =>
        point(i, at(2024, 0, i + 1), i),
      );
      const {button, last} = plot(month);
      const band = () => last().filter(d => d.op === 'fill').length;
      expect(band()).toBe(1);
      button('Median').click();
      expect(band()).toBe(0);
      expect(button('Median').getAttribute('aria-pressed')).toBe('false');
    });
  });

  describe('a year', () => {
    it('zooms in by its label, and out by the button', () => {
      const {host, canvas, mouse, texts, count, button} = plot();
      const hint = () => host.querySelector('.di-scatter-hint')!.textContent;
      expect(hint()).toBe('Drag to list uploads. Click a year to zoom in.');
      mouse(canvas, 'mousemove', 200, 270);
      expect(canvas.style.cursor).toBe('pointer');
      mouse(canvas, 'mousemove', 200, 200);
      expect(canvas.style.cursor).toBe('crosshair');
      mouse(canvas, 'click', 200, 200);
      expect(texts()).toContain('2023');
      mouse(canvas, 'click', 200, 270);
      expect(texts()).toContain('Jan');
      expect(count()).toBe('2 uploads');
      expect(hint()).toBe('Drag to list uploads.');
      // Zoomed in, a click on the months is nothing.
      mouse(canvas, 'mousemove', 200, 270);
      expect(canvas.style.cursor).toBe('crosshair');
      button('<').click();
      expect(texts()).toContain('2023');
      expect(count()).toBe('4 uploads');
    });
  });

  it('names the lines drawn of the days in view', () => {
    const named = (options: Parameters<typeof plot>[2]) =>
      Array.from(
        plot(FOUR(), {}, options).host.querySelectorAll('.di-scatter-line-key'),
        key => key.textContent,
      );
    expect(named({})).toEqual([]);
    const change = (year: number) => ({
      date: new Date(year, 5, 1),
      fromLevel: 'Member',
      toLevel: 'Builder',
    });
    expect(
      named({
        joinDate: new Date(2023, 1, 1).toISOString(),
        levelChanges: [change(2023), change(2024)] as LevelChangeEvent[],
      }),
    ).toEqual(['Joined', 'Level change']);
    // A day before the first upload is out of view, and so is its line.
    expect(named({levelChanges: [change(2020)] as LevelChangeEvent[]})).toEqual(
      [],
    );
  });

  describe('a score on the axis', () => {
    const hit = (host: HTMLElement, v: number) =>
      host.querySelector<HTMLElement>(`[data-threshold="${v}"][role="link"]`)!;

    it('under the mouse draws a line and dims what is below it', () => {
      const {host, dots, last, count} = plot();
      hit(host, 30).dispatchEvent(new MouseEvent('mouseenter'));
      expect(dots().map(d => d.alpha)).toEqual([0.2, 1, 0.2, 1]);
      expect(count()).toBe('2 of 4 uploads');
      expect(last().some(d => d.dash.join() === '4,4')).toBe(true);
      hit(host, 30).dispatchEvent(new MouseEvent('mouseleave'));
      expect(dots().map(d => d.alpha)).toEqual([1, 1, 1, 1]);
      expect(count()).toBe('4 uploads');
    });

    it('opens the search of what is shown', () => {
      const {host, button} = plot();
      button('S').click();
      hit(host, 30).click();
      expect(
        decodeURIComponent(vi.mocked(open).mock.lastCall![0] as string),
      ).toBe('/posts?tags=user:a_b score:>=30 rating:s');
    });

    it('opens on a second tap of a finger, the first marking it', () => {
      pointer.touch = true;
      const {host, dots} = plot();
      hit(host, 30).click();
      expect(open).not.toHaveBeenCalled();
      expect(dots().map(d => d.alpha)).toEqual([0.2, 1, 0.2, 1]);
      hit(host, 30).click();
      expect(open).toHaveBeenCalledTimes(1);
      expect(dots().map(d => d.alpha)).toEqual([1, 1, 1, 1]);
    });
  });

  describe('the line at ten tags', () => {
    const userStats = {gentags_lt_10: 1234, tagcount_lt_10: 5};
    const tenOf = (host: HTMLElement) =>
      host.querySelector<HTMLElement>('.di-scatter-y10-hit')!;
    const note = () =>
      document.querySelector<HTMLElement>('body > .di-scatter-y10-tooltip')!;

    it('marks the uploads under it, and lists them on a click', () => {
      const {host, button, dots} = plot(FOUR(), {userStats});
      expect(tenOf(host).style.display).toBe('none');
      button('Tag Count').click();
      expect(tenOf(host).style.display).toBe('block');
      tenOf(host).dispatchEvent(new MouseEvent('mouseenter'));
      // The marked one is drawn last, larger, the rest dimmed.
      expect(dots().map(d => [d.args[2], d.alpha])).toEqual([
        [2, 0.2],
        [2, 0.2],
        [2, 0.2],
        [4, 1],
      ]);
      tenOf(host).dispatchEvent(new MouseEvent('mouseleave'));
      expect(dots().map(d => d.alpha)).toEqual([1, 1, 1, 1]);
      tenOf(host).click();
      expect(note().style.display).toBe('block');
      const links = [...note().querySelectorAll('a')];
      expect(links.map(a => a.textContent)).toEqual(['1,234 →', '5 →']);
      expect(
        links.map(a => decodeURIComponent(a.getAttribute('href')!)),
      ).toEqual([
        '/posts?tags=user:a_b gentags:<10',
        '/posts?tags=user:a_b tagcount:<10',
      ]);
      note().click();
      expect(note().style.display).toBe('block');
      document.body.click();
      expect(note().style.display).toBe('none');
      expect(dots().map(d => d.alpha)).toEqual([1, 1, 1, 1]);
    });

    it('is about the year opened: its own numbers, its searches with the year', () => {
      const posts = FOUR().map(p => ({...p, tc: p.t + 3}));
      const {host, button, canvas, mouse} = plot(posts, {userStats});
      button('Tag Count').click();
      // 2023: one of its two uploads has 5 general tags, 8 in all.
      mouse(canvas, 'click', 200, 270);
      tenOf(host).click();
      expect(note().textContent).toContain('Uploads with < 10 tags in 2023');
      const links = [...note().querySelectorAll('a')];
      expect(links.map(a => a.textContent)).toEqual(['1 →', '1 →']);
      expect(
        links.map(a => decodeURIComponent(a.getAttribute('href')!)),
      ).toEqual([
        '/posts?tags=user:a_b gentags:<10 date:2023-01-01..2023-12-31',
        '/posts?tags=user:a_b tagcount:<10 date:2023-01-01..2023-12-31',
      ]);
    });

    it('gives no number of all tags when a row of the year has none stored', () => {
      const {host, button, canvas, mouse} = plot(FOUR(), {userStats});
      button('Tag Count').click();
      mouse(canvas, 'click', 200, 270);
      tenOf(host).click();
      expect([...note().querySelectorAll('a')].map(a => a.textContent)).toEqual(
        ['1 →', '\u2014 →'],
      );
    });

    it('holds a keyboard between its links until Escape', () => {
      const {host, button} = plot(FOUR(), {userStats});
      button('Tag Count').click();
      tenOf(host).click();
      const links = [...note().querySelectorAll('a')];
      const press = (key: string, shiftKey = false) =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', {key, shiftKey, bubbles: true}),
        );
      expect(document.activeElement).toBe(links[0]);
      press('Tab');
      expect(document.activeElement).toBe(links[1]);
      press('Tab');
      expect(document.activeElement).toBe(links[0]);
      press('Tab', true);
      expect(document.activeElement).toBe(links[1]);
      press('Escape');
      expect(note().style.display).toBe('none');
      expect(document.activeElement).toBe(tenOf(host));
    });
  });

  describe('a box dragged over it', () => {
    it('says what is in it, and lists it, the highest first', () => {
      const {drag} = plot();
      const said = drag(41, 61, 600, 200);
      expect(said).toMatch(/^2023-01-0\d – 2024-1\d-\d\d<br>/);
      expect(said).toContain('Score: 18 – 60 · 2 uploads');
      expect(list().style.display).toBe('flex');
      expect(listed()).toEqual(['2', '3']);
      expect(list().textContent).toContain('2023-07-01 – 2024-01-01');
      expect(list().textContent).toContain('Score: 25 – 40');
      list().querySelector<HTMLElement>('.pop-item')!.click();
      expect(open).toHaveBeenCalledWith('/posts/2', '_blank');
    });

    it('goes by the filters and the mode shown', () => {
      const {drag, button} = plot();
      button('>2').click();
      expect(drag(40, 60, 640, 260)).toContain('2 uploads');
      expect(listed()).toEqual(['4', '3']);
      button('Tag Count').click();
      expect(drag(40, 60, 640, 260)).toContain('Tags: 0 – 50 · 4 uploads');
      expect(listed()).toEqual(['4', '3', '2', '1']);
      expect(list().textContent).toContain('Tag Count: 5 – 44');
    });

    it('opens nothing for a click, an empty box or another button', () => {
      const {drag, mouse, canvas} = plot();
      const isOpen = () => list().style.display === 'flex';
      drag(100, 100, 102, 102);
      expect(isOpen()).toBe(false);
      drag(60, 62, 100, 80);
      expect(isOpen()).toBe(false);
      mouse(canvas, 'mousedown', 41, 61, {button: 2});
      mouse(window, 'mouseup', 640, 259);
      expect(isOpen()).toBe(false);
      // Begun outside the plot's frame.
      drag(10, 100, 640, 259);
      expect(isOpen()).toBe(false);
    });

    it('is not a click on a year it ends over', () => {
      const {drag, mouse, canvas, texts} = plot();
      drag(60, 100, 200, 270);
      mouse(canvas, 'click', 200, 270);
      expect(texts()).not.toContain('Jan');
    });

    it('a list closes by ×, Escape and a press outside', () => {
      const {drag} = plot();
      const ways = [
        () =>
          list().querySelector<HTMLElement>('.di-scatter-pop-close')!.click(),
        () =>
          window.dispatchEvent(
            new KeyboardEvent('keydown', {key: 'Escape', cancelable: true}),
          ),
        () =>
          document.body.dispatchEvent(
            new MouseEvent('mousedown', {bubbles: true}),
          ),
      ];
      for (const close of ways) {
        drag(40, 60, 640, 260);
        expect(list().style.display).toBe('flex');
        list().firstElementChild!.dispatchEvent(
          new MouseEvent('mousedown', {bubbles: true}),
        );
        expect(list().style.display).toBe('flex');
        close();
        expect(list().style.display).toBe('none');
      }
    });

    it('lists fifty at a time, and says what is gone from Danbooru', () => {
      const many = Array.from({length: 120}, (_, i) =>
        point(i + 1, at(2024, 0, 2), 90 - (i % 50)),
      );
      many[0] = {...many[0], del: true};
      many[1] = {...many[1], ban: true};
      const {drag} = plot([...many, point(999, at(2024, 11, 30), 20)]);
      drag(40, 60, 640, 260);
      const label = () =>
        list().querySelector('.di-scatter-pop-count')!.textContent;
      const more = list().querySelector<HTMLElement>('.di-scatter-pop-more')!;
      expect([listed().length, label()]).toEqual([50, '50 / 121 uploads']);
      expect(
        [...list().querySelectorAll<HTMLElement>('.di-scatter-pop-dot')]
          .map(d => d.title)
          .filter(Boolean)
          .sort(),
      ).toEqual(['Banned', 'Deleted']);
      more.querySelector('button')!.click();
      expect([listed().length, more.style.display]).toEqual([100, 'block']);
      more.querySelector('button')!.click();
      expect([listed().length, label()]).toEqual([121, '121 / 121 uploads']);
      expect(more.style.display).toBe('none');
      expect(new Set(listed()).size).toBe(121);
    });

    it('a finger draws none: it scrolls the page', () => {
      pointer.touch = true;
      const {drag} = plot();
      drag(40, 60, 640, 260);
      expect(list().style.display).not.toBe('flex');
    });
  });

  describe('while the stored posts are updated', () => {
    /** Rows from before the downvotes were stored. */
    const old = () => FOUR().map(p => ({...p, dn: undefined}));

    it('the downvotes wait for it, then count the new rows', async () => {
      const update = deferred<void>();
      let progress = (_: number, __: number) => {};
      const {host, button, count} = plot(old(), {
        needsBackfill: true,
        runBackfill: onProgress => {
          progress = onProgress;
          return update.promise;
        },
        refreshScatterData: async () => [...FOUR(), point(5, at(2024), 1)],
      });
      expect(button('>2').disabled).toBe(true);
      expect(host.textContent).toContain('updating…');
      progress(1, 4);
      expect(host.textContent).toContain('25%');
      update.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(host.textContent).not.toContain('25%');
      expect(count()).toBe('5 uploads');
      button('>2').click();
      expect(count()).toBe('2 of 5 uploads');
    });

    it('rows that hold the downvotes need no wait', () => {
      const {button} = plot(FOUR(), {
        needsBackfill: true,
        runBackfill: () => new Promise(() => {}),
      });
      expect(button('>2').disabled).toBe(false);
    });

    it('says so when it stopped short', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const {host, button, count} = plot(old(), {
        needsBackfill: true,
        runBackfill: async () => {
          throw new Error('stopped');
        },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(host.textContent).toContain('update failed');
      expect(button('>2').disabled).toBe(true);
      expect(button('>2').title).toContain('unavailable');
      expect(count()).toBe('4 uploads');
    });

    it('keeps the points when the new rows do not come', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const {count} = plot(old(), {
        needsBackfill: true,
        runBackfill: async () => {},
        refreshScatterData: async () => {
          throw new Error('closed');
        },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(count()).toBe('4 uploads');
    });
  });
});
