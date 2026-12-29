// @vitest-environment jsdom

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';

// CalHeatmap comes from an @require in production, and graph-renderer reads
// it by its global name.
// JSDOM has no such global, so we install a chainable mock that records
// paint/destroy invocations.
class MockCalHeatmap {
  paint = vi.fn(() => Promise.resolve(this));
  destroy = vi.fn();
  on = vi.fn();
}

// settings-popover drags in a lot of unrelated DOM/CSS at module evaluation
// time; renderGraph wires it up via createSettingsPopover. We stub the
// whole module so the smoke test stays focused on the graph plumbing.
vi.mock('../../src/ui/settings-popover', () => ({
  createSettingsPopover: vi.fn(() => ({
    popover: document.createElement('div'),
    close: vi.fn(),
    refresh: vi.fn(),
  })),
  applyPopoverPalette: vi.fn(),
}));
vi.mock('../../src/ui/approval-detail-popover', () => ({
  showApprovalsDetail: vi.fn(),
}));

// JSDOM's window carries `ontouchstart`, so isTouchDevice() reports true and
// the renderer would always wire its tap path. Drive it explicitly instead:
// desktop (false) by default, flipped by the tap-path suite. The two paths
// differ in more than input: hover has a linger→fade dismissal that tap
// does not, so each needs its own coverage.
const {touchMode} = vi.hoisted(() => ({touchMode: {value: false}}));
vi.mock('../../src/ui/two-step-tap', async importActual => {
  const actual =
    await importActual<typeof import('../../src/ui/two-step-tap')>();
  return {...actual, isTouchDevice: () => touchMode.value};
});

// January's popover asks core for last December's total. Held under test
// control so the "lookup still in flight while the user moves on" window
// (the whole point of the generation / dismissal guards) can be opened at
// will.
const {resolvePrevDecemberTotal} = vi.hoisted(() => ({
  resolvePrevDecemberTotal: vi.fn(),
}));
vi.mock('../../src/core/grass-prev-month', () => ({resolvePrevDecemberTotal}));

import {
  GraphRenderer,
  buildGrassUrlBuilder,
  hourlyLevel,
  hourlyRange,
} from '../../src/ui/graph-renderer';
import {SettingsManager} from '../../src/core/settings';
import {hideGrassMonthPopover} from '../../src/ui/grass-month-popover';
import type {DataManager} from '../../src/core/data-manager';
import type {Database} from '../../src/core/database';
import type {MetricData, TargetUser} from '../../src/types';

/** The browser's stored year before the one shown; none unless a test says. */
const storedMonthTotals = vi.fn(async (): Promise<number[] | null> => null);

function makeDataManager(): DataManager {
  return {
    getGrassSettings: vi.fn(async () => null),
    saveGrassSettings: vi.fn(async () => {}),
    storedMonthTotals,
  } as unknown as DataManager;
}

function buildProfileDom(): void {
  document.body.innerHTML = `
    <div id="page">
      <h1>fixture_user</h1>
      <div class="user-statistics">
        <table>
          <tbody><tr><th>Join Date</th><td>2020-01-01</td></tr></tbody>
        </table>
      </div>
    </div>
  `;
}

function installCalHeatmap(): typeof MockCalHeatmap {
  const w = window as unknown as {CalHeatmap?: unknown; cal?: unknown};
  w.CalHeatmap = MockCalHeatmap;
  w.cal = undefined;
  return MockCalHeatmap;
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  vi.clearAllMocks();
  installCalHeatmap();
});

afterEach(() => {
  document.body.innerHTML = '';
  const w = window as unknown as {CalHeatmap?: unknown; cal?: unknown};
  delete w.CalHeatmap;
  delete w.cal;
});

