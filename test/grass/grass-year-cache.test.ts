// @vitest-environment jsdom
/**
 * A Grass year over several visits, on a real IndexedDB: a past year is
 * complete only once its end was fetched, and the hours count every item
 * once however often a day is opened.
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Database} from '../../src/core/database';
import {DataManager} from '../../src/core/data-manager';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';
import type {Metric, TargetUser} from '../../src/types';

const user = {id: '7', name: 'U'} as unknown as TargetUser;
let db: Database;

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  localStorage.clear();
  document.body.dataset.currentUserTimeZone = 'Seoul';
  db = new Database();
  await db.open();
});

afterEach(async () => {
  vi.useRealTimers();
  db.close();
  await Dexie.delete('DanbooruGrassDB');
});

/** A server of timestamps, as Danbooru's date ranges read them. */
function serve(times: () => string[], count?: () => number | null) {
  const log: string[] = [];
  const fetch = vi.fn(async (raw: string) => {
    const url = new URL(raw, 'https://danbooru.donmai.us');
    const tags = url.searchParams.get('tags') ?? '';
    log.push(url.pathname);
    let body: unknown;
    if (url.pathname === '/counts/posts.json') {
      body = {counts: {posts: count ? count() : times().length}};
    } else {
      const range =
        url.searchParams.get('search[created_at]') ?? tags.split('date:')[1];
      const [from, to] = range.split('...');
      body = times()
        .filter(t => Date.parse(t) <= Date.now())
        .filter(t => t.slice(0, 10) >= from && t.slice(0, 10) < to)
        .reverse()
        .map(created_at => ({
          post_id: 1,
          user_id: 7,
          updater_id: 7,
          uploader_id: 7,
          created_at,
        }));
    }
    return {ok: true, status: 200, json: async () => body};
  });
  const limiter = {fetch, backoffRemainingMs: () => 0};
  return {dm: new DataManager(db, limiter as unknown as RateLimitedFetch), log};
}

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const day = (d: string) => `${d}T10:00:00.000+09:00`;

describe('a year that ended since the last visit', () => {
  const year = [
    '2026-03-01',
    '2026-12-09',
    '2026-12-15',
    '2026-12-20',
    '2026-12-31',
  ].map(day);

  it.each<Metric>(['approvals', 'notes', 'uploads'])(
    'fetches what followed the last visit: %s',
    async metric => {
      const {dm, log} = serve(() => year);
      at('2026-12-10T12:00:00Z');
      const before = await dm.getMetricData(metric, user, 2026);
      expect(Object.keys(before.daily)).toHaveLength(2);

      at('2027-01-05T12:00:00Z');
      const after = await dm.getMetricData(metric, user, 2026);
      expect(Object.keys(after.daily)).toHaveLength(5);
      expect(sum(after.hourly)).toBe(5);

      // Whole now: the next visit sends nothing.
      log.length = 0;
      await dm.getMetricData(metric, user, 2026);
      expect(log).toEqual([]);
    },
  );

  it('keeps an uploads year open while its count cannot be had', async () => {
    let count: number | null = null;
    const {dm, log} = serve(
      () => year,
      () => count,
    );
    at('2026-12-10T12:00:00Z');
    await dm.getMetricData('uploads', user, 2026);
    at('2027-01-05T12:00:00Z');
    const after = await dm.getMetricData('uploads', user, 2026);
    expect(Object.keys(after.daily)).toHaveLength(5);
    expect(await dm.checkYearCompletion('7', 'uploads', 2026)).toBe(false);

    count = 5;
    log.length = 0;
    await dm.getMetricData('uploads', user, 2026);
    expect(log).toEqual(['/counts/posts.json']);
    expect(await dm.checkYearCompletion('7', 'uploads', 2026)).toBe(true);
  });

  it("stays open while the account's zone is still in it", async () => {
    document.body.dataset.currentUserTimeZone = 'Eastern Time (US & Canada)';
    const {dm} = serve(() => [
      '2026-12-31T09:00:00.000-05:00',
      '2026-12-31T22:00:00.000-05:00',
    ]);
    at('2027-01-01T01:00:00Z'); // 20:00 on 31 December there
    await dm.getMetricData('notes', user, 2026);
    expect(await dm.checkYearCompletion('7', 'notes', 2026)).toBe(false);

    at('2027-01-02T01:00:00Z');
    const after = await dm.getMetricData('notes', user, 2026);
    expect(after.daily['2026-12-31']).toBe(2);
    expect(await dm.checkYearCompletion('7', 'notes', 2026)).toBe(true);
  });
});

