// @vitest-environment jsdom
/**
 * The dashboard's widget mounting (v10 stages 1 and 3): layout of half / full
 * hosts, locked widgets, mount order, NSFW fan-out, the dashboard's and each
 * widget's lifetime, and a new list of widgets on the open dashboard.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest';
import {
  createWidgetLifetime,
  mountWidgets,
  type WidgetContextBase,
  type WidgetDef,
  sameWidgets,
  widgetsInLayout,
} from '../../../src/apps/dashboard-widget';

type Ctx = WidgetContextBase;
type Def = WidgetDef<Ctx>;

const noSpan = {span: <T>(_id: string, run: () => T): T => run()};

/** The list the widgets are drawn in. */
const listOf = (parent: HTMLElement) => parent.firstElementChild as HTMLElement;

function def(
  id: string,
  width: 'full' | 'half',
  mount: Def['mount'] = host => {
    host.textContent = id;
  },
  lock?: Def['lock'],
): Def {
  return {id, title: id, icon: '•', width, mount, lock};
}

function setup(totalUploads = 1000) {
  const lifetime = createWidgetLifetime();
  const ctx: Ctx = {
    signal: lifetime.signal,
    listen: lifetime.listen,
    totalUploads,
  };
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  return {lifetime, ctx, parent};
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('mountWidgets — layout', () => {
  it('pairs consecutive half widgets in a row and gives a full one a block', async () => {
    const {lifetime, ctx, parent} = setup();
    const defs = [
      def('a', 'full'),
      def('b', 'half'),
      def('c', 'half'),
      def('d', 'half'),
      def('e', 'full'),
      def('f', 'half'),
    ];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;

    const children = Array.from(listOf(parent).children) as HTMLElement[];
    expect(children.map(c => c.textContent)).toEqual([
      'a',
      'bc',
      'd',
      'e',
      'f',
    ]);
    // b + c share a grid row; d has no partner before the full e, so it
    // takes a row alone (the grid stretches it).
    expect(children[1].classList.contains('di-widget-row')).toBe(true);
    expect(children[1].children).toHaveLength(2);
    expect(children[2].classList.contains('di-widget-row')).toBe(true);
    expect(children[2].children).toHaveLength(1);
    expect(children[4].classList.contains('di-widget-row')).toBe(true);
    expect(children[0].classList.contains('di-widget-row')).toBe(false);
  });

  it('gives every half row the same class', async () => {
    const {lifetime, ctx, parent} = setup();
    const defs = [def('a', 'half'), def('b', 'half'), def('c', 'half')];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;
    const rows = Array.from(listOf(parent).children);
    expect(rows[0].className).toBe('di-widget-row');
    expect(rows[1].className).toBe('di-widget-row');
  });
});

describe('sameWidgets', () => {
  const a = {id: 'a'};
  const b = {id: 'b'};
  it('is true for the same ids in the same order', () => {
    expect(sameWidgets([a, b], [{id: 'a'}, {id: 'b'}])).toBe(true);
    expect(sameWidgets([], [])).toBe(true);
  });
  it('is false for another order, a widget more or less', () => {
    expect(sameWidgets([a, b], [b, a])).toBe(false);
    expect(sameWidgets([a, b], [a])).toBe(false);
    expect(sameWidgets([a], [a, b])).toBe(false);
  });
});

describe('widgetsInLayout', () => {
  it('orders the widgets as the layout does and leaves out the hidden ones', () => {
    const defs = [def('a', 'full'), def('b', 'half'), def('c', 'half')];
    const picked = widgetsInLayout(defs, {
      order: ['c', 'a', 'b'],
      hidden: new Set(['a']),
    });
    expect(picked.map(d => d.id)).toEqual(['c', 'b']);
  });

  it('leaves out an id the layout does not list or the code does not have', () => {
    const defs = [def('a', 'full'), def('b', 'half')];
    const picked = widgetsInLayout(defs, {
      order: ['gone', 'b'],
      hidden: new Set(),
    });
    expect(picked.map(d => d.id)).toEqual(['b']);
  });
});

describe('mountWidgets — locked widgets', () => {
  it('does not draw a widget under its threshold', async () => {
    const {lifetime, ctx, parent} = setup(42);
    const mount = vi.fn();
    const defs = [
      def('a', 'half'),
      def('cloud', 'full', mount, {minUploads: 100, message: 'Needs 100.'}),
      def('b', 'half'),
    ];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;
    expect(mount).not.toHaveBeenCalled();
    expect(parent.textContent).not.toContain('Needs 100.');
    // The halves around it share a row, as if it were not listed.
    expect(listOf(parent).children).toHaveLength(1);
    expect(listOf(parent).textContent).toBe('ab');
  });

  it('mounts at the threshold', async () => {
    const {lifetime, ctx, parent} = setup(100);
    const mount = vi.fn();
    const defs = [
      def('cloud', 'full', mount, {minUploads: 100, message: 'Needs 100.'}),
    ];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;
    expect(mount).toHaveBeenCalledTimes(1);
  });
});

describe('mountWidgets — order', () => {
  it('mounts synchronous widgets before returning, then waits for each async one', async () => {
    const {lifetime, ctx, parent} = setup();
    const seen: string[] = [];
    let release: () => void = () => {};
    const defs = [
      def('a', 'full', () => {
        seen.push('a');
      }),
      def('b', 'full', async () => {
        seen.push('b');
        await new Promise<void>(resolve => {
          release = resolve;
        });
        seen.push('b done');
      }),
      def('c', 'full', () => {
        seen.push('c');
      }),
    ];
    const {mounted} = mountWidgets(parent, defs, ctx, lifetime, noSpan);
    expect(seen).toEqual(['a', 'b']);
    release();
    await mounted;
    expect(seen).toEqual(['a', 'b', 'b done', 'c']);
  });

  it('wraps every mount in the span, by id', async () => {
    const {lifetime, ctx, parent} = setup();
    const ids: string[] = [];
    const span = <T>(id: string, run: () => T): T => {
      ids.push(id);
      return run();
    };
    await mountWidgets(
      parent,
      [def('a', 'full'), def('b', 'half')],
      ctx,
      lifetime,
      {span},
    ).mounted;
    expect(ids).toEqual(['a', 'b']);
  });
});

describe('mountWidgets — NSFW and lifetime', () => {
  it('passes an NSFW change to every mounted widget, in order', async () => {
    const {lifetime, ctx, parent} = setup();
    const seen: string[] = [];
    const defs = [
      def('a', 'full', () => ({
        onNsfwChange: (on: boolean) => {
          seen.push(`a:${on}`);
        },
      })),
      def('b', 'full'),
      def('c', 'full', async () => ({
        onNsfwChange: async (on: boolean) => {
          seen.push(`c:${on}`);
        },
      })),
    ];
    const {dashboard, mounted} = mountWidgets(
      parent,
      defs,
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    await dashboard.applyNsfw(true);
    expect(seen).toEqual(['a:true', 'c:true']);
  });

  it('destroy removes the listeners taken through the context', async () => {
    const {lifetime, ctx, parent} = setup();
    const heard = vi.fn();
    const defs = [
      def('a', 'full', (_host, c) => {
        c.listen(window, 'di-test-event', heard);
      }),
    ];
    const {dashboard, mounted} = mountWidgets(
      parent,
      defs,
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    window.dispatchEvent(new Event('di-test-event'));
    dashboard.destroy();
    window.dispatchEvent(new Event('di-test-event'));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ctx.signal.aborted).toBe(true);
  });

  it('destroy calls each handle once and stops the mounts still to come', async () => {
    const {lifetime, ctx, parent} = setup();
    const destroyA = vi.fn();
    const mountC = vi.fn();
    let release: () => void = () => {};
    const defs = [
      def('a', 'full', () => ({destroy: destroyA})),
      def(
        'b',
        'full',
        () =>
          new Promise<void>(resolve => {
            release = resolve;
          }),
      ),
      def('c', 'full', mountC),
    ];
    const {dashboard, mounted} = mountWidgets(
      parent,
      defs,
      ctx,
      lifetime,
      noSpan,
    );
    dashboard.destroy();
    dashboard.destroy();
    release();
    await mounted;
    expect(destroyA).toHaveBeenCalledTimes(1);
    expect(mountC).not.toHaveBeenCalled();
  });
});

describe("mountWidgets — each widget's lifetime", () => {
  it('gives each widget a signal of its own, ended with the dashboard', async () => {
    const {lifetime, ctx, parent} = setup();
    const signals: AbortSignal[] = [];
    const defs = ['a', 'b'].map(id =>
      def(id, 'full', (_host, c) => {
        signals.push(c.signal);
      }),
    );
    const {dashboard, mounted} = mountWidgets(
      parent,
      defs,
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals[0]).not.toBe(ctx.signal);
    dashboard.destroy();
    expect(signals.every(s => s.aborted)).toBe(true);
  });

  it('keeps what the caller adds to the parent after the widgets', async () => {
    const {lifetime, ctx, parent} = setup();
    const {dashboard, mounted} = mountWidgets(
      parent,
      [def('a', 'full')],
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    parent.insertAdjacentHTML('beforeend', '<p>footer</p>');
    await dashboard.setWidgets([def('b', 'full'), def('a', 'full')]);
    expect(parent.lastElementChild?.textContent).toBe('footer');
    expect(listOf(parent).textContent).toBe('ba');
  });
});

describe('mountWidgets — setWidgets', () => {
  it('releases a widget no longer listed and removes its cell', async () => {
    const {lifetime, ctx, parent} = setup();
    const destroyB = vi.fn();
    const heard = vi.fn();
    let bSignal: AbortSignal | undefined;
    const a = def('a', 'half');
    const b = def('b', 'half', (host, c) => {
      host.textContent = 'b';
      bSignal = c.signal;
      c.listen(window, 'di-test-event', heard);
      return {destroy: destroyB};
    });
    const {dashboard, mounted} = mountWidgets(
      parent,
      [a, b],
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    await dashboard.setWidgets([a]);
    window.dispatchEvent(new Event('di-test-event'));
    expect(destroyB).toHaveBeenCalledTimes(1);
    expect(heard).not.toHaveBeenCalled();
    expect(bSignal?.aborted).toBe(true);
    expect(ctx.signal.aborted).toBe(false);
    expect(listOf(parent).textContent).toBe('a');
  });

  it('moves the widgets it keeps without mounting them again', async () => {
    const {lifetime, ctx, parent} = setup();
    const mountA = vi.fn((host: HTMLElement) => {
      host.textContent = 'a';
    });
    const a = def('a', 'half', mountA);
    const b = def('b', 'full');
    const c = def('c', 'half');
    const {dashboard, mounted} = mountWidgets(
      parent,
      [a, b, c],
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    const hostA = listOf(parent).firstElementChild?.firstElementChild;
    await dashboard.setWidgets([b, a, c]);
    expect(mountA).toHaveBeenCalledTimes(1);
    const blocks = Array.from(listOf(parent).children);
    expect(blocks.map(x => x.textContent)).toEqual(['b', 'ac']);
    // a and c now share a row.
    expect(blocks[1].className).toBe('di-widget-row');
    expect(blocks[1].firstElementChild).toBe(hostA);
  });

  it('prepares a widget shown later before mounting it, in its place', async () => {
    const {lifetime, ctx, parent} = setup();
    const seen: string[] = [];
    const a = def('a', 'full');
    const b = def('b', 'full', host => {
      seen.push('mount b');
      host.textContent = 'b';
    });
    const {dashboard, mounted} = mountWidgets(parent, [a], ctx, lifetime, {
      ...noSpan,
      prepare: async d => {
        seen.push(`prepare ${d.id}`);
      },
    });
    await mounted;
    await dashboard.setWidgets([b, a]);
    expect(seen).toEqual(['prepare b', 'mount b']);
    expect(listOf(parent).textContent).toBe('ba');
  });

  it('logs a widget whose preparing failed and does not mount it', async () => {
    const {lifetime, ctx, parent} = setup();
    const mountB = vi.fn();
    const {dashboard, mounted} = mountWidgets(
      parent,
      [def('a', 'full')],
      ctx,
      lifetime,
      {
        ...noSpan,
        prepare: () => Promise.reject(new Error('load failed')),
      },
    );
    await mounted;
    await dashboard.setWidgets([def('a', 'full'), def('b', 'full', mountB)]);
    expect(mountB).not.toHaveBeenCalled();
  });

  it('waits for the first mounts before it changes anything', async () => {
    const {lifetime, ctx, parent} = setup();
    let release: () => void = () => {};
    const seen: string[] = [];
    const a = def(
      'a',
      'full',
      () =>
        new Promise<{destroy: () => void}>(resolve => {
          release = () => resolve({destroy: () => seen.push('destroy a')});
        }),
    );
    const {dashboard, mounted} = mountWidgets(
      parent,
      [a],
      ctx,
      lifetime,
      noSpan,
    );
    const changed = dashboard.setWidgets([]);
    release();
    await mounted;
    await changed;
    expect(seen).toEqual(['destroy a']);
  });

  it('does not draw a locked widget it is given', async () => {
    const {lifetime, ctx, parent} = setup(42);
    const mount = vi.fn();
    const {dashboard, mounted} = mountWidgets(
      parent,
      [def('a', 'full')],
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    await dashboard.setWidgets([
      def('a', 'full'),
      def('cloud', 'full', mount, {minUploads: 100, message: 'Needs 100.'}),
    ]);
    expect(mount).not.toHaveBeenCalled();
    expect(listOf(parent).children).toHaveLength(1);
  });

  it('does nothing once the dashboard is destroyed', async () => {
    const {lifetime, ctx, parent} = setup();
    const mountB = vi.fn();
    const {dashboard, mounted} = mountWidgets(
      parent,
      [def('a', 'full')],
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    dashboard.destroy();
    await dashboard.setWidgets([def('b', 'full', mountB)]);
    expect(mountB).not.toHaveBeenCalled();
  });
});

describe('mountWidgets — a widget that fails', () => {
  const retryIn = (parent: HTMLElement) =>
    parent.querySelector<HTMLButtonElement>('.di-load-failed-retry')!;
  const settle = () => new Promise(r => setTimeout(r, 0));

  it('says so in its own place, and Try again draws it afresh', async () => {
    const {lifetime, ctx, parent} = setup();
    const heard = vi.fn();
    let tries = 0;
    const defs = [
      def('a', 'full', async (host, c) => {
        host.append('half drawn');
        c.listen(window, 'di-test', heard);
        if (++tries === 1) throw new Error('boom');
        host.textContent = 'whole';
      }),
      def('b', 'full'),
    ];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;
    const [a, b] = Array.from(listOf(parent).children);
    expect(a.textContent).toBe('Could not load a.Try again');
    expect(b.textContent).toBe('b');
    // The failed mount no longer listens.
    window.dispatchEvent(new Event('di-test'));
    expect(heard).not.toHaveBeenCalled();

    retryIn(parent).click();
    await settle();
    expect(a.textContent).toBe('whole');
    window.dispatchEvent(new Event('di-test'));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('asks again for what a widget shown later could not load', async () => {
    const {lifetime, ctx, parent} = setup();
    const prepare = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const a = def('a', 'full');
    const b = def('b', 'full');
    const {dashboard} = mountWidgets(parent, [a], ctx, lifetime, {
      ...noSpan,
      prepare,
    });
    await dashboard.setWidgets([a, b]);
    expect(listOf(parent).children[1].textContent).toContain(
      'Could not load b.',
    );
    retryIn(parent).click();
    await settle();
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(listOf(parent).children[1].textContent).toBe('b');
  });

  it('does nothing when tried again after the dashboard is gone', async () => {
    const {lifetime, ctx, parent} = setup();
    const mount = vi.fn(() => {
      throw new Error('boom');
    });
    const {dashboard, mounted} = mountWidgets(
      parent,
      [def('a', 'full', mount)],
      ctx,
      lifetime,
      noSpan,
    );
    await mounted;
    dashboard.destroy();
    retryIn(parent)?.click();
    await settle();
    expect(mount).toHaveBeenCalledTimes(1);
  });
});