describe('GraphRenderer.injectSkeleton', () => {
  it('returns false when no injection point exists in the DOM', async () => {
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    const result = await gr.injectSkeleton(makeDataManager(), '42');
    expect(result).toBe(false);
  });

  it('returns true and creates #danbooru-grass-container under .user-statistics', async () => {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    const result = await gr.injectSkeleton(makeDataManager(), '42');

    expect(result).toBe(true);
    expect(document.getElementById('danbooru-grass-container')).not.toBeNull();
    expect(document.getElementById('danbooru-grass-wrapper')).not.toBeNull();
    // The CalHeatmap mount point lives inside the container so renderGraph
    // can find it later.
    expect(document.getElementById('cal-heatmap')).not.toBeNull();
  });

  it('is idempotent: second call is a no-op that preserves the container', async () => {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    const dm = makeDataManager();

    await gr.injectSkeleton(dm, '42');
    const firstContainer = document.getElementById('danbooru-grass-container');
    expect(firstContainer).not.toBeNull();

    // Second call: no setup work, it must not even fetch settings again.
    const result = await gr.injectSkeleton(dm, '42');
    expect(result).toBe(true);
    // Same node: re-injection would mint a fresh one.
    expect(document.getElementById('danbooru-grass-container')).toBe(
      firstContainer,
    );
    // The first call hits getGrassSettings once; the second call should
    // bail before reaching it.
    expect(dm.getGrassSettings).toHaveBeenCalledTimes(1);
  });

  it('reads per-user grass settings during the first injection', async () => {
    buildProfileDom();
    const dm = makeDataManager();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(dm, '42');
    expect(dm.getGrassSettings).toHaveBeenCalledWith('42');
  });

  it('creates the global tooltip element', async () => {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
    expect(document.getElementById('danbooru-grass-tooltip')).not.toBeNull();
  });
});

