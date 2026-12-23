/**
 * Dashboard widgets as declared parts (v10 stage 1).
 *
 * A dashboard is an ordered list of {@link WidgetDef}s. Each one says how wide
 * it is, when it is locked, and how to draw itself into a host element; the
 * dashboard lays the hosts out, mounts the widgets in order and keeps their
 * handles, so it can pass on an NSFW change and release every listener a
 * widget took when the dashboard goes away ({@link mountWidgets}).
 *
 * Nothing here knows about a particular dashboard: the user dashboard's list
 * is in `user-widgets/registry.ts`, and its context type there too.
 */
import {createLogger} from '../core/logger';
import {loadFailedView} from '../ui/load-failed';

const log = createLogger('Dashboard');

/** How much of a dashboard row a widget takes on a wide screen. */
type WidgetWidth = 'full' | 'half';

/**
 * What every widget context carries: the dashboard's lifetime and the size of
 * the account it shows (for {@link WidgetLock}).
 */
export interface WidgetContextBase {
  /** Aborted when the dashboard is destroyed (the next open). */
  readonly signal: AbortSignal;
  /**
   * `target.addEventListener(type, handler)` until the dashboard is
   * destroyed. Use it for every listener on `window`, `document` or
   * anything else that outlives the widget's own nodes.
   */
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
  /** The account's upload count, as the pre-check had it. */
  readonly totalUploads: number;
}

/** A widget that is not drawn below a number of uploads. */
interface WidgetLock {
  minUploads: number;
  /** Why, in a sentence: the layout editor shows it beside the widget. */
  message: string;
}

/** What a mounted widget gives back to the dashboard. */
interface WidgetHandle {
  /** The viewer switched NSFW on or off. */
  onNsfwChange?(enabled: boolean): void | Promise<void>;
  /**
   * Releases what {@link WidgetContextBase.listen} does not cover. Most
   * widgets need none.
   */
  destroy?(): void;
}

export interface WidgetDef<C extends WidgetContextBase> {
  /** Stable id: the key a saved layout will use (stage 3). */
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly width: WidgetWidth;
  readonly lock?: WidgetLock;
  /**
   * Draws the widget into `host`. A half-width widget's host is its grid
   * cell, which the widget styles as its card; a full-width widget's host is
   * a plain block in the dashboard's flow. Returns its handle, or nothing
   * when it has no NSFW behaviour and nothing to release.
   */
  mount(
    host: HTMLElement,
    ctx: C,
  ): WidgetHandle | void | Promise<WidgetHandle | void>;
}

/** A dashboard's mounted widgets. */
export interface MountedDashboard<
  C extends WidgetContextBase,
  D extends WidgetDef<C> = WidgetDef<C>,
> {
  /** Passes an NSFW change to every mounted widget, in order. */
  applyNsfw(enabled: boolean): Promise<void>;
  /**
   * Shows `defs`, in this order (locked ones are not drawn): a widget no
   * longer listed is released and its cell removed, a widget not shown yet
   * is prepared and mounted in its place, and the others are moved, not
   * redrawn. Resolves once the new widgets are mounted.
   */
  setWidgets(defs: readonly D[]): Promise<void>;
  /** Releases every widget and every listener taken through the context. */
  destroy(): void;
}

/** The lifetime half of a widget context: one AbortController. */
export interface WidgetLifetime {
  readonly signal: AbortSignal;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
  /** Aborts the signal: every listener taken through `listen` goes. */
  end(): void;
}

export function createWidgetLifetime(): WidgetLifetime {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    listen(target, type, handler) {
      target.addEventListener(type, handler, {signal: controller.signal});
    },
    end() {
      controller.abort();
    },
  };
}

/**
 * The grid two half-width widgets share (`.di-widget-row`). The rows stay
 * separate grids rather than one for the whole dashboard: in one grid the
 * vertical margins between blocks would stop collapsing, and `auto-fit`
 * would give a wide screen three columns.
 */
function createHalfRow(): HTMLElement {
  const row = document.createElement('div');
  // Every row goes to one column at 768px and below (styles.ts), wherever
  // the layout puts it, and below two 300px cards anyway.
  row.className = 'di-widget-row';
  return row;
}

/**
 * Puts `entries`' hosts into `list`, in order, replacing what it held:
 * consecutive half-width widgets share a row two at a time (a half without a
 * partner fills its row), a full-width widget gets a block of its own. Hosts
 * already in the document are moved, not redrawn.
 */
