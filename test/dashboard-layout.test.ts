// @vitest-environment jsdom
/**
 * The viewer's dashboard layout (v10 stage 3): reading the saved form and
 * merging it with the code's widget list.
 */
import {describe, it, expect, beforeEach} from 'vitest';
import {
  DASHBOARD_LAYOUT_KEY,
  loadDashboardLayout,
  parseSavedLayout,
  resolveLayout,
  saveDashboardLayout,
  type SavedDashboardLayout,
} from '../src/core/dashboard-layout';

const DEFAULT = ['glance', 'uploads', 'history', 'pie', 'popular', 'scatter'];

function saved(
  order: string[],
  hidden: string[] = [],
  seen: string[] = order,
): SavedDashboardLayout {
  return {v: 1, order, hidden, seen};
}

describe('parseSavedLayout', () => {
  it('reads nothing saved as null', () => {
    expect(parseSavedLayout(null)).toBeNull();
  });

  it('reads anything but a version-1 layout as nothing saved', () => {
    expect(parseSavedLayout('not json')).toBeNull();
    expect(parseSavedLayout('null')).toBeNull();
    expect(parseSavedLayout('[]')).toBeNull();
    expect(parseSavedLayout('{"v":2,"order":[]}')).toBeNull();
    expect(parseSavedLayout('{"v":1,"order":"pie"}')).toBeNull();
  });

  it('keeps the strings of each list and defaults the optional ones', () => {
    expect(
      parseSavedLayout('{"v":1,"order":["pie",3,"glance"],"hidden":{}}'),
    ).toEqual({v: 1, order: ['pie', 'glance'], hidden: [], seen: []});
  });
});

describe('resolveLayout', () => {
  it('gives the default order, nothing hidden and nothing new when nothing is saved', () => {
    const layout = resolveLayout(DEFAULT, null);
    expect(layout.order).toEqual(DEFAULT);
    expect([...layout.hidden]).toEqual([]);
    expect([...layout.fresh]).toEqual([]);
  });

  it('keeps the saved order and hidden set', () => {
    const order = ['pie', 'glance', 'scatter', 'uploads', 'history', 'popular'];
    const layout = resolveLayout(DEFAULT, saved(order, ['scatter']));
    expect(layout.order).toEqual(order);
    expect([...layout.hidden]).toEqual(['scatter']);
    expect([...layout.fresh]).toEqual([]);
  });

  it('drops ids the code no longer has, and a repeated id after its first place', () => {
    const layout = resolveLayout(
      DEFAULT,
      saved(
        [
          'old',
          'pie',
          'glance',
          'pie',
          'uploads',
          'history',
          'popular',
          'scatter',
        ],
        ['old', 'pie'],
      ),
    );
    expect(layout.order).toEqual([
      'pie',
      'glance',
      'uploads',
      'history',
      'popular',
      'scatter',
    ]);
    expect([...layout.hidden]).toEqual(['pie']);
  });

  it('shows a widget a release added, after the widget before it in the default order', () => {
    // 'history' is new: the saved order put 'uploads' last, so history
    // follows it there.
    const before = ['glance', 'pie', 'popular', 'scatter', 'uploads'];
    const layout = resolveLayout(DEFAULT, saved(before));
    expect(layout.order).toEqual([
      'glance',
      'pie',
      'popular',
      'scatter',
      'uploads',
      'history',
    ]);
    expect(layout.hidden.has('history')).toBe(false);
    expect([...layout.fresh]).toEqual(['history']);
  });

  it('puts a new first widget first, and several new ones in their default order', () => {
    const layout = resolveLayout(DEFAULT, saved(['popular', 'pie', 'scatter']));
    // glance has nothing before it; uploads and history follow glance.
    expect(layout.order).toEqual([
      'glance',
      'uploads',
      'history',
      'popular',
      'pie',
      'scatter',
    ]);
    expect([...layout.fresh]).toEqual(['glance', 'uploads', 'history']);
  });

  it('marks as new only what the viewer has not seen', () => {
    const layout = resolveLayout(
      DEFAULT,
      saved(DEFAULT, [], ['glance', 'uploads', 'history', 'pie', 'popular']),
    );
    expect(layout.order).toEqual(DEFAULT);
    expect([...layout.fresh]).toEqual(['scatter']);
  });
});

describe('loadDashboardLayout / saveDashboardLayout', () => {
  beforeEach(() => localStorage.clear());

  it('reads the default when nothing is saved', () => {
    expect(loadDashboardLayout(DEFAULT).order).toEqual(DEFAULT);
  });

  it('reads back what was saved', () => {
    const order = [...DEFAULT].reverse();
    saveDashboardLayout({order, hidden: new Set(['pie']), seen: DEFAULT});
    expect(JSON.parse(localStorage.getItem(DASHBOARD_LAYOUT_KEY)!)).toEqual({
      v: 1,
      order,
      hidden: ['pie'],
      seen: DEFAULT,
    });
    const layout = loadDashboardLayout(DEFAULT);
    expect(layout.order).toEqual(order);
    expect([...layout.hidden]).toEqual(['pie']);
  });

  it('falls back to the default on a broken saved value', () => {
    localStorage.setItem(DASHBOARD_LAYOUT_KEY, '{broken');
    expect(loadDashboardLayout(DEFAULT).order).toEqual(DEFAULT);
  });
});