// Danbooru sizes the statistics table's label column as a share of the
// table; inside the flex wrapper the table is narrower, so the column must
// be given the width it had. JSDOM lays nothing out: the widths are fed in
// here, and test/e2e/profile-layout.spec.ts checks the real geometry.
describe('GraphRenderer.injectSkeleton: statistics label column', () => {
  const widths = {stats: 1000, label: 150, wrapper: 1000};
  let resizeCallbacks: Array<() => void> = [];

  function buildStatsDom(labelStyle: string): void {
    document.body.innerHTML = `
      <div id="page">
        <div class="user-statistics">
          <table>
            <tbody>
              <tr><th style="${labelStyle}">Join Date</th><td>2020-01-01</td></tr>
              <tr><th style="${labelStyle}">Commentary Changes</th><td>7</td></tr>
              <tr><td colspan="2">no label here</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function labelWidths(): string[] {
    return Array.from(document.querySelectorAll('th')).map(
      th => (th as HTMLElement).style.width,
    );
  }

  async function inject(): Promise<void> {
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
  }

  beforeEach(() => {
    widths.stats = 1000;
    widths.label = 150;
    widths.wrapper = 1000;
    resizeCallbacks = [];
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        let width = 0;
        if (this.id === 'danbooru-grass-wrapper') width = widths.wrapper;
        else if (this.classList.contains('user-statistics')) {
          width = widths.stats;
        } else if (this.tagName === 'TH') width = widths.label;
        return {width, right: width} as DOMRect;
      },
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(): void {
          resizeCallbacks.push(this.callback);
        }
        disconnect(): void {}
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('gives every label cell the width the column had on the untouched page', async () => {
    buildStatsDom('box-sizing: border-box');
    await inject();
    expect(labelWidths()).toEqual(['150px', '150px']);
    // The row without a label cell is left alone.
    const plain = document.querySelector('td[colspan]') as HTMLElement;
    expect(plain.style.width).toBe('');
  });

  it('takes padding and border off for content-box cells', async () => {
    buildStatsDom(
      'padding: 2px 16px 2px 8px; border: 0 solid; border-left-width: 1px',
    );
    await inject();
    expect(labelWidths()).toEqual(['125px', '125px']);
  });

  it('keeps the same share of the row when the window is resized', async () => {
    buildStatsDom('box-sizing: border-box');
    await inject();
    widths.wrapper = 800;
    resizeCallbacks.forEach(cb => cb());
    expect(labelWidths()).toEqual(['120px', '120px']);
  });

  it('leaves the cells alone when the column has no size to measure', async () => {
    widths.label = 0;
    buildStatsDom('box-sizing: border-box');
    await inject();
    expect(labelWidths()).toEqual(['', '']);
  });

  it('does not measure again when the section is already wrapped', async () => {
    buildStatsDom('box-sizing: border-box');
    await inject();
    // The graph is gone but the wrapper stayed (a re-injection): by now the
    // column's width is the pinned one over a narrower section.
    document.getElementById('danbooru-grass-container')?.remove();
    widths.stats = 500;
    await inject();
    expect(labelWidths()).toEqual(['150px', '150px']);
  });
});

describe('GraphRenderer.renderGraph with mocked CalHeatmap', () => {
  function makeSampleData(): MetricData {
    return {
      daily: {
        '2026-01-01': 3,
        '2026-01-02': 7,
        '2026-01-03': 1,
      },
      hourly: new Array(24).fill(0),
    };
  }

  async function setupRenderer(): Promise<GraphRenderer> {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
    return gr;
  }

  it('returns early without painting when #cal-heatmap is missing (skeleton not yet injected)', async () => {
    // No skeleton: #cal-heatmap absent. The CalHeatmap *instance* is
    // still created (the constructor call sits above the container
    // lookup in renderGraph), but paint() must not fire because the
    // resulting heatmap would have nowhere to mount.
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await expect(
      gr.renderGraph(
        makeSampleData(),
        2026,
        'uploads',
        'fixture_user',
        [2026],
        () => {},
        () => {},
      ),
    ).resolves.toBeUndefined();

    const cal = (window as unknown as {cal?: MockCalHeatmap}).cal;
    expect(cal).toBeInstanceOf(MockCalHeatmap);
    expect(cal!.paint).not.toHaveBeenCalled();
  });

  it('updates the contribution-count header with the formatted total', async () => {
    const gr = await setupRenderer();
    await gr.renderGraph(
      makeSampleData(),
      2026,
      'uploads',
      'fixture_user',
      [2026, 2025],
      () => {},
      () => {},
    );
    const header = document.querySelector('#danbooru-grass-container h2');
    expect(header?.textContent).toContain('11 contributions in ');
  });

  it('gives no count on the first drawing, made before the year is fetched', async () => {
    const gr = await setupRenderer();
    await gr.renderGraph(
      null,
      2026,
      'uploads',
      'fixture_user',
      [2026, 2025],
      () => {},
      () => {},
      true,
    );
    const header = document.querySelector('#danbooru-grass-container h2');
    expect(header?.textContent).toMatch(/^Contributions in /);
    expect(header?.textContent).not.toContain('0 contributions');
  });

  it('renders the year-selector with one option per availableYears entry', async () => {
    const gr = await setupRenderer();
    await gr.renderGraph(
      makeSampleData(),
      2026,
      'uploads',
      'fixture_user',
      [2026, 2025, 2024],
      () => {},
      () => {},
    );
    const select = document.querySelector(
      '#danbooru-grass-container h2 select',
    ) as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(Array.from(select.options).map(o => o.value)).toEqual([
      '2026',
      '2025',
      '2024',
    ]);
    expect(select.value).toBe('2026');
  });

  it('instantiates a CalHeatmap and calls paint() exactly once', async () => {
    const gr = await setupRenderer();
    await gr.renderGraph(
      makeSampleData(),
      2026,
      'uploads',
      'fixture_user',
      [2026],
      () => {},
      () => {},
    );

    const cal = (window as unknown as {cal?: MockCalHeatmap}).cal;
    expect(cal).toBeInstanceOf(MockCalHeatmap);
    expect(cal!.paint).toHaveBeenCalledTimes(1);
  });

  it('destroys the previous window.cal instance before re-painting', async () => {
    const gr = await setupRenderer();
    await gr.renderGraph(
      makeSampleData(),
      2026,
      'uploads',
      'fixture_user',
      [2026],
      () => {},
      () => {},
    );
    const firstCal = (window as unknown as {cal: MockCalHeatmap}).cal;

    await gr.renderGraph(
      makeSampleData(),
      2026,
      'uploads',
      'fixture_user',
      [2026],
      () => {},
      () => {},
    );
    const secondCal = (window as unknown as {cal: MockCalHeatmap}).cal;

    expect(firstCal.destroy).toHaveBeenCalledTimes(1);
    expect(secondCal).not.toBe(firstCal);
    expect(secondCal.paint).toHaveBeenCalledTimes(1);
  });
});

describe('GraphRenderer month popover: late December lookup', () => {
  const POPOVER_ID = '#danbooru-grass-month-popover';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  /** Matches HIDE_GRACE_MS + FADE_MS in grass-month-popover.ts. */
  const DISMISSAL_MS = 400 + 200;

  /** A promise the test resolves by hand, standing in for a slow lookup. */
  function deferred<T>(): {promise: Promise<T>; resolve: (v: T) => void} {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>(r => {
      resolve = r;
    });
    return {promise, resolve};
  }

  /** Drain the microtask queue so a resolved lookup's .then() has run. */
  async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  function headerText(): string | null {
    return (
      document.querySelector(`${POPOVER_ID} .di-gmp-header`)?.textContent ??
      null
    );
  }

  /**
   * Paint a graph, then stand in for the month labels CalHeatmap would have
   * inserted and let the post-paint wiring (300ms) find them.
   */
  async function paintWithLabels(
    daily: Record<string, number>,
  ): Promise<SVGTextElement[]> {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
    await gr.renderGraph(
      {daily, hourly: new Array(24).fill(0)},
      2026,
      'uploads',
      {name: 'fixture_user', id: '42'} as TargetUser,
      [2026],
      () => {},
      () => {},
    );
    // renderGraph resolves before paint()'s .then() runs, and that callback is
    // what schedules the post-paint wiring, so drain microtasks first, or the
    // 300ms timer does not exist yet to be advanced.
    await flush();

    const scroll = document.getElementById('cal-heatmap-scroll')!;
    const labels: SVGTextElement[] = [];
    for (let m = 0; m < 12; m++) {
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('class', 'ch-domain-text');
      scroll.appendChild(label);
      labels.push(label as SVGTextElement);
    }
    vi.advanceTimersByTime(300);
    return labels;
  }

  /** Hover a label and wait out the 200ms dwell that opens the popover. */
  function hover(label: SVGTextElement): void {
    label.dispatchEvent(new MouseEvent('mouseover'));
    vi.advanceTimersByTime(200);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    // 2026 is wholly in the past relative to this clock, so every month gets a
    // complete series no matter when the suite actually runs.
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'));
  });

  afterEach(() => {
    hideGrassMonthPopover();
    vi.useRealTimers();
  });

  it('patches January in place once December resolves', async () => {
    resolvePrevDecemberTotal.mockResolvedValue(4);
    const labels = await paintWithLabels({'2026-01-10': 5});

    hover(labels[0]);
    // Opens with the total only: December is not in the loaded year.
    expect(headerText()).toContain('January 2026');
    expect(document.querySelector(`${POPOVER_ID} .di-gmp-mom`)).toBeNull();

    await flush();

    // 5 vs 4 → +25%. The guards must not block the case they exist for.
    const mom = document.querySelector(`${POPOVER_ID} .di-gmp-mom`);
    expect(mom?.textContent).toContain('25%');
    expect(mom?.textContent).toContain('vs December');
  });

  it('compares with the same month a year before when it is stored', async () => {
    resolvePrevDecemberTotal.mockResolvedValue(4);
    storedMonthTotals.mockResolvedValue([10, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const labels = await paintWithLabels({
      '2026-01-10': 5,
      '2026-02-10': 5,
      '2026-03-10': 9,
    });
    const deltas = () =>
      [...document.querySelectorAll(`${POPOVER_ID} .di-gmp-mom`)].map(
        el => el.textContent,
      );

    hover(labels[2]);
    await flush();
    expect(storedMonthTotals).toHaveBeenLastCalledWith(
      'uploads',
      expect.objectContaining({id: '42'}),
      2025,
    );
    expect(deltas()).toEqual([
      '▲ 80% vs February (5)',
      '▲ 50% vs Mar 2025 (6)',
    ]);
    expect(
      document.querySelectorAll(`${POPOVER_ID} .di-gmp-year-before`),
    ).toHaveLength(2);

    // January waits for two answers and keeps both.
    hover(labels[0]);
    await flush();
    expect(deltas()).toEqual([
      '▲ 25% vs December (4)',
      '▼ 50% vs Jan 2025 (10)',
    ]);

    // Nothing that February to compare with.
    hover(labels[1]);
    await flush();
    expect(deltas()).toEqual(['± 0% vs January (5)']);
    storedMonthTotals.mockResolvedValue(null);
  });

  it('drops the patch when another month has taken over the popover', async () => {
    const december = deferred<number | null>();
    resolvePrevDecemberTotal.mockReturnValue(december.promise);
    const labels = await paintWithLabels({'2026-01-10': 5, '2026-03-10': 9});

    hover(labels[0]);
    expect(headerText()).toContain('January 2026');

    // Pointer moves on before the lookup lands. Re-hovering cancels the
    // pending dismissal, so only the generation guard can catch this.
    labels[0].dispatchEvent(new MouseEvent('mouseout'));
    hover(labels[2]);
    expect(headerText()).toContain('March 2026');

    december.resolve(3);
    await flush();

    // March's popover must not be rewritten with January's numbers, under
    // January's anchor.
    expect(headerText()).toContain('March 2026');
    expect(headerText()).not.toContain('January');
  });

  it('lets a dismissal finish instead of resurrecting the popover', async () => {
    const december = deferred<number | null>();
    resolvePrevDecemberTotal.mockReturnValue(december.promise);
    const labels = await paintWithLabels({'2026-01-10': 5});

    hover(labels[0]);
    expect(document.querySelector(POPOVER_ID)).not.toBeNull();

    // Pointer leaves: linger → fade → removal is now scheduled, and the
    // mouseout that scheduled it will never fire again.
    labels[0].dispatchEvent(new MouseEvent('mouseout'));
    december.resolve(3);
    await flush();

    // Re-showing here would clear those timers and strand the popover open.
    vi.advanceTimersByTime(DISMISSAL_MS);
    expect(document.querySelector(POPOVER_ID)).toBeNull();
  });
});

describe('GraphRenderer month popover: tap path', () => {
  const POPOVER_ID = '#danbooru-grass-month-popover';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  function headerText(): string | null {
    return (
      document.querySelector(`${POPOVER_ID} .di-gmp-header`)?.textContent ??
      null
    );
  }

  function popover(): HTMLElement | null {
    return document.querySelector(POPOVER_ID);
  }

  async function paintWithLabels(
    daily: Record<string, number>,
  ): Promise<SVGTextElement[]> {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
    await gr.renderGraph(
      {daily, hourly: new Array(24).fill(0)},
      2026,
      'uploads',
      {name: 'fixture_user', id: '42'} as TargetUser,
      [2026],
      () => {},
      () => {},
    );
    await flush();

    const scroll = document.getElementById('cal-heatmap-scroll')!;
    const labels: SVGTextElement[] = [];
    for (let m = 0; m < 12; m++) {
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('class', 'ch-domain-text');
      scroll.appendChild(label);
      labels.push(label as SVGTextElement);
    }
    vi.advanceTimersByTime(300);
    return labels;
  }

  /** A real bubbling click, so the document-level outside-tap handler sees it. */
  function tap(el: Element): void {
    el.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  }

  beforeEach(() => {
    touchMode.value = true;
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'));
    resolvePrevDecemberTotal.mockResolvedValue(null);
  });

  afterEach(() => {
    touchMode.value = false;
    hideGrassMonthPopover();
    vi.useRealTimers();
  });

  it('opens on the tapped month', async () => {
    const labels = await paintWithLabels({'2026-03-10': 9});

    tap(labels[2]);

    expect(headerText()).toContain('March 2026');
  });

  it('closes when the same month is tapped again', async () => {
    // No hover to dismiss it on mobile, so the label has to toggle.
    const labels = await paintWithLabels({'2026-03-10': 9});

    tap(labels[2]);
    expect(popover()).not.toBeNull();

    tap(labels[2]);
    expect(popover()).toBeNull();
  });

  it('switches rather than closes when a different month is tapped', async () => {
    const labels = await paintWithLabels({'2026-03-10': 9, '2026-05-04': 3});

    tap(labels[2]);
    tap(labels[4]);

    expect(popover()).not.toBeNull();
    expect(headerText()).toContain('May 2026');
  });

  it('closes on a tap outside the popover', async () => {
    const labels = await paintWithLabels({'2026-03-10': 9});
    tap(labels[2]);

    tap(document.body);

    expect(popover()).toBeNull();
  });

  it('stays open when the popover itself is tapped', async () => {
    // Reading the numbers is a tap too; dismissing then would make the
    // popover unreadable on touch.
    const labels = await paintWithLabels({'2026-03-10': 9});
    tap(labels[2]);

    const inner = document.querySelector(`${POPOVER_ID} .di-gmp-header`)!;
    tap(inner);

    expect(popover()).not.toBeNull();
    expect(headerText()).toContain('March 2026');
  });

  it('drops a late December lookup after another month was tapped', async () => {
    // Same guard as the hover path: the tap path reaches it through the
    // same openMonthPopover, and this pins that it still goes through it.
    let resolveDec!: (v: number | null) => void;
    resolvePrevDecemberTotal.mockReturnValue(
      new Promise<number | null>(r => {
        resolveDec = r;
      }),
    );
    const labels = await paintWithLabels({'2026-01-10': 5, '2026-03-10': 9});

    tap(labels[0]);
    expect(headerText()).toContain('January 2026');

    tap(labels[2]);
    expect(headerText()).toContain('March 2026');

    resolveDec(3);
    await flush();

    expect(headerText()).toContain('March 2026');
    expect(headerText()).not.toContain('January');
  });
});

describe('GraphRenderer: keeps the current month in view (v9.13.1)', () => {
  /** One observer per observed element, as the stub records them. */
  interface FakeObserver {
    target: Element;
    fire: () => void;
    disconnected: boolean;
  }
  let observers: FakeObserver[];

  async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  async function paint(gr: GraphRenderer, year = 2026): Promise<HTMLElement> {
    await gr.renderGraph(
      {daily: {}, hourly: new Array(24).fill(0)},
      year,
      'uploads',
      {name: 'fixture_user', id: '42'} as TargetUser,
      [2025, 2026],
      () => {},
      () => {},
    );
    await flush();
    vi.advanceTimersByTime(300);
    const el = document.getElementById('cal-heatmap-scroll')!;
    // jsdom lays nothing out: give the box a width so it counts as shown.
    Object.defineProperty(el, 'clientWidth', {value: 600, configurable: true});
    return el;
  }

  async function setUp(): Promise<{
    gr: GraphRenderer;
    scroll: HTMLElement;
    align: ReturnType<typeof vi.spyOn>;
  }> {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    const align = vi.spyOn(gr, 'scrollToCurrentMonth');
    await gr.injectSkeleton(makeDataManager(), '42');
    const scroll = await paint(gr);
    return {gr, scroll, align};
  }

  function observerOf(el: Element): FakeObserver {
    const found = observers.filter(o => o.target === el && !o.disconnected);
    expect(found).toHaveLength(1);
    return found[0];
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'));
    // A frame is a 16 ms timer here, so the fake clock drives it.
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) =>
      setTimeout(cb, 16),
    );
    observers = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly mine: FakeObserver[] = [];
        constructor(private readonly callback: () => void) {}
        observe(target: Element): void {
          const o = {target, fire: this.callback, disconnected: false};
          this.mine.push(o);
          observers.push(o);
        }
        disconnect(): void {
          for (const o of this.mine) o.disconnected = true;
        }
      },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Move the wrapper as Profile Customizer does: out of the page into a
   *  detached slot, then the slot into the page, in one task. */
  function moveWrapper(): void {
    const wrapper = document.getElementById('danbooru-grass-wrapper')!;
    const slot = document.createElement('div');
    slot.appendChild(wrapper);
    document.body.appendChild(slot);
  }

  /** Let the MutationObserver's records arrive and its frame run. */
  async function nextFrame(): Promise<void> {
    await flush();
    vi.advanceTimersByTime(20);
  }

  it('aligns again when another script moves the heatmap after paint', async () => {
    const {align} = await setUp();
    expect(align).toHaveBeenCalledTimes(1); // the post-paint alignment

    // No resize reported: a move to a place of the same width.
    moveWrapper();
    await nextFrame();

    expect(align).toHaveBeenCalledTimes(2);
  });

  it('aligns once for a burst of moves', async () => {
    const {align} = await setUp();
    moveWrapper();
    await flush();
    moveWrapper();
    await nextFrame();
    expect(align).toHaveBeenCalledTimes(2);
  });

  it('ignores mutations elsewhere on the page', async () => {
    const {align} = await setUp();
    const other = document.createElement('p');
    document.body.appendChild(other);
    other.remove();
    await nextFrame();
    expect(align).toHaveBeenCalledTimes(1);
  });

  it('aligns again when a layout pass clamps the scroll (v9.13.2)', async () => {
    // Profile Customizer measures its layout by clearing and resetting its
    // margins in one task: the box is wider for a moment, the scroll is
    // clamped to 0, and only a scroll event tells.
    const {scroll, align} = await setUp();
    scroll.dispatchEvent(new Event('scroll'));
    expect(align).toHaveBeenCalledTimes(2);
  });

  it('does not count a vertical wheel over the heatmap as scrolling it', async () => {
    const {scroll, align} = await setUp();
    scroll.dispatchEvent(new WheelEvent('wheel', {deltaY: 120}));
    scroll.dispatchEvent(new Event('scroll'));
    expect(align).toHaveBeenCalledTimes(2);
  });

  it('holds the box at its own width so a passing layout cannot clamp it', async () => {
    const {scroll, align} = await setUp();
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue({
      width: 612.5,
    } as DOMRect);
    // The container is watched too: a real change shows on it even while the
    // held box keeps its width.
    observerOf(scroll.parentElement!).fire();
    expect(scroll.style.maxWidth).toBe('612.5px');
    expect(align).toHaveBeenCalledTimes(2);
  });

  it('keeps holding the width after the user scrolled, without aligning', async () => {
    const {scroll, align} = await setUp();
    scroll.dispatchEvent(new Event('pointerdown'));
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue({
      width: 480,
    } as DOMRect);
    observerOf(scroll).fire();
    expect(scroll.style.maxWidth).toBe('480px');
    expect(align).toHaveBeenCalledTimes(1);
  });

  it('aligns again when the box changes width', async () => {
    const {scroll, align} = await setUp();
    observerOf(scroll).fire();
    expect(align).toHaveBeenCalledTimes(2);
  });

  it('waits while the box is detached or has no width', async () => {
    const {scroll, align} = await setUp();
    const wrapper = document.getElementById('danbooru-grass-wrapper')!;
    wrapper.remove();
    await nextFrame();
    observerOf(scroll).fire();
    expect(align).toHaveBeenCalledTimes(1);

    document.body.appendChild(wrapper);
    Object.defineProperty(scroll, 'clientWidth', {value: 0});
    observerOf(scroll).fire();
    expect(align).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Event]>([
    ['pointerdown', () => new Event('pointerdown')],
    ['mousedown', () => new Event('mousedown')],
    ['touchstart', () => new Event('touchstart')],
    ['keydown', () => new Event('keydown')],
    ['horizontal wheel', () => new WheelEvent('wheel', {deltaX: 40})],
    [
      'Shift + wheel',
      () => new WheelEvent('wheel', {deltaY: 40, shiftKey: true}),
    ],
  ])(
    'leaves the heatmap alone once the user scrolled it (%s)',
    async (_name, make) => {
      const {scroll, align} = await setUp();
      scroll.dispatchEvent(make());
      scroll.dispatchEvent(new Event('scroll'));
      moveWrapper();
      await nextFrame();
      observerOf(scroll).fire();
      expect(align).toHaveBeenCalledTimes(1);
    },
  );

  it('starts afresh on the next render (a new scroll box)', async () => {
    const {gr, scroll, align} = await setUp();
    scroll.dispatchEvent(new WheelEvent('wheel', {deltaX: 40}));

    const next = await paint(gr, 2025);
    expect(next).not.toBe(scroll);
    expect(observers.filter(o => o.target === scroll)[0].disconnected).toBe(
      true,
    );
    align.mockClear();
    observerOf(next).fire();
    expect(align).toHaveBeenCalledTimes(1);
  });

  it('keeps the user’s scroll through a theme repaint', async () => {
    const {scroll, align} = await setUp();
    scroll.dispatchEvent(new WheelEvent('wheel', {deltaX: 40}));

    window.dispatchEvent(new Event('DanbooruInsights:ThemeChanged'));
    await flush();
    vi.advanceTimersByTime(300);
    align.mockClear();
    // Renderers of earlier tests still listen for the theme event and
    // observe the same id, so fire every live observer of the box; only
    // this renderer's alignment is spied on.
    const live = observers.filter(o => o.target === scroll && !o.disconnected);
    expect(live.length).toBeGreaterThan(0);
    for (const o of live) o.fire();

    expect(align).not.toHaveBeenCalled();
  });
});

describe('GraphRenderer.renderError', () => {
  const draw = (gr: GraphRenderer, daily: Record<string, number>) =>
    gr.renderGraph(
      {daily, hourly: []} as unknown as MetricData,
      2024,
      'uploads',
      'fixture_user',
      [2024, 2023],
      () => {},
      () => {},
      true,
    );
  const error = () => document.getElementById('danbooru-grass-error');
  const heading = () =>
    document.querySelector('#danbooru-grass-container h2 span')?.textContent;

  it('leaves the card working, so the next render draws the graph', async () => {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
    await draw(gr, {});
    const onRetry = vi.fn();
    gr.renderError('HTTP <b>500</b>', onRetry);

    const heatmap = document.getElementById('cal-heatmap')!;
    expect(error()?.textContent).toContain('HTTP <b>500</b>');
    expect(heatmap.style.display).toBe('none');
    // Not "0 contributions": the number is not known.
    expect(heading()).toBe('Contributions in ');
    expect(
      document.querySelector('#danbooru-grass-container h2 select'),
    ).not.toBeNull();
    error()!.querySelector('button')!.click();
    expect(onRetry).toHaveBeenCalledTimes(1);

    await draw(gr, {'2024-01-01': 3});
    expect(error()).toBeNull();
    expect(heatmap.isConnected).toBe(true);
    expect(heatmap.style.display).toBe('flex');
    expect(document.getElementById('cal-heatmap-scroll')).not.toBeNull();
    expect(heading()).toBe('3 contributions in ');
  });

  it('shows one message however often the load fails', async () => {
    buildProfileDom();
    const gr = new GraphRenderer(new SettingsManager(), {} as Database);
    await gr.injectSkeleton(makeDataManager(), '42');
    gr.renderError('one', () => {});
    gr.renderError('two', () => {});
    expect(document.querySelectorAll('#danbooru-grass-error')).toHaveLength(1);
    expect(error()?.textContent).toContain('two');
  });
});

describe('hourlyLevel', () => {
  it('gives an hour with anything in it a colour, however busy another is', () => {
    expect(hourlyLevel(1, 100)).toBe(1);
    expect(hourlyLevel(19, 100)).toBe(1);
  });

  it('cuts the busiest hour into quarters', () => {
    expect([25, 26, 50, 51, 75, 76, 100].map(n => hourlyLevel(n, 100))).toEqual(
      [1, 2, 2, 3, 3, 4, 4],
    );
  });

  it('keeps the empty colour for an empty hour', () => {
    expect(hourlyLevel(0, 100)).toBe(0);
    expect(hourlyLevel(0, 0)).toBe(0);
  });
});

describe('buildGrassUrlBuilder', () => {
  it('opens the day of uploads and the day of notes', () => {
    expect(buildGrassUrlBuilder('uploads', 'a_b', 7)('2026-03-04', 2)).toBe(
      '/posts?tags=user:a_b+date:2026-03-04',
    );
    expect(buildGrassUrlBuilder('notes', 'a_b', 7)('2026-03-04', 2)).toBe(
      '/note_versions?search[updater_id]=7&search[created_at]=2026-03-04..2026-03-05',
    );
  });

  it('has no page for a day of approvals: the list opens in the popover', () => {
    expect(buildGrassUrlBuilder('approvals', 'a_b', 7)('2026-03-04', 0)).toBe(
      null,
    );
  });
});

describe('hourlyRange', () => {
  it('names the counts each level is drawn for', () => {
    expect([0, 1, 2, 3, 4].map(l => hourlyRange(l, 890))).toEqual([
      '0',
      '1-222',
      '223-445',
      '446-667',
      '668-890',
    ]);
  });

  it('agrees with hourlyLevel on every count', () => {
    for (const max of [1, 2, 3, 4, 5, 7, 10, 99, 101]) {
      for (let count = 0; count <= max; count++) {
        const range = hourlyRange(hourlyLevel(count, max), max)!;
        const [from, to = from] = range.split('-').map(Number);
        expect(count).toBeGreaterThanOrEqual(from);
        expect(count).toBeLessThanOrEqual(to);
      }
    }
  });

  it('has none for a level that no count reaches', () => {
    expect([1, 2, 3, 4].map(l => hourlyRange(l, 1))).toEqual([
      null,
      null,
      null,
      '1',
    ]);
  });
});