function arrangeHosts(
  list: HTMLElement,
  entries: ReadonlyArray<{width: WidgetWidth; host: HTMLElement}>,
): void {
  const blocks: HTMLElement[] = [];
  let row: HTMLElement | null = null;
  let inRow = 0;
  for (const {width, host} of entries) {
    if (width === 'half') {
      if (!row || inRow === 2) {
        row = createHalfRow();
        inRow = 0;
        blocks.push(row);
      }
      row.appendChild(host);
      inRow++;
    } else {
      row = null;
      blocks.push(host);
    }
  }
  list.replaceChildren(...blocks);
}

/**
 * `defs` in a layout's order (`core/dashboard-layout.ts`), without the ones
 * it hides. An id the layout does not list is left out.
 */
export function widgetsInLayout<D extends {readonly id: string}>(
  defs: readonly D[],
  layout: {
    readonly order: readonly string[];
    readonly hidden: ReadonlySet<string>;
  },
): D[] {
  const byId = new Map(defs.map(d => [d.id, d]));
  return layout.order.flatMap(id => {
    const def = byId.get(id);
    return def && !layout.hidden.has(id) ? [def] : [];
  });
}

/** Whether two widget lists hold the same widgets in the same order. */
export function sameWidgets(
  a: readonly {readonly id: string}[],
  b: readonly {readonly id: string}[],
): boolean {
  return a.length === b.length && a.every((def, i) => def.id === b[i].id);
}

/** Whether `def` is locked for this account (it is then not drawn). */
export function isWidgetLocked<C extends WidgetContextBase>(
  def: WidgetDef<C>,
  totalUploads: number,
): boolean {
  return def.lock !== undefined && totalUploads < def.lock.minUploads;
}

/** One widget on the dashboard. */
interface WidgetEntry<D> {
  readonly def: D;
  readonly host: HTMLElement;
  /**
   * The widget's own lifetime, ended when it is hidden or the dashboard
   * goes; a new one for a mount tried again.
   */
  life: WidgetLifetime;
  handle?: WidgetHandle;
  /** Hidden since it was added; a mount still running drops its handle. */
  removed: boolean;
}

/** Options of {@link mountWidgets}. */
export interface MountWidgetsOptions<D> {
  /** Wraps each mount (the app's `dbi:render:widget:<id>` perf span). */
  span: <T>(id: string, run: () => T) => T;
  /**
   * Called before a widget shown later ({@link MountedDashboard.setWidgets})
   * mounts: the app loads what it needs. A rejection is logged and the
   * widget says it could not load, with a button that tries again.
   */
  prepare?: (def: D) => Promise<void>;
}

/**
 * Lays out and mounts `defs` into `parent`, one after another (a mount that
 * returns a promise is waited for before the next starts). A locked widget
 * is not drawn. The widgets go in a list of their own, so whatever the
 * caller adds to `parent` after them stays after them.
 *
 * Each widget gets the context with a lifetime of its own (`signal`,
 * `listen`), ended when it is hidden or when the dashboard is destroyed.
 *
 * The returned dashboard can be told about NSFW changes and given a new list
 * of widgets before every widget is mounted: each operation waits for the
 * ones before it.
 *
 * A mount that throws is logged (`Widget <id> failed to mount`), its place
 * says so with a button that tries again, and the rest go on. A mount that returns no promise is not awaited, so widgets drawn
 * synchronously are drawn in one task, as they always were.
 */
export function mountWidgets<
  C extends WidgetContextBase,
  D extends WidgetDef<C> = WidgetDef<C>,
