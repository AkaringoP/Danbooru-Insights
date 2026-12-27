/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  loadDashboardResources,
  prepareShownWidget,
  schedulePostPaint,
} from '../../../src/apps/user-dashboard-schedule';
import {
  createResourceStore,
  type ResourceDefs,
} from '../../../src/apps/dashboard-resources';
import type {
  UserDashboardOpen,
  UserResources,
} from '../../../src/apps/user-analytics-data';
import type {UserWidgetDef} from '../../../src/apps/user-widgets/shared/context';
import type {TargetUser} from '../../../src/types';

const USER = {id: '42', name: 'a'} as TargetUser;

const widget = (id: string, needs: string[], lockedBelow = 0) =>
  ({
    id,
    needs,
    lock: lockedBelow ? {minUploads: lockedBelow, message: ''} : undefined,
  }) as unknown as UserWidgetDef;

/** A store whose resources are `values`, `failing` ones rejecting. */
function store(values: Record<string, unknown>, failing: string[] = []) {
  const loaded: string[] = [];
  const base = {syncStats: {}, total: 1, needsBackfill: false};
  const defs = Object.fromEntries(
    Object.entries({...base, ...values}).map(([key, value]) => [
      key,
      {
        label: key,
        load: async () => {
          loaded.push(key);
          if (failing.includes(key)) throw new Error('HTTP 500');
          return value;
        },
      },
    ]),
  ) as unknown as ResourceDefs<UserResources>;
  return {resources: createResourceStore(defs), loaded};
}

function manager(over: Record<string, unknown> = {}) {
  return {
    catchUpChanges: vi.fn(async () => ({changed: 0})),
    getLocalDistributions: vi.fn(async (): Promise<unknown> => ({})),
    getStatusDistribution: vi.fn(async () => 'status!'),
    getRatingDistribution: vi.fn(async () => 'rating!'),
    getCharacterDistribution: vi.fn(async () => 'character!'),
    getCopyrightDistribution: vi.fn(async () => 'copyright!'),
    prepareLocalPieTabs: vi.fn(async (): Promise<unknown> => null),
    cleanupStaleData: vi.fn(async () => {}),
    ...over,
  };
}

