// @vitest-environment jsdom
/**
 * What happens to a user's synced rows when a sync does not end as planned
 * (a lost page, a closed tab, a reset or another tab in the middle), on a
 * real IndexedDB (fake-indexeddb) against a small stand-in for Danbooru.
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {BackfillStoppedError} from '../../../src/core/analytics/backfill';
import {Database} from '../../../src/core/database';
import {POST_FIELDS_VERSION} from '../../../src/core/post-record';
import {
  bulkPutSafe,
  evictOldestNonCurrentUser,
  resetPreemptiveEviction,
} from '../../../src/core/quota-manager';
import {patchSyncMeta, readSyncMeta} from '../../../src/core/sync-meta';
import type {RateLimitedFetch} from '../../../src/core/rate-limiter';
import type {TargetUser} from '../../../src/types';

const DAY = 86_400_000;
const STAMP = 'danbooru_grass_last_sync_7';
const user = {
  id: '7',
  name: 'U',
  joinDate: new Date('2020-01-01'),
} as unknown as TargetUser;
const later = globalThis.setTimeout;

let db: Database;

beforeEach(async () => {
  localStorage.clear();
  AnalyticsDataManager.isGlobalSyncing = false;
  resetPreemptiveEviction();
  db = new Database();
  await db.open();
  document.body.dataset.currentUserTimeZone = 'Seoul';
  document.body.dataset.currentUserLevel = '20';
  // The waits between pages and retries, a hundred times shorter.
  vi.stubGlobal('setTimeout', (f: () => void, ms = 0) => later(f, ms / 100));
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  db.close();
  await Dexie.delete('DanbooruGrassDB');
});

/** The user's `n`th post, ten days after the one before. */
const post = (n: number) => ({
  id: 1000 + n,
  uploader_id: 7,
  created_at: `${new Date(Date.parse('2021-01-01') + n * 10 * DAY).toISOString().slice(0, 19)}.000+09:00`,
  updated_at: '2026-01-01T00:00:00.000+09:00',
  up_score: 1,
  down_score: 0,
  is_deleted: false,
  is_banned: false,
  rating: 'g',
  tag_count: 20,
  tag_count_general: 15,
  source: 'https://x.com/a',
});
type Post = ReturnType<typeof post>;
const posts = (count: number) => Array.from({length: count}, (_, i) => post(i));

function reply(body: unknown, status = 200): Response {
  return {
    ok: status < 400,
    status,
    headers: new Headers({date: 'Tue, 22 Dec 2026 00:00:00 GMT'}),
    json: async () => body,
  } as unknown as Response;
}

const PAGE = 10;

/**
 * A manager whose Danbooru has `remote`, ten posts a page. `page` may hold
 * or refuse a sync's page; `range` is awaited before a backfill's.
 */
function managerOf(
  remote: Post[],
  hooks: {
    page?: (page: number) => Promise<number | void> | number | void;
    range?: () => Promise<void> | void;
  } = {},
): AnalyticsDataManager {
  const fetch = async (raw: string): Promise<Response> => {
    const url = new URL(raw, 'https://d.test');
    const tags = url.searchParams.get('tags') ?? '';
    if (url.pathname === '/counts/posts.json') {
      return reply({
        counts: {posts: tags.includes('id:<') ? 0 : remote.length},
      });
    }
    if (url.pathname !== '/posts.json') return reply([]);
    if (url.searchParams.get('limit') === '1') {
      return reply([{id: remote[0].id}]);
    }
    const after = /id:>(\d+)/.exec(tags);
    if (after) {
      const page = Number(url.searchParams.get('page'));
      const status = await hooks.page?.(page);
      if (status) return reply({}, status);
      const rest = remote.filter(p => p.id > Number(after[1]));
      return reply(rest.slice((page - 1) * PAGE, page * PAGE));
    }
    const range = /id:(\d+)\.\.(\d+)/.exec(tags);
    if (range) {
      await hooks.range?.();
      const [from, to] = [Number(range[1]), Number(range[2])];
      return reply(
        remote.filter(p => p.id >= from && p.id <= to).slice(0, 200),
      );
    }
    return reply([]);
  };
  const manager = new AnalyticsDataManager(db, {
    fetch,
    backoffRemainingMs: () => 0,
    trafficSummary: () => ({edge429s: 0, peakOk: {}}),
  } as unknown as RateLimitedFetch);
  vi.spyOn(manager, 'refreshCriticalStats').mockResolvedValue();
  return manager;
}

