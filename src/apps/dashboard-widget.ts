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
import {renderWidgetLockedPlaceholder} from '../ui/widget-locked-placeholder';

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
  /** Why, in a sentence, for the placeholder drawn in its place. */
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
export interface MountedDashboard {
  /** Passes an NSFW change to every mounted widget, in order. */
  applyNsfw(enabled: boolean): Promise<void>;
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
function createHalfRow(first: boolean): HTMLElement {
  const row = document.createElement('div');
  // Only the first row has the class, and with it the phone rule that
  // forces one column (styles.ts): in the default order, uploads + history.
  // A later row goes to one column only when it is narrower than two
  // 300px cards.
  row.className = first ? 'di-widget-row di-summary-grid' : 'di-widget-row';
  return row;
}

/**
 * Makes one host per widget in `parent`, in order: consecutive half-width
 * widgets share a row two at a time (a half without a partner fills its row),
 * a full-width widget gets a block of its own.
 */
function layoutHosts<C extends WidgetContextBase>(
  parent: HTMLElement,
  defs: ReadonlyArray<WidgetDef<C>>,
): HTMLElement[] {
  const hosts: HTMLElement[] = [];
  let row: HTMLElement | null = null;
  let rowCount = 0;
  let inRow = 0;
  for (const def of defs) {
    const host = document.createElement('div');
    if (def.width === 'half') {
      if (!row || inRow === 2) {
        row = createHalfRow(rowCount === 0);
        rowCount++;
        inRow = 0;
        parent.appendChild(row);
      }
      row.appendChild(host);
      inRow++;
    } else {
      row = null;
      parent.appendChild(host);
    }
    hosts.push(host);
  }
  return hosts;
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

/** Whether `def` is drawn as its locked placeholder for this account. */
export function isWidgetLocked<C extends WidgetContextBase>(
  def: WidgetDef<C>,
  totalUploads: number,
): boolean {
  return def.lock !== undefined && totalUploads < def.lock.minUploads;
}

/** Draws the placeholder a locked widget leaves in its place. */
function mountLocked<C extends WidgetContextBase>(
  host: HTMLElement,
  def: WidgetDef<C>,
  lock: WidgetLock,
  ctx: C,
): void {
  host.classList.add('di-widget-spaced');
  renderWidgetLockedPlaceholder(host, {
    widgetTitle: def.title,
    icon: def.icon,
    currentCount: ctx.totalUploads,
    requiredCount: lock.minUploads,
    unlockMessage: lock.message,
  });
}

/**
 * Lays out and mounts `defs` into `parent`, one after another (a mount that
 * returns a promise is waited for before the next starts). The returned
 * dashboard can be told about NSFW changes before every widget is mounted:
 * it tells the ones mounted so far.
 *
 * A mount that throws is logged (`Widget <id> failed to mount`) and the rest
 * go on. `span` wraps each mount (the app's `dbi:render:widget:<id>` perf
 * span).
 * A mount that returns no promise is not awaited, so widgets drawn
 * synchronously are drawn in one task, as they always were.
 */
export function mountWidgets<C extends WidgetContextBase>(
  parent: HTMLElement,
  defs: ReadonlyArray<WidgetDef<C>>,
  ctx: C,
  lifetime: WidgetLifetime,
  span: <T>(id: string, run: () => T) => T,
): {dashboard: MountedDashboard; mounted: Promise<void>} {
  const handles: WidgetHandle[] = [];
  let destroyed = false;
  const hosts = layoutHosts(parent, defs);

  const mounted = (async () => {
    for (let i = 0; i < defs.length; i++) {
      if (destroyed) return;
      const def = defs[i];
      if (def.lock && isWidgetLocked(def, ctx.totalUploads)) {
        mountLocked(hosts[i], def, def.lock, ctx);
        continue;
      }
      // One widget that throws leaves its cell empty, not the rest of the
      // dashboard: the failure is logged under its id and the next mounts.
      try {
        const result = span(def.id, () => def.mount(hosts[i], ctx));
        const handle = result instanceof Promise ? await result : result;
        if (handle) handles.push(handle);
      } catch (e: unknown) {
        log.warn(`Widget ${def.id} failed to mount`, {error: e});
      }
    }
  })();

  const dashboard: MountedDashboard = {
    async applyNsfw(enabled) {
      for (const handle of [...handles]) {
        await handle.onNsfwChange?.(enabled);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lifetime.end();
      for (const handle of handles) handle.destroy?.();
      handles.length = 0;
    },
  };
  return {dashboard, mounted};
}