>(
  parent: HTMLElement,
  defs: readonly D[],
  ctx: C,
  lifetime: WidgetLifetime,
  options: MountWidgetsOptions<D>,
): {dashboard: MountedDashboard<C, D>; mounted: Promise<void>} {
  const list = document.createElement('div');
  list.className = 'di-widget-list';
  parent.appendChild(list);
  let entries: Array<WidgetEntry<D>> = [];
  let destroyed = false;
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (op: () => Promise<void>): Promise<void> => {
    queue = queue.then(op);
    return queue;
  };

  const newLife = (): WidgetLifetime => {
    const life = createWidgetLifetime();
    lifetime.signal.addEventListener('abort', () => life.end(), {once: true});
    return life;
  };
  const newEntry = (def: D): WidgetEntry<D> => {
    const host = document.createElement('div');
    // Names the widget in the DOM, for tests and the editor's previews.
    host.dataset.widget = def.id;
    return {def, host, life: newLife(), removed: false};
  };
  const drawn = (list: readonly D[]) =>
    list.filter(def => !isWidgetLocked(def, ctx.totalUploads));

  /**
   * Puts "Could not load <title>. [Try again]" in a widget's place. Trying
   * again starts from an empty host and a lifetime of its own, so what the
   * failed mount had begun to listen to is let go.
   */
  const showFailure = (
    entry: WidgetEntry<D>,
    again: () => Promise<void> | undefined,
  ): void => {
    if (entry.removed || destroyed) return;
    entry.life.end();
    const retry = () => {
      void enqueue(async () => {
        if (entry.removed || destroyed) return;
        entry.life = newLife();
        entry.host.replaceChildren();
        await again();
      });
    };
    const card = document.createElement('div');
    card.className = 'di-card';
    card.append(loadFailedView(entry.def.title, retry, null));
    entry.host.replaceChildren(card);
  };

  /**
   * Mounts one widget. A mount that returns no promise is done when this
   * returns (nothing to await), so synchronous widgets are drawn in one task.
   */
  const mountOne = (entry: WidgetEntry<D>): Promise<void> | undefined => {
    const widgetCtx = {
      ...ctx,
      signal: entry.life.signal,
      listen: entry.life.listen,
    };
    const keep = (handle: WidgetHandle | void) => {
      if (!handle) return;
      if (entry.removed || destroyed) handle.destroy?.();
      else entry.handle = handle;
    };
    // One widget that throws says so in its own place and leaves the rest of
    // the dashboard alone: the failure is logged under its id and the next
    // mounts.
    const failed = (e: unknown) => {
      log.warn(`Widget ${entry.def.id} failed to mount`, {error: e});
      showFailure(entry, () => mountOne(entry));
    };
    try {
      const result = options.span(entry.def.id, () =>
        entry.def.mount(entry.host, widgetCtx),
      );
      if (result instanceof Promise) return result.then(keep, failed);
      keep(result);
    } catch (e: unknown) {
      failed(e);
    }
    return undefined;
  };

  const release = (entry: WidgetEntry<D>): void => {
    entry.removed = true;
    entry.life.end();
    entry.handle?.destroy?.();
    entry.handle = undefined;
  };

  /** Loads what a widget shown later needs, then mounts it. */
  const prepareAndMount = async (entry: WidgetEntry<D>): Promise<void> => {
    try {
      await options.prepare?.(entry.def);
    } catch (e: unknown) {
      log.warn(`Widget ${entry.def.id} could not load`, {error: e});
      showFailure(entry, () => prepareAndMount(entry));
      return;
    }
    if (!destroyed && !entry.removed) await mountOne(entry);
  };

  const show = async (next: readonly D[]): Promise<void> => {
    if (destroyed) return;
    const byId = new Map(entries.map(e => [e.def.id, e]));
    const nextEntries = drawn(next).map(
      def => byId.get(def.id) ?? newEntry(def),
    );
    const kept = new Set(nextEntries);
    for (const entry of entries) if (!kept.has(entry)) release(entry);
    const added = nextEntries.filter(e => !byId.has(e.def.id));
    entries = nextEntries;
    arrangeHosts(
      list,
      entries.map(e => ({width: e.def.width, host: e.host})),
    );
    for (const entry of added) {
      if (!destroyed && !entry.removed) await prepareAndMount(entry);
    }
  };

  const first = drawn(defs).map(newEntry);
  entries = first;
  arrangeHosts(
    list,
    first.map(e => ({width: e.def.width, host: e.host})),
  );
  // Started here, not queued: the widgets drawn synchronously are drawn
  // before this returns.
  const mounted = (async () => {
    for (const entry of first) {
      if (destroyed) return;
      const pending = entry.removed ? undefined : mountOne(entry);
      if (pending) await pending;
    }
  })();
  queue = mounted;

  const dashboard: MountedDashboard<C, D> = {
    async applyNsfw(enabled) {
      for (const entry of [...entries]) {
        await entry.handle?.onNsfwChange?.(enabled);
      }
    },
    setWidgets(next) {
      return enqueue(() => show(next));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lifetime.end();
      for (const entry of entries) release(entry);
    },
  };
  return {dashboard, mounted};
}
