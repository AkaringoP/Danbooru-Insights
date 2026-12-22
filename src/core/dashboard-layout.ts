/**
 * The viewer's dashboard layout (v10 stage 3): which widgets are shown and in
 * what order, saved once for every profile the viewer opens.
 *
 * A viewer who never edited the layout has nothing saved and gets the code's
 * default order. A saved layout is merged with the code's widget list every
 * time it is read ({@link resolveLayout}), so a release that adds, removes or
 * renames a widget never needs a migration: an id the code no longer has is
 * dropped, and a widget the saved layout has never seen is shown at its
 * default place.
 *
 * Locks are not saved: whether a widget is locked depends on the profile
 * being viewed, and viewing a small account must not change the viewer's
 * choices.
 */
import {createLogger} from './logger';

const log = createLogger('DashboardLayout');

/** localStorage key of the saved layout. */
export const DASHBOARD_LAYOUT_KEY = 'di.dashboard.layout';

/** The saved form, version 1. */
export interface SavedDashboardLayout {
  v: 1;
  /** Widget ids in the viewer's order. */
  order: string[];
  /** Ids the viewer switched off. */
  hidden: string[];
  /** Ids the viewer has seen in the layout editor (for the NEW mark). */
  seen: string[];
}

/** A layout ready to draw: every code widget placed exactly once. */
export interface ResolvedDashboardLayout {
  /** Every widget id the code has, in the order to draw them. */
  order: string[];
  /** Ids not to draw. */
  hidden: Set<string>;
  /**
   * Ids the viewer has not seen in the layout editor: widgets a release
   * added since they last saved. Empty when nothing is saved — a viewer who
   * never edited has never seen the editor.
   */
  fresh: Set<string>;
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * Reads a saved layout. Anything that is not a version-1 layout (missing,
 * unparseable, another version, a list that is not a list) reads as nothing
 * saved; strings are kept and anything else in a list is dropped.
 */
export function parseSavedLayout(
  raw: string | null,
): SavedDashboardLayout | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== 1) return null;
  const order = stringList(record.order);
  if (!order) return null;
  return {
    v: 1,
    order,
    hidden: stringList(record.hidden) ?? [],
    seen: stringList(record.seen) ?? [],
  };
}

/**
 * Merges a saved layout with the code's default order.
 *
 * - Ids the code does not have are dropped; an id saved twice keeps its
 *   first place.
 * - A code id missing from the saved order (a widget a release added) is
 *   shown, at its default place: right after the nearest widget before it in
 *   the default order that the saved order has, or first when there is none.
 *   Several missing ids keep their default order among themselves.
 */
export function resolveLayout(
  defaultOrder: readonly string[],
  saved: SavedDashboardLayout | null,
): ResolvedDashboardLayout {
  if (!saved) {
    return {order: [...defaultOrder], hidden: new Set(), fresh: new Set()};
  }
  const known = new Set(defaultOrder);
  const order: string[] = [];
  for (const id of saved.order) {
    if (known.has(id) && !order.includes(id)) order.push(id);
  }
  for (let i = 0; i < defaultOrder.length; i++) {
    const id = defaultOrder[i];
    if (order.includes(id)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const before = order.indexOf(defaultOrder[j]);
      if (before !== -1) {
        at = before + 1;
        break;
      }
    }
    order.splice(at, 0, id);
  }
  const seen = new Set(saved.seen);
  return {
    order,
    hidden: new Set(saved.hidden.filter(id => known.has(id))),
    fresh: new Set(defaultOrder.filter(id => !seen.has(id))),
  };
}

/** The viewer's layout for a dashboard whose default order is `defaultOrder`. */
export function loadDashboardLayout(
  defaultOrder: readonly string[],
): ResolvedDashboardLayout {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(DASHBOARD_LAYOUT_KEY);
  } catch (e: unknown) {
    log.warn('Could not read the dashboard layout', {error: e});
  }
  return resolveLayout(defaultOrder, parseSavedLayout(raw));
}

/** Saves a layout; the editor saves `order` whole, with every widget in it. */
export function saveDashboardLayout(layout: {
  order: readonly string[];
  hidden: Iterable<string>;
  seen: Iterable<string>;
}): void {
  const saved: SavedDashboardLayout = {
    v: 1,
    order: [...layout.order],
    hidden: [...layout.hidden],
    seen: [...layout.seen],
  };
  try {
    localStorage.setItem(DASHBOARD_LAYOUT_KEY, JSON.stringify(saved));
  } catch (e: unknown) {
    log.warn('Could not save the dashboard layout', {error: e});
  }
}

/**
 * Calls `onChange` when the saved layout changes in another tab (the
 * browser's `storage` event, which a tab never gets for its own writes), or
 * when that tab clears localStorage. Until `signal` aborts.
 */
export function watchDashboardLayout(
  onChange: () => void,
  signal?: AbortSignal,
): void {
  window.addEventListener(
    'storage',
    (e: StorageEvent) => {
      if (e.storageArea !== localStorage) return;
      if (e.key === DASHBOARD_LAYOUT_KEY || e.key === null) onChange();
    },
    {signal},
  );
}
