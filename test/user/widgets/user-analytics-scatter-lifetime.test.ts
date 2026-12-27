// @vitest-environment jsdom

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';

// jsdom reads as a touch device, where drag selection (the `mousemove` /
// `mouseup` listeners) is not wired at all.
vi.mock('../../../src/ui/two-step-tap', async importOriginal => {
  const actual =
    await importOriginal<typeof import('../../../src/ui/two-step-tap')>();
  return {...actual, isTouchDevice: vi.fn(() => false)};
});

import {renderScatterPlot} from '../../../src/apps/user-widgets/scatter-render';
import type {ChartContext} from '../../../src/apps/user-widgets/shared/chart-context';
import type {ScatterDataPoint} from '../../../src/types';

/**
 * A scatter plot listens on `window` / `document` and appends its popover
 * and Y=10 tooltip to `<body>`. The dashboard re-renders on every open, so
 * what a plot holds outside its own subtree has to go when the plot does.
 */
describe('renderScatterPlot — released when it leaves the document', () => {
  const CONTEXT = {
    targetUser: {
      name: 'fixture_user',
      normalizedName: 'fixture_user',
      id: '42',
    },
  } as unknown as ChartContext;
  const POINTS: ScatterDataPoint[] = [
    {id: 1, d: Date.UTC(2024, 0, 1), s: 5, t: 20, r: 'g'},
    {id: 2, d: Date.UTC(2025, 0, 1), s: 9, t: 30, r: 's'},
  ];

  interface Registration {
    target: 'window' | 'document';
    type: string;
    signal: AbortSignal | undefined;
  }
  let registrations: Registration[];

  beforeEach(() => {
    document.body.innerHTML = '';
    registrations = [];
    for (const [name, target] of [
      ['window', window],
      ['document', document],
    ] as const) {
      const original = target.addEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation(
        (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          registrations.push({
            target: name,
            type,
            signal: typeof options === 'object' ? options.signal : undefined,
          });
          original(type, listener, options);
        },
      );
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function mount(): HTMLElement {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderScatterPlot(container, POINTS, CONTEXT, []);
    return container;
  }

  /** The plot's own global listeners (two-step-tap's are released apart). */
  const plotListeners = () =>
    registrations.filter(
      r =>
        (r.target === 'window' &&
          ['mousemove', 'mouseup', 'resize'].includes(r.type)) ||
        (r.target === 'document' && r.type === 'mousedown') ||
        (r.target === 'document' && r.type === 'click' && r.signal),
    );

  it('keeps its global listeners while it is in the document', () => {
    mount();

    window.dispatchEvent(new Event('mousemove'));

    const listeners = plotListeners();
    expect(listeners.map(l => `${l.target}:${l.type}`).sort()).toEqual([
      'document:click',
      'document:mousedown',
      'window:mousemove',
      'window:mouseup',
      'window:resize',
    ]);
    expect(listeners.every(l => l.signal && !l.signal.aborted)).toBe(true);
    expect(document.querySelectorAll('#scatter-popover-ui')).toHaveLength(1);
  });

  it('drops them, and its nodes on <body>, once it has left', () => {
    const container = mount();
    const bodyNodesWithPlot = document.body.children.length;

    // What a dashboard re-render does to the previous open's plot.
    container.remove();
    window.dispatchEvent(new Event('mousemove'));

    const listeners = plotListeners();
    expect(listeners).toHaveLength(5);
    expect(listeners.every(l => l.signal?.aborted)).toBe(true);
    expect(document.querySelectorAll('#scatter-popover-ui')).toHaveLength(0);
    // The container, the popover and the Y=10 tooltip are gone.
    expect(document.body.children.length).toBe(bodyNodesWithPlot - 3);
  });

  it('leaves one popover on <body> after a second open', () => {
    mount().remove();
    mount();

    window.dispatchEvent(new Event('mousemove'));

    expect(document.querySelectorAll('#scatter-popover-ui')).toHaveLength(1);
  });

  it('closes its post list on Escape, before the dashboard hears it', () => {
    mount();
    const list = document.getElementById('scatter-popover-ui')!;
    const dashboard = vi.fn();
    window.addEventListener('keydown', dashboard);
    const press = () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}),
      );

    list.style.display = 'flex';
    press();
    expect(list.style.display).toBe('none');
    expect(dashboard).not.toHaveBeenCalled();
    // With no list open, Escape is the dashboard's.
    press();
    expect(dashboard).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', dashboard);
  });

  it('is not released by an event that arrives before it is attached', () => {
    const container = document.createElement('div');
    renderScatterPlot(container, POINTS, CONTEXT, []);

    window.dispatchEvent(new Event('mousemove'));
    document.body.appendChild(container);
    window.dispatchEvent(new Event('mousemove'));

    expect(plotListeners().every(l => l.signal && !l.signal.aborted)).toBe(
      true,
    );
  });
});

/**
 * The downvote filter waits for the update of the stored posts only while
 * points lack their downvote count. The v10 update (sources, artist tags)
 * finds them all there.
 */
describe('renderScatterPlot — the downvote filter during a backfill', () => {
  const CONTEXT = {
    targetUser: {
      name: 'fixture_user',
      normalizedName: 'fixture_user',
      id: '42',
    },
  } as unknown as ChartContext;
  const buttons = (host: HTMLElement) => [
    ...host.querySelectorAll<HTMLButtonElement>('.di-scatter-downvote-btn'),
  ];
  const draw = (points: ScatterDataPoint[], run: () => Promise<void>) => {
    document.body.innerHTML = '';
    const host = document.createElement('div');
    document.body.appendChild(host);
    renderScatterPlot(host, points, CONTEXT, [], {
      needsBackfill: true,
      runBackfill: run,
    });
    return host;
  };

  it('stays usable when every point has its downvote count', async () => {
    let fail: (e: Error) => void = () => {};
    const host = draw(
      [
        {id: 1, d: Date.UTC(2024, 0, 1), s: 5, t: 20, r: 'g', dn: 0},
        {id: 2, d: Date.UTC(2025, 0, 1), s: 9, t: 30, r: 's', dn: -2},
      ],
      () => new Promise<void>((_, reject) => (fail = reject)),
    );
    expect(buttons(host).length).toBeGreaterThan(0);
    expect(buttons(host).every(b => !b.disabled)).toBe(true);

    // A run that stopped short says so and leaves the filter alone.
    fail(new Error('stopped'));
    await vi.waitFor(() =>
      expect(host.querySelector('.di-scatter-progress')?.textContent).toBe(
        'update failed',
      ),
    );
    expect(buttons(host).every(b => !b.disabled)).toBe(true);
  });

  it('waits while some point has none', () => {
    const host = draw(
      [
        {id: 1, d: Date.UTC(2024, 0, 1), s: 5, t: 20, r: 'g'},
        {id: 2, d: Date.UTC(2025, 0, 1), s: 9, t: 30, r: 's', dn: -2},
      ],
      () => new Promise<void>(() => {}),
    );
    expect(buttons(host).every(b => b.disabled)).toBe(true);
    expect(buttons(host)[0].title).toBe(
      'Waiting for the stored posts to be updated…',
    );
  });
});
