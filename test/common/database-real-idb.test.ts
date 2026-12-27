// @vitest-environment jsdom
/**
 * The app's own database code on a real IndexedDB (fake-indexeddb) and the
 * Dexie the userscript loads (4.x since v9.13). The other DB tests replace
 * Dexie with hand-written fakes, which agree with whatever the code expects;
 * these check that the queries, the transactions and the error shapes the
 * code relies on hold on the real thing. Added with the Dexie 3 → 4 move
 * (T-803).
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Database} from '../../src/core/database';
import {
  bulkPutSafe,
  classifyWriteError,
  evictOldestNonCurrentUser,
  unwrapAbortError,
} from '../../src/core/quota-manager';
import {patchSyncMeta, readSyncMeta} from '../../src/core/sync-meta';
import {AnalyticsDataManager} from '../../src/core/analytics-data-manager';
import {DataManager} from '../../src/core/data-manager';
import {TagAnalyticsDataService} from '../../src/apps/tag-analytics-data';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';
import type {PostRecord, TargetUser} from '../../src/types';

const DAY = 24 * 60 * 60 * 1000;
const noNetwork = {fetch: vi.fn()} as unknown as RateLimitedFetch;

let db: Database;

beforeEach(async () => {
  localStorage.clear();
  db = new Database();
  await db.open();
});

afterEach(async () => {
  db.close();
  await Dexie.delete('DanbooruGrassDB');
  vi.restoreAllMocks();
});

/** `count` rows for one uploader, numbered 1..count, a day apart. */
function postsOf(
  uploaderId: number,
  count: number,
  firstId: number,
  firstDay = '2026-01-01T12:00:00+09:00',
): PostRecord[] {
  const start = Date.parse(firstDay);
  return Array.from({length: count}, (_, i) => ({
    id: firstId + i,
    uploader_id: uploaderId,
    no: i + 1,
    created_at: new Date(start + i * DAY).toISOString().slice(0, 19) + '+00:00',
    score: 0,
    rating: 'g',
    tag_count_general: 20,
  }));
}

/**
 * When the browser reports a write over the quota, and so which shape the
 * error takes once Dexie has it (T-809):
 *   - `commit`: every request succeeds, the commit aborts the transaction
 *     with QuotaExceededError;
 *   - `requests`: each put request fails with QuotaExceededError;
 *   - `pending`: the transaction aborts with QuotaExceededError while the
 *     requests are still pending, which then fail with AbortError.
 * Which of these Chrome and Firefox do is not established; the code has to
 * read all three.
 */
type QuotaShape = 'commit' | 'requests' | 'pending';

type FakeTx = {
  _abort(name: string): void;
  _requests: Array<{operation: () => unknown}>;
};

/** Makes the next bulk write over `posts` fail the `shape` way. */
function failNextWriteWithQuota(shape: QuotaShape): void {
  const quota = () => new DOMException('over quota', 'QuotaExceededError');
  if (shape === 'commit') {
    const proto = IDBTransaction.prototype;
    const original = proto.commit;
    proto.commit = function (this: IDBTransaction) {
      proto.commit = original;
      (this as unknown as FakeTx)._abort('QuotaExceededError');
    };
    return;
  }
  const proto = IDBObjectStore.prototype;
  const original = proto.put;
  let first = true;
  proto.put = function (
    this: IDBObjectStore,
    ...args: [unknown, IDBValidKey?]
  ) {
    const tx = this.transaction as unknown as FakeTx;
    const req = original.apply(this, args);
    if (shape === 'pending') {
      proto.put = original;
      queueMicrotask(() => tx._abort('QuotaExceededError'));
    } else {
      // Every put of this write fails; the next write is left alone.
      const queued = tx._requests[tx._requests.length - 1];
      queued.operation = () => {
        throw quota();
      };
      if (first) {
        first = false;
        queueMicrotask(() => (proto.put = original));
      }
    }
    return req;
  };
}