const sync = (manager: AnalyticsDataManager) =>
  manager.syncAllPosts(user, () => {}, {pageLimit: PAGE});
const numbers = async () =>
  (await db.posts.where('uploader_id').equals(7).sortBy('id')).map(r => r.no);
const upTo = (n: number) => Array.from({length: n}, (_, i) => i + 1);

/** What a page load forgets: the managers' row counts and scans. */
const forget = (manager: AnalyticsDataManager) =>
  (manager as unknown as {forgetLocalRows(id: number): void}).forgetLocalRows(
    7,
  );

describe('a page lost after its retries', () => {
  it('past the short last page is no gap: the sync is complete', async () => {
    const outcome = await sync(
      managerOf(posts(45), {
        page: async page => {
          // The last page comes late; the ones claimed past it all fail.
          if (page === 5) await new Promise(r => later(r, 40));
          return page > 5 ? 500 : undefined;
        },
      }),
    );
    expect(outcome.complete).toBe(true);
    expect(localStorage.getItem(STAMP)).not.toBeNull();
    const meta = await readSyncMeta(db, 7);
    expect(meta?.syncStartedAt).toBeUndefined();
    expect(meta?.fieldsVersion).toBe(POST_FIELDS_VERSION);
  });

  it('with posts on it fails the sync', async () => {
    const outcome = await sync(
      managerOf(posts(45), {page: page => (page === 3 ? 500 : undefined)}),
    );
    expect(outcome.complete).toBe(false);
    expect(localStorage.getItem(STAMP)).toBeNull();
    expect(await numbers()).toEqual(upTo(20));
  });
});

describe('rows no finished sync stands behind', () => {
  it('a sync cut off after its last page gets its records, no sync', async () => {
    const manager = managerOf(posts(45));
    await sync(manager);
    // The tab closed before the records were written.
    const {fieldsVersion, changeWatermark, timeZone} = (await readSyncMeta(
      db,
      7,
    ))!;
    localStorage.removeItem(STAMP);
    await db.sync_meta.put({
      userId: 7,
      syncStartedAt: 1000,
      pendingSync: {
        fieldsVersion: fieldsVersion!,
        changeWatermark: changeWatermark!,
        timeZone,
      },
    });
    forget(manager);
    expect(await manager.getLocalDistributions(7)).toBeNull();

    expect(await manager.needsRepairSync(user, 45)).toBe(false);

    expect(localStorage.getItem(STAMP)).toBe(new Date(1000).toISOString());
    expect(await readSyncMeta(db, 7)).toEqual({
      userId: 7,
      fieldsVersion,
      changeWatermark,
      timeZone,
    });
    expect((await manager.getLocalDistributions(7))?.rows).toBe(45);
  });

  it('needs a sync when rows may be missing, have a gap or overflowed', async () => {
    const manager = managerOf(posts(45));
    await sync(manager);
    expect(await manager.needsRepairSync(user, 45)).toBe(false);
    // Fine rows, a few uploads behind: the count decides, not this.
    expect(await manager.needsRepairSync(user, 48)).toBe(false);

    await patchSyncMeta(db, 7, {syncStartedAt: 1000});
    expect(await manager.needsRepairSync(user, 48)).toBe(true);
    // The tab is still at it: nothing to repair.
    AnalyticsDataManager.isGlobalSyncing = true;
    expect(await manager.needsRepairSync(user, 48)).toBe(false);
    AnalyticsDataManager.isGlobalSyncing = false;

    await patchSyncMeta(db, 7, {syncStartedAt: undefined, needsFullSync: true});
    expect(await manager.needsRepairSync(user, 45)).toBe(true);

    await patchSyncMeta(db, 7, {needsFullSync: undefined});
    await db.posts.delete(1020);
    forget(manager);
    expect(await manager.needsRepairSync(user, 44)).toBe(true);
    expect((await sync(manager)).complete).toBe(true);
    expect(await numbers()).toEqual(upTo(45));
    expect(await manager.needsRepairSync(user, 45)).toBe(false);
  });

  it('a sync from the start cut off over old rows starts over, not from its middle', async () => {
    const all = posts(45);
    await sync(managerOf(all));
    await patchSyncMeta(db, 7, {needsFullSync: true});
    // The third post is gone: every later number moves down by one.
    const left = all.filter((_, i) => i !== 2);
    const cut = managerOf(left, {page: page => (page >= 3 ? 500 : undefined)});
    expect((await sync(cut)).complete).toBe(false);
    // As a finished backfill does: it says nothing about the numbers.
    await patchSyncMeta(db, 7, {needsFullSync: undefined});

    const next = managerOf(left);
    expect(await next.needsRepairSync(user, 44)).toBe(true);
    expect((await sync(next)).complete).toBe(true);
    expect(await numbers()).toEqual(upTo(44));
    expect((await readSyncMeta(db, 7))?.renumbering).toBeUndefined();
  });

  it('a resume that completes a first sync records its fields: no backfill', async () => {
    const all = posts(45);
    const cut = managerOf(all, {page: page => (page >= 3 ? 500 : undefined)});
    expect((await sync(cut)).complete).toBe(false);

    const next = managerOf(all);
    expect((await sync(next)).complete).toBe(true);
    expect(await numbers()).toEqual(upTo(45));
    expect(await readSyncMeta(db, 7)).toEqual({
      userId: 7,
      fieldsVersion: POST_FIELDS_VERSION,
      changeWatermark: Date.parse('2026-12-22T00:00:00Z'),
      timeZone: 'Seoul',
    });
    expect(await next.needsPostMetadataBackfill(user)).toBe(false);
  });

  it('a resume in another time zone leaves them to the backfill', async () => {
    const all = posts(45);
    await sync(managerOf(all, {page: p => (p >= 3 ? 500 : undefined)}));
    document.body.dataset.currentUserTimeZone = 'UTC';
    const next = managerOf(all);
    expect((await sync(next)).complete).toBe(true);
    const meta = await readSyncMeta(db, 7);
    expect(meta?.fieldsVersion).toBeUndefined();
    expect(meta?.pendingSync).toBeUndefined();
  });
});