describe('what a dashboard open asks for and when', () => {
  let updates: Array<[string, unknown]>;
  const life = {now: new AbortController()};
  const settle = () => new Promise(resolve => setTimeout(resolve, 5));

  beforeEach(() => {
    updates = [];
    life.now = new AbortController();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.addEventListener(
      'DanbooruInsights:DataUpdated',
      e => {
        const {contentType, data} = (e as CustomEvent).detail;
        updates.push([contentType, data]);
      },
      {signal: life.now.signal},
    );
  });
  afterEach(() => {
    life.now.abort();
    vi.restoreAllMocks();
  });

  describe('loading', () => {
    it("loads the dashboard's own and what the unlocked widgets need", async () => {
      const {resources, loaded} = store({scatter: [], timeline: []});
      const widgets = [
        widget('a', ['timeline']),
        widget('b', ['scatter'], 300),
      ];
      expect(await loadDashboardResources(resources, widgets, 299)).toBe(true);
      expect(loaded.sort()).toEqual([
        'needsBackfill',
        'syncStats',
        'timeline',
        'total',
      ]);
    });

    it('is false when one failed', async () => {
      const {resources} = store({scatter: []}, ['scatter']);
      expect(
        await loadDashboardResources(resources, [widget('a', ['scatter'])], 9),
      ).toBe(false);
    });
  });

  describe('after the paint', () => {
    async function paint(
      values: Record<string, unknown>,
      over: Record<string, unknown> = {},
      {syncJustRan = false, user = USER} = {},
    ) {
      const {resources} = store(values);
      await resources.load([['w', Object.keys(values) as never[]]]);
      const dataManager = manager(over);
      schedulePostPaint(
        {resources, dataManager} as unknown as UserDashboardOpen,
        user,
        life.now.signal,
        syncJustRan,
      );
      await settle();
      return dataManager;
    }

    it('starts what the open built and has gone stale, the rest never', async () => {
      const start = vi.fn(async () => null);
      const failing = vi.fn(async () => {
        throw new Error('HTTP 500');
      });
      await paint({
        copyright: {data: [], startRevalidate: start},
        topPosts: {data: {}, startRevalidate: failing},
        milestones1k: {data: []},
      });
      expect(start).toHaveBeenCalledTimes(1);
      expect(failing).toHaveBeenCalledTimes(1);
      expect(updates).toEqual([]);
    });

    it('counts nothing again when no post changed', async () => {
      const dm = await paint({status: {data: []}});
      expect(dm.catchUpChanges).toHaveBeenCalledWith(USER);
      expect(dm.getLocalDistributions).not.toHaveBeenCalled();
      expect(dm.cleanupStaleData).not.toHaveBeenCalled();
    });

    const changed = {catchUpChanges: vi.fn(async () => ({changed: 3}))};

    it('counts the pies drawn again after posts changed', async () => {
      const dm = await paint(
        {
          status: {data: []},
          copyright: {data: []},
          pieTabs: {distributions: {}, revalidators: []},
        },
        {
          ...changed,
          prepareLocalPieTabs: vi.fn(async () => ({
            artist: 'artist!',
            source: 'source!',
          })),
        },
      );
      expect(updates).toEqual([
        ['status_dist', 'status!'],
        ['copyright_dist', 'copyright!'],
        ['artist_dist', 'artist!'],
        ['source_dist', 'source!'],
      ]);
      expect(dm.getStatusDistribution).toHaveBeenCalledWith(USER, null, true);
      expect(dm.getRatingDistribution).not.toHaveBeenCalled();
      expect(dm.getCharacterDistribution).not.toHaveBeenCalled();
    });

    it('all four first pies, without the tabs the rows cannot count', async () => {
      const values = {
        status: {data: []},
        rating: {data: []},
        character: {data: []},
        copyright: {data: []},
      };
      await paint(values, changed);
      expect(updates.map(u => u[1])).toEqual([
        'status!',
        'rating!',
        'character!',
        'copyright!',
      ]);
      updates.length = 0;
      await paint({pieTabs: {distributions: {}, revalidators: []}}, changed);
      expect(updates).toEqual([]);
    });

    it('leaves pies counted by Danbooru alone', async () => {
      const dm = await paint(
        {status: {data: []}},
        {...changed, getLocalDistributions: vi.fn(async () => null)},
      );
      expect(dm.getStatusDistribution).not.toHaveBeenCalled();
      expect(updates).toEqual([]);
    });

    it('a failed catch-up is only logged', async () => {
      await paint(
        {status: {data: []}},
        {
          catchUpChanges: vi.fn(async () => {
            throw new Error('HTTP 500');
          }),
        },
      );
      expect(updates).toEqual([]);
      expect(console.warn).toHaveBeenCalled();
    });

    it("drops other users' stale rows after a sync", async () => {
      const dm = await paint({}, {}, {syncJustRan: true});
      expect(dm.cleanupStaleData).toHaveBeenCalledWith('42');
      const nobody = await paint(
        {},
        {},
        {syncJustRan: true, user: {name: 'a'} as TargetUser},
      );
      expect(nobody.cleanupStaleData).not.toHaveBeenCalled();
    });
  });

  it('a widget switched on starts only what its own load brought', async () => {
    const old = vi.fn(async () => null);
    const pie = vi.fn(async () => 'fresh');
    const other = vi.fn(async () => null);
    const {resources, loaded} = store({
      topPosts: {data: {}, startRevalidate: old},
      copyright: {data: [], startRevalidate: pie},
      levelChanges: {data: [], startRevalidate: other},
    });
    await resources.load([['popular', ['topPosts']]]);
    loaded.length = 0;
    await prepareShownWidget(
      resources,
      widget('pie', ['topPosts', 'copyright', 'levelChanges']),
      life.now.signal,
    );
    await settle();
    expect(loaded.sort()).toEqual(['copyright', 'levelChanges']);
    expect([old, pie, other].map(f => f.mock.calls.length)).toEqual([0, 1, 1]);
    expect(updates).toEqual([['copyright_dist', 'fresh']]);
  });
});