/** `navigator.storage.estimate()` reporting `ratio` of the quota used. */
function storageAt(ratio: number): void {
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: {estimate: async () => ({usage: ratio * 1000, quota: 1000})},
  });
}

describe('quota handling', () => {
  afterEach(() => {
    delete (navigator as unknown as {storage?: unknown}).storage;
  });

  it.each([
    ['commit', 'AbortError', {innerName: 'QuotaExceededError'}, 'quota'],
    ['requests', 'BulkError', {failureNames: ['QuotaExceededError']}, 'quota'],
    ['pending', 'BulkError', {failureNames: ['AbortError']}, 'aborted'],
  ] as const)(
    'a write over the quota at %s rejects as %s',
    async (shape, name, detail, kind) => {
      failNextWriteWithQuota(shape);
      const error = await db.posts.bulkPut(postsOf(7, 3, 100)).catch(e => e);
      expect(unwrapAbortError(error)).toEqual({name, ...detail});
      expect(classifyWriteError(error)).toBe(kind);
      expect(await db.posts.count()).toBe(0);
    },
  );

  it.each(['commit', 'requests'] as const)(
    'bulkPutSafe evicts and writes again (quota at %s)',
    async shape => {
      vi.spyOn(Math, 'random').mockReturnValue(1); // no pre-emptive check
      storageAt(0.1); // not consulted for these shapes
      failNextWriteWithQuota(shape);
      const evictor = vi.fn(async () => null);

      await bulkPutSafe(db.posts, postsOf(7, 3, 100), evictor);

      expect(evictor).toHaveBeenCalledOnce();
      expect(await db.posts.count()).toBe(3);
    },
  );

  it('bulkPutSafe reads an aborted write as quota while storage is near full', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    storageAt(0.95);
    failNextWriteWithQuota('pending');
    const evictor = vi.fn(async () => null);

    await bulkPutSafe(db.posts, postsOf(7, 3, 100), evictor);

    expect(evictor).toHaveBeenCalledOnce();
    expect(await db.posts.count()).toBe(3);
  });

  it('bulkPutSafe does not evict for an aborted write with room left', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    storageAt(0.3);
    failNextWriteWithQuota('pending');
    const evictor = vi.fn(async () => null);

    await expect(
      bulkPutSafe(db.posts, postsOf(7, 3, 100), evictor),
    ).rejects.toMatchObject({name: 'BulkError'});

    expect(evictor).not.toHaveBeenCalled();
    expect(await db.posts.count()).toBe(0);
  });

  it('evicts the least recently synced other user, with what it left', async () => {
    await db.posts.bulkPut([
      ...postsOf(7, 2, 100),
      ...postsOf(8, 2, 200),
      ...postsOf(9, 2, 300),
    ]);
    await db.sync_meta.bulkPut([{userId: 8}, {userId: 9}]);
    await db.user_stats.bulkPut([
      {userId: '8', gentags_lt_10: 0, tagcount_lt_10: 0, updated_at: 0},
      {userId: '9', gentags_lt_10: 0, tagcount_lt_10: 0, updated_at: 0},
    ]);
    localStorage.setItem('danbooru_grass_last_sync_8', '2026-01-01T00:00:00Z');
    localStorage.setItem('danbooru_grass_last_sync_9', '2026-06-01T00:00:00Z');

    expect(await evictOldestNonCurrentUser(db, 7)).toBe(8);

    expect(await db.posts.orderBy('uploader_id').uniqueKeys()).toEqual([7, 9]);
    expect(await db.sync_meta.get(8)).toBeUndefined();
    expect(await db.sync_meta.get(9)).toBeDefined();
    expect(await db.user_stats.get('8')).toBeUndefined();
  });
});

