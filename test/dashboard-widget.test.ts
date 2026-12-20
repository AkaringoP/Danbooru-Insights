// @vitest-environment jsdom
/**
 * The dashboard's widget mounting (v10 stage 1): layout of half / full hosts,
 * locked widgets, mount order, NSFW fan-out and the dashboard's lifetime.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest';
import {
  createWidgetLifetime,
  mountWidgets,
  type WidgetContextBase,
  type WidgetDef,
  widgetsInLayout,
} from '../src/apps/dashboard-widget';

type Ctx = WidgetContextBase;
type Def = WidgetDef<Ctx>;

const noSpan = <T>(_id: string, run: () => T): T => run();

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

    const children = Array.from(parent.children) as HTMLElement[];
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

  it('keeps the phone rule class on the first row only', async () => {
    const {lifetime, ctx, parent} = setup();
    const defs = [def('a', 'half'), def('b', 'half'), def('c', 'half')];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;
    const rows = Array.from(parent.children);
    expect(rows[0].className).toBe('di-widget-row di-summary-grid');
    expect(rows[1].className).toBe('di-widget-row');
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
  it('draws the placeholder instead of mounting under the threshold', async () => {
    const {lifetime, ctx, parent} = setup(42);
    const mount = vi.fn();
    const defs = [
      def('cloud', 'full', mount, {minUploads: 100, message: 'Needs 100.'}),
    ];
    await mountWidgets(parent, defs, ctx, lifetime, noSpan).mounted;
    expect(mount).not.toHaveBeenCalled();
    expect(parent.textContent).toContain('Needs 100.');
    expect(
      parent.firstElementChild?.classList.contains('di-widget-spaced'),
    ).toBe(true);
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
      span,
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
