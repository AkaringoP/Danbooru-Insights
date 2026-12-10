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
import {Database} from '../src/core/database';
import {
  evictOldestNonCurrentUser,
  unwrapAbortError,
} from '../src/core/quota-manager';
import {patchSyncMeta, readSyncMeta} from '../src/core/sync-meta';
import {AnalyticsDataManager} from '../src/core/analytics-data-manager';
import {DataManager} from '../src/core/data-manager';
import {TagAnalyticsDataService} from '../src/apps/tag-analytics-data';
import type {RateLimitedFetch} from '../src/core/rate-limiter';
import type {PostRecord, TargetUser} from '../src/types';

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
 * Makes the transaction of the next `put` on a store abort with a
 * QuotaExceededError once its requests are placed, as a browser does when
 * a write passes the origin's quota (the error comes with the commit, not
 * with one request).
 */
function failNextPutWithQuota(): void {
  const proto = IDBObjectStore.prototype;
  const original = proto.put;
  proto.put = function (
    this: IDBObjectStore,
    ...args: [unknown, IDBValidKey?]
  ) {
    proto.put = original;
    const tx = this.transaction as unknown as {_abort(name: string): void};
    queueMicrotask(() => tx._abort('QuotaExceededError'));
    return original.apply(this, args);
  };
}

describe('quota handling', () => {
  // What a bulkPut over the quota rejects with, on Dexie 3.2.7 and 4.4.7
  // alike: a BulkError whose failures are the requests' AbortErrors; the
  // QuotaExceededError is only on the aborted transaction. `bulkPutSafe`
  // looks for AbortError + `.inner` QuotaExceededError, so it does not see
  // this as a quota error and does not evict (found by this test, not fixed
  // with the Dexie move: TASK T-809).
  it('a bulkPut over the quota rejects as a BulkError of AbortErrors', async () => {
    failNextPutWithQuota();
    const error = await db.posts.bulkPut(postsOf(7, 3, 100)).catch(e => e);
    expect(error.name).toBe('BulkError');
    expect(
      (error as {failures: Array<{name: string}>}).failures.map(f => f.name),
    ).toEqual(['AbortError', 'AbortError', 'AbortError']);
    expect(unwrapAbortError(error)).toEqual({name: 'BulkError'});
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
    await db.posts.bulkPut(postsOf(7, 10, 1));
    expect(await manager().rowNumberingIntact(7)).toBe(true);
    await db.posts.delete(5);
    expect(await manager().rowNumberingIntact(7)).toBe(false);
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