describe('sync_meta', () => {
  it('merges patches, also when two run at once', async () => {
    await patchSyncMeta(db, 7, {fieldsVersion: 2});
    await Promise.all([
      patchSyncMeta(db, 7, {timeZone: 'Tokyo'}),
      patchSyncMeta(db, 7, {changeWatermark: 123}),
    ]);
    expect(await readSyncMeta(db, 7)).toEqual({
      userId: 7,
      fieldsVersion: 2,
      timeZone: 'Tokyo',
      changeWatermark: 123,
    });
  });
});

describe('user rows', () => {
  const manager = () => new AnalyticsDataManager(db, noNetwork);

  it('resumes a month before the newest row (reverse + until + each)', async () => {
    // 90 rows a day apart: the newest is day 89, a month before it day ~58.
    const rows = postsOf(7, 90, 1000);
    await db.posts.bulkPut(rows);
    const resume = await (
      manager() as unknown as {
        calculateResumeStartId(
          id: number,
        ): Promise<{startId: number; currentNo: number}>;
      }
    ).calculateResumeStartId(7);

    const newest = new Date(rows[89].created_at);
    const cutOff = new Date(newest);
    cutOff.setMonth(cutOff.getMonth() - 1);
    const expected = [...rows]
      .reverse()
      .find(r => new Date(r.created_at) < cutOff)!;
    expect(resume.startId).toBe(expected.id);
    expect(resume.currentNo).toBe(expected.no);
  });

  it('finds milestone rows by [uploader_id+no] (compound anyOf)', async () => {
    await db.posts.bulkPut([...postsOf(7, 1000, 1), ...postsOf(8, 150, 5000)]);
    const milestones = await manager().getTimelineMilestones({
      id: '7',
    } as TargetUser);
    expect(milestones.map(m => m.index)).toEqual([100, 1000]);
    expect(milestones[1].date.getTime()).toBe(
      Date.parse(postsOf(7, 1000, 1)[999].created_at),
    );
  });

  it('checks the numbering with index reads', async () => {
    await db.posts.bulkPut([...postsOf(7, 10, 1), ...postsOf(8, 10, 101)]);
    await db.posts.delete(105);
    expect(await manager().rowNumberingIntact(7)).toBe(true);
    expect(await manager().rowNumberingIntact(8)).toBe(false);
  });

  it('scans every row in batches, and rows without a number too', async () => {
    await db.posts.bulkPut([
      ...postsOf(7, 2500, 1),
      ...postsOf(8, 1500, 10_001),
    ]);
    const each = vi.spyOn(db.Collection.prototype as Dexie.Collection, 'each');
    const user = (id: string) => ({id, name: 'u'}) as unknown as TargetUser;

    const seven = await manager().getScatterData(user('7'));
    expect(seven.map(p => p.id)).toEqual(
      Array.from({length: 2500}, (_, i) => i + 1),
    );
    expect(each).not.toHaveBeenCalled();

    // Two rows of the same number at the edge of a batch, and one without.
    await db.posts.update(11_001, {no: 1000});
    const unnumbered: Partial<PostRecord> = {...postsOf(8, 1, 20_000)[0]};
    delete unnumbered.no;
    await db.posts.put(unnumbered as PostRecord);
    const eight = await manager().getScatterData(user('8'));
    expect(eight).toHaveLength(1501);
    expect(new Set(eight.map(p => p.id)).size).toBe(1501);
  });

  it('drops old preview statistics of users without rows, once a day', async () => {
    await db.posts.bulkPut(postsOf(7, 3, 100));
    const now = Date.parse('2026-12-22T00:00:00Z');
    const stat = (userId: number, daysAgo: number) => ({
      key: 'recent_window',
      userId,
      data: [],
      updated_at: new Date(now - daysAgo * DAY).toISOString(),
    });
    await db.piestats.bulkPut([stat(7, 40), stat(8, 40), stat(9, 2)]);

    await manager().sweepGrassCache('9', now);

    const left = (await db.piestats.toArray()).map(r => r.userId).sort();
    expect(left).toEqual([7, 9]);
  });

  it('cleans up stale users only (uniqueKeys + primaryKeys + bulkDelete)', async () => {
    await db.posts.bulkPut([...postsOf(7, 3, 100), ...postsOf(8, 3, 200)]);
    await db.piestats.put({
      key: 'status_dist',
      userId: 8,
      data: [],
      updated_at: 0,
    } as never);
    localStorage.setItem(
      'danbooru_grass_last_sync_7',
      new Date().toISOString(),
    );

    await manager().cleanupStaleData(9);

    expect(await db.posts.orderBy('uploader_id').uniqueKeys()).toEqual([7]);
    expect(await db.piestats.count()).toBe(0);
  });
});