describe('the fields backfill', () => {
  /** Synced rows a fields version behind. */
  async function olderRows(all: Post[]): Promise<void> {
    await sync(managerOf(all));
    await patchSyncMeta(db, 7, {fieldsVersion: 3});
  }

  /** Holds a backfill's pages until `open()`. */
  function gate(): {open: () => void; range: () => Promise<void>} {
    let open: () => void = () => {};
    const held = new Promise<void>(r => (open = r));
    return {open, range: () => held};
  }

  it('does not bring back what a reset deleted', async () => {
    const all = posts(45);
    await olderRows(all);
    const held = gate();
    const manager = managerOf(all, {range: held.range});
    const run = manager.backfillPostMetadata(user);
    await new Promise(r => later(r, 20));

    expect(await manager.clearUserData(user)).toBe(true);
    held.open();
    await run.catch(e => expect(e).toBeInstanceOf(BackfillStoppedError));

    expect(await db.posts.count()).toBe(0);
    expect(await readSyncMeta(db, 7)).toBeUndefined();
  });

  it('nor another tab’s, whose run this page cannot stop', async () => {
    const all = posts(45);
    await olderRows(all);
    const held = gate();
    const run = managerOf(all, {range: held.range}).backfillPostMetadata(user);
    await new Promise(r => later(r, 20));

    // Another tab's reset: straight on the database.
    await patchSyncMeta(db, 7, {
      backfill: {from: 1, ranges: [], version: 4, timeZone: 'Seoul'},
    });
    await db.posts.clear();
    held.open();
    await run;
    expect(await db.posts.count()).toBe(0);
  });

  it('keeps the numbers a sync gave the rows meanwhile', async () => {
    const all = posts(45);
    await olderRows(all);
    const held = gate();
    const left = all.filter((_, i) => i !== 2);
    const run = managerOf(left, {range: held.range}).backfillPostMetadata(user);
    await new Promise(r => later(r, 20));

    await patchSyncMeta(db, 7, {needsFullSync: true});
    expect((await sync(managerOf(left))).complete).toBe(true);
    held.open();
    await run;

    expect(await numbers()).toEqual(upTo(44));
  });
});