describe('the hours of a day opened twice', () => {
  /** Ten uploads a day, 10:00 to 19:00, on the first ten days of June. */
  const times: string[] = [];
  for (let d = 1; d <= 10; d++) {
    for (let h = 10; h < 20; h++) {
      times.push(`2026-06-${String(d).padStart(2, '0')}T${h}:00:00.000+09:00`);
    }
  }

  it('count what came after the first visit, once', async () => {
    const {dm} = serve(() => times);
    let data;
    for (let d = 1; d <= 10; d++) {
      for (const clock of ['11:30', '19:30']) {
        at(`2026-06-${String(d).padStart(2, '0')}T${clock}:00+09:00`);
        data = await dm.getMetricData('uploads', user, 2026);
      }
    }
    expect(sum(Object.values(data!.daily))).toBe(100);
    expect(data!.hourly.slice(10, 20)).toEqual(new Array(10).fill(10));
  });

  it('are counted again when an earlier version lost some', async () => {
    const {dm} = serve(() => times);
    at('2026-06-20T12:00:00Z');
    await dm.getMetricData('uploads', user, 2026);
    // As written before v10: hours short of the days, without `until`.
    await db.hourly_stats.toCollection().modify(row => {
      delete row.until;
      if (row.hour >= 12) row.count = 0;
    });
    const data = await dm.getMetricData('uploads', user, 2026);
    expect(sum(data.hourly)).toBe(100);
  });

  it('are kept when an earlier version has them all', async () => {
    const {dm} = serve(() => times);
    at('2026-06-10T12:30:00+09:00');
    await dm.getMetricData('uploads', user, 2026);
    await db.hourly_stats.toCollection().modify(row => {
      delete row.until;
    });
    at('2026-06-20T12:00:00Z');
    const data = await dm.getMetricData('uploads', user, 2026);
    expect(sum(data.hourly)).toBe(100);
  });
});

describe('the monthly totals of a stored year', () => {
  const year = ['2025-01-31', '2025-12-01', '2025-12-31'].map(day);
  const totals = (jan: number, dec: number) => [
    jan,
    ...new Array<number>(10).fill(0),
    dec,
  ];

  it('reads a complete year, and sends nothing', async () => {
    const {dm, log} = serve(() => year);
    at('2026-12-10T12:00:00Z');
    expect(await dm.storedMonthTotals('notes', user, 2025)).toBeNull();
    await dm.getMetricData('notes', user, 2025);
    log.length = 0;
    expect(await dm.storedMonthTotals('notes', user, 2025)).toEqual(
      totals(1, 2),
    );
    expect(log).toEqual([]);
  });

  it('counts the synced posts for the uploads of a year never opened', async () => {
    const {dm, log} = serve(() => year);
    at('2026-12-10T12:00:00Z');
    const rows = [day('2024-12-31'), ...year, day('2026-01-01')];
    await db.posts.bulkPut(
      rows.map((created_at, i) => ({
        id: i + 1,
        no: i + 1,
        uploader_id: 7,
        created_at,
      })) as never,
    );
    // Rows without a finished sync may lack some.
    expect(await dm.storedMonthTotals('uploads', user, 2025)).toBeNull();

    await db.sync_meta.put({userId: 7, timeZone: 'Seoul'} as never);
    localStorage.setItem('danbooru_grass_last_sync_7', '2026-12-09');
    expect(await dm.storedMonthTotals('uploads', user, 2025)).toEqual(
      totals(1, 2),
    );
    // They say nothing of the approvals.
    expect(await dm.storedMonthTotals('approvals', user, 2025)).toBeNull();
    expect(log).toEqual([]);
  });
});