describe('Grass from synced rows', () => {
  it('fills a year in one transaction over two tables', async () => {
    document.body.dataset.currentUserTimeZone = 'Tokyo';
    await db.posts.bulkPut([
      {...postsOf(7, 1, 1)[0], created_at: '2025-03-01T09:00:00+09:00'},
      {...postsOf(7, 1, 2)[0], no: 2, created_at: '2025-03-01T10:00:00+09:00'},
      {...postsOf(7, 1, 3)[0], no: 3, created_at: '2025-07-04T23:00:00+09:00'},
      {...postsOf(7, 1, 4)[0], no: 4, created_at: '2026-01-01T00:00:00+09:00'},
    ]);
    await db.sync_meta.put({userId: 7, timeZone: 'Tokyo'});
    localStorage.setItem('danbooru_grass_last_sync_7', '2026-02-01T00:00:00Z');

    const grass = new DataManager(db, noNetwork);
    const wrote = await (
      grass as unknown as {
        fillUploadsYearFromPosts(args: unknown): Promise<boolean>;
      }
    ).fillUploadsYearFromPosts({
      userInfo: {id: '7'} as TargetUser,
      userIdVal: '7',
      year: 2025,
      startDate: '2025-01-01',
      endDate: '2026-01-01',
      table: db.uploads,
    });

    expect(wrote).toBe(true);
    expect(await db.uploads.toArray()).toEqual([
      {id: '7_2025-03-01', userId: '7', date: '2025-03-01', count: 2},
      {id: '7_2025-07-04', userId: '7', date: '2025-07-04', count: 1},
    ]);
    // HourlyStatRecord does not declare the hour and the count it holds.
    const hours = (await db.hourly_stats
      .where('userId')
      .equals('7')
      .toArray()) as unknown as Array<{hour: number; count: number}>;
    expect(hours).toHaveLength(24);
    expect(hours.filter(h => h.count > 0).map(h => [h.hour, h.count])).toEqual([
      [9, 1],
      [10, 1],
      [23, 1],
    ]);
  });
});

describe('tag cache cleanup', () => {
  it('deletes an expired report with its month rows, and sweeps unowned rows', async () => {
    const now = Date.UTC(2026, 11, 10);
    await db.tag_analytics.bulkPut([
      {tagName: 'old_tag', updatedAt: now - 8 * DAY},
      {tagName: 'live_tag', updatedAt: now - DAY},
    ] as never);
    const month = (tag: string, yearMonth: string, ageDays: number) => ({
      tag,
      yearMonth,
      count: 5,
      fetchedAt: now - ageDays * DAY,
      basis: 'utc' as const,
    });
    await db.tag_monthly_counts.bulkPut([
      month('old_tag', '2020-01', 30),
      month('live_tag', '2020-01', 30),
      month('orphan', '2020-01', 30),
      month('recent_orphan', '2020-01', 1),
    ]);

    await new TagAnalyticsDataService(
      db,
      noNetwork,
      'live_tag',
    ).cleanupOldCache(now);

    expect(await db.tag_analytics.toCollection().primaryKeys()).toEqual([
      'live_tag',
    ]);
    expect(
      (await db.tag_monthly_counts.toArray()).map(r => r.tag).sort(),
    ).toEqual(['live_tag', 'recent_orphan']);
  });
});