describe('two tabs', () => {
  /** Web Locks of one origin, as far as the script uses them. */
  function stubLocks(held: Set<string>): void {
    vi.stubGlobal('navigator', {
      locks: {
        request: async (
          name: string,
          options: {ifAvailable: boolean},
          run: (lock: object | null) => Promise<unknown>,
        ) => {
          if (held.has(name) && options.ifAvailable) return run(null);
          while (held.has(name)) await new Promise(r => later(r, 1));
          held.add(name);
          try {
            return await run({name});
          } finally {
            held.delete(name);
          }
        },
        query: async () => ({held: [...held].map(name => ({name}))}),
      },
    });
  }

  it('one syncs, the other is told, and neither repairs or resets', async () => {
    const held = new Set(['di-sync-7']);
    stubLocks(held);
    const all = posts(45);
    const manager = managerOf(all);
    expect(await sync(manager)).toEqual({
      complete: false,
      started: false,
      elsewhere: true,
    });
    expect(AnalyticsDataManager.isGlobalSyncing).toBe(false);
    expect(await manager.clearUserData(user)).toBe(false);

    held.clear();
    expect((await sync(manager)).complete).toBe(true);
    expect(held.size).toBe(0);

    await patchSyncMeta(db, 7, {syncStartedAt: 1000});
    held.add('di-sync-7');
    expect(await manager.needsRepairSync(user, 48)).toBe(false);
    held.clear();
    expect(await manager.needsRepairSync(user, 48)).toBe(true);
  });

  it('a Quick Sync waits for the other tab’s and does not repeat it', async () => {
    const held = new Set(['di-sync-7']);
    stubLocks(held);
    const manager = managerOf(posts(45));
    await db.posts.put({...post(1), no: 1, score: 1} as never);
    const cleared = vi.spyOn(db.posts, 'bulkPut');
    const run = manager.quickSyncAllPosts(user);
    await new Promise(r => later(r, 10));
    localStorage.setItem(STAMP, new Date(Date.now() + 1000).toISOString());
    held.clear();
    await run;
    expect(cleared).not.toHaveBeenCalled();
    expect(await db.posts.count()).toBe(1);
  });
});

describe('a nearly full disk', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubGlobal('navigator', {
      storage: {estimate: async () => ({usage: 85, quota: 100})},
    });
  });

  it('costs one other user, the one unused longest, not all of them', async () => {
    for (const uid of [101, 102, 103, 104]) {
      await db.posts.put({
        ...post(uid * 10),
        uploader_id: uid,
        no: 1,
        score: 1,
      } as never);
      localStorage.setItem(
        `danbooru_grass_last_sync_${uid}`,
        new Date(Date.now() - (uid - 100) * DAY).toISOString(),
      );
    }
    // Synced longest ago, but opened today.
    await patchSyncMeta(db, 104, {caughtUpAt: Date.now()});
    // Another tab is filling this one; it has no stamp yet.
    localStorage.removeItem('danbooru_grass_last_sync_101');
    await patchSyncMeta(db, 101, {syncStartedAt: Date.now() - 1000});

    for (let i = 0; i < 20; i++) {
      await bulkPutSafe(
        db.posts,
        [{...post(i), no: i + 1, score: 1} as never],
        () => evictOldestNonCurrentUser(db, 7),
      );
    }

    expect(await db.posts.orderBy('uploader_id').uniqueKeys()).toEqual([
      7, 101, 102, 104,
    ]);
  });

  it('never costs a user their rows for a cache', async () => {
    await db.posts.put({...post(1), uploader_id: 101, no: 1} as never);
    await bulkPutSafe(
      db.tag_implications_cache,
      [{tagName: 'a', isTopLevel: true, fetchedAt: 1, schemaVersion: 1}],
      null,
    );
    expect(await db.posts.count()).toBe(1);
  });
});

describe('the first upload’s day in a remote search', () => {
  it('is a day of the viewer’s account zone', async () => {
    document.body.dataset.currentUserTimeZone = 'Eastern Time (US & Canada)';
    const manager = managerOf(posts(1));
    const count = vi.spyOn(manager, 'fetchRemoteCount').mockResolvedValue(1);
    // Already the 2nd in UTC.
    const first = new Date('2020-05-01T20:00:00.000-04:00');
    await manager.getStatusDistribution(user, first, true);
    expect(count.mock.calls[0][0]).toContain('date:>=2020-05-01');
  });
});
