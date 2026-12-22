import {CONFIG, DAY_MS} from '../config';
import {createLogger} from './logger';
import {zonedDateString} from './account-time-zone';
import type {RateLimitedFetch} from './rate-limiter';
import {patchSyncMeta, readSyncMeta, viewerTimeZone} from './sync-meta';
import {
  classifySyncFetchError,
  SYNC_PAGE_MAX_ATTEMPTS,
  syncRetryDelayMs,
} from './fetch-retry';
import type {
  Metric,
  MetricData,
  TargetUser,
  GrassSettings,
  DanbooruPost,
} from '../types';

const log = createLogger('DataManager');

/** A daily count entry stored in IndexedDB. */
interface DailyEntry {
  id: string;
  userId: string;
  date: string;
  count: number;
}

/** An approval detail entry stored in IndexedDB. */
interface ApprovalDetailEntry {
  id: string;
  userId: string;
  post_list: number[];
}

/** An hourly stats entry stored in IndexedDB. */
interface HourlyStatEntry {
  id: string;
  userId: string;
  metric: Metric;
  year: number;
  hour: number;
  count: number;
  /**
   * The newest timestamp (ms) the year's hours include; the next delta
   * counts what came after it. Missing on rows written before v10, which
   * left out everything after the first visit of a day.
   */
  until?: number;
}

/**
 * The rule a past year is marked complete under. Before v10 (no `rule`) a
 * year with anything cached was marked without fetching what followed the
 * last visit, and an uploads year even when its count could not be had, so
 * those marks no longer stand and the year is checked once more.
 */
const YEAR_COMPLETION_RULE = 2;

/** What the uploads count said about a past year's cached days. */
type YearCheck = 'match' | 'mismatch' | 'unknown';

/** The tables a user's Grass cache lives in (`clearCache`, T-606). */
const GRASS_TABLES = [
  'uploads',
  'approvals',
  'approvals_detail',
  'notes',
  'completed_years',
  'hourly_stats',
] as const;

/**
 * A Grass cache not opened for this long is dropped (decision G-6): 90
 * days. Written out rather than from `DAY_MS`, which a module-load
 * constant would read before a test's `config` mock could supply it.
 */
export const GRASS_CACHE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/** localStorage: when the Grass cache sweep last ran (T-606). */
const GRASS_SWEEP_KEY = 'di.grassCache.sweptAt';

/**
 * Whether a daily sweep stamped under `key` is due, claiming it if so. The
 * stamp is written before the sweep, so a sweep that fails does not run
 * again on every open, and a second tab opened at the same time usually
 * skips it. Due when the stamp cannot be read. Shared by the tag pages'
 * cache sweep (T-309) and Grass's (T-606).
 */
export function claimDailySweep(key: string, now: number): boolean {
  try {
    const last = Number(localStorage.getItem(key));
    const age = now - last;
    if (last > 0 && age >= 0 && age < DAY_MS) return false;
    localStorage.setItem(key, String(now));
  } catch {
    // Storage unavailable: sweep anyway.
  }
  return true;
}

/**
 * The hour of a Danbooru timestamp as written (`YYYY-MM-DDTHH:MM:SS…±hh:mm`).
 * Danbooru writes timestamps in the viewer's account time zone, the zone a
 * Grass day is read in (the first ten characters), so a post's hour and its
 * day agree; `Date#getHours` would read the hour in the browser's zone
 * (T-702). NaN when the string has no hour.
 */
function timestampHour(timestamp: string): number {
  const match = /^\d{4}-\d{2}-\d{2}T(\d{2})/.exec(timestamp);
  return match ? Number(match[1]) : Number.NaN;
}

/**
 * The current year in the viewer's account zone, the calendar Danbooru
 * dates activity by. On 1 January the browser can be in the new year while
 * the account's old one still has hours to go.
 */
function accountYear(): number {
  const today = zonedDateString(Date.now());
  return today ? Number(today.slice(0, 4)) : new Date().getFullYear();
}

/**
 * Up to when hours without an `until` (written before v10) were counted,
 * read from a refetch of the last cached day: that day held `last.count`
 * items then, so its oldest ones that many are the counted ones.
 */
function countedUntil(items: ApiItem[], dateKey: string, last: ApiItem) {
  const at = (day: (d: string) => boolean) =>
    items
      .map(i => String(i[dateKey] || i['created_at']))
      .filter(raw => day(raw.slice(0, 10)))
      .map(raw => Date.parse(raw) || 0)
      .sort((a, b) => a - b);
  const lastDay = at(d => d === last['date']);
  if (lastDay.length > 0) {
    return lastDay[Math.min(Number(last['count']) || 1, lastDay.length) - 1];
  }
  return at(d => d < last['date']).pop() ?? 0;
}

/** A raw API item with dynamic shape from Danbooru endpoints. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ApiItem = Record<string, any>;

/**
 * `/counts/posts.json` answered without a number — `{"counts":{"posts":null}}`
 * with HTTP 200 when Danbooru could not finish the count in time. It is not
 * a 0, and asking again soon does not help: the server caches that `null`
 * for 5 minutes (`app/logical/post_query.rb`).
 */
export class CountUnavailableError extends Error {
  constructor(readonly tags: string) {
    super('Count unavailable: the server returned no number');
    this.name = 'CountUnavailableError';
  }
}

/**
 * Fetches the total post count for a given tag query via
 * `/counts/posts.json`. Throws `Error('HTTP <status>')` on an HTTP error and
 * {@link CountUnavailableError} when the reply holds no number.
 *
 * Standalone form for services that do not extend `DataManager` (e.g.
 * `TagAnalyticsDataService`). Subclasses of `DataManager` should prefer
 * the instance method `this.fetchRemoteCount(tags)` which delegates here.
 */
export async function fetchRemoteCount(
  rateLimiter: RateLimitedFetch,
  tags: string,
): Promise<number> {
  const url = `/counts/posts.json?tags=${encodeURIComponent(tags)}`;
  const resp = await rateLimiter.fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const json: ApiItem = await resp.json();
  const count: unknown = json?.['counts']?.['posts'];
  if (typeof count !== 'number') throw new CountUnavailableError(tags);
  return count;
}

/** How long a user's row count is reused; bounds what another tab's sync
 *  can go unseen. */
const ROW_COUNT_MEMO_MS = 10_000;

type RowCounts = Map<number, {at: number; value: Promise<number>}>;

const rowCounts = new WeakMap<object, RowCounts>();

/** The page's row counts of a database, by user. */
function rowCountsOf(db: object): RowCounts {
  let counts = rowCounts.get(db);
  if (!counts) {
    counts = new Map();
    rowCounts.set(db, counts);
  }
  return counts;
}

/**
 * Handles API requests and caching via Dexie.js.
 */
export class DataManager {
  baseUrl: string;
  // Dexie instance typed as any: dynamic schema accessed via table names at runtime
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  rateLimiter: RateLimitedFetch;

  /**
   * Initializes the DataManager.
   * @param {Database} db The Dexie database instance.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(db: any, rateLimiter: RateLimitedFetch) {
    this.baseUrl = window.location.origin;
    this.db = db;
    // Always the tab's one limiter (main.ts). A manager with a bucket of its
    // own would ignore the multi-tab split and the 429 pause, and double
    // the tab's rate alongside the shared one (G-1).
    this.rateLimiter = rateLimiter;
  }

  /**
   * How many rows a user has, counted once for the callers that ask within
   * {@link ROW_COUNT_MEMO_MS} (the count walks the index: a large account's
   * took 30-70 ms, six or seven times a dashboard open). Shared by the
   * page's managers; {@link forgetRowCount} drops it when the rows change.
   */
  rowCount(uploaderId: number): Promise<number> {
    const counts = rowCountsOf(this.db);
    const hit = counts.get(uploaderId);
    if (hit && Date.now() - hit.at < ROW_COUNT_MEMO_MS) return hit.value;
    const entry = {
      at: Date.now(),
      value: Promise.resolve(
        this.db.posts.where('uploader_id').equals(uploaderId).count(),
      ) as Promise<number>,
    };
    counts.set(uploaderId, entry);
    entry.value.catch(() => {
      if (counts.get(uploaderId) === entry) counts.delete(uploaderId);
    });
    return entry.value;
  }

  protected forgetRowCount(uploaderId: number): void {
    rowCountsOf(this.db).delete(uploaderId);
  }

  /**
   * Whether a user's rows are numbered without a gap: their count equals
   * the highest `no` (T-404, audit DA-07). Index reads only — a count on
   * `uploader_id` and the last key of `[uploader_id+no]`. A user without
   * rows is intact. A gap means rows went missing below the newest one
   * (a ghost prune, an old bug): the local pies would undercount, the
   * Grass would miss days (T-601), and only a sync from the start can
   * fill it. Here rather than on AnalyticsDataManager so Grass can ask.
   */
  async rowNumberingIntact(uploaderId: number): Promise<boolean> {
    const count = await this.rowCount(uploaderId);
    if (count === 0) return true;
    const last = await this.db.posts
      .where('[uploader_id+no]')
      .between([uploaderId, -Infinity], [uploaderId, Infinity])
      .last();
    return last?.no === count;
  }

  /**
   * Whether this user's synced `posts` rows can stand for their uploads
   * (T-601): a completed sync on record and none under way or marked for a
   * full one, no gap in the numbering, and rows written in the time zone
   * the page uses now — `created_at` carries the viewer's Danbooru zone,
   * and Grass keys a day by its first ten characters. Throws when the page
   * has no `localStorage` (the caller treats that as "no").
   */
  private async syncedPostsUsable(uploaderId: number): Promise<boolean> {
    if (!this.db.posts || !this.db.sync_meta) return false;
    const meta = await readSyncMeta(this.db, uploaderId);
    if (!meta || meta.syncStartedAt !== undefined || meta.needsFullSync) {
      return false;
    }
    if (!meta.timeZone || meta.timeZone !== viewerTimeZone()) return false;
    if (!localStorage.getItem(`danbooru_grass_last_sync_${uploaderId}`)) {
      return false;
    }
    return this.rowNumberingIntact(uploaderId);
  }

  /**
   * Fills a year of the uploads Grass from the synced `posts` rows instead
   * of paging `/posts.json` (T-601, audit DA-25): only for a year with
   * nothing cached, and only when {@link syncedPostsUsable}. The rows are
   * the user's with `created_at` in [startDate, endDate) by its date part —
   * the posts `date:<startDate>...<endDate>` finds in the viewer's zone —
   * keyed and hour-counted as {@link fetchAndPersistYear} does the API's
   * items, and written to the same tables in one transaction. What follows
   * is the usual path: a past year's integrity count checks the sum (a
   * mismatch refetches the year), the current year fetches from its last
   * day on. Any failure leaves the year to the API.
   * @return true when it wrote the year
   */
  private async fillUploadsYearFromPosts(args: {
    userInfo: TargetUser;
    userIdVal: string;
    year: number;
    startDate: string;
    endDate: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    table: any;
  }): Promise<boolean> {
    const {userInfo, userIdVal, year, startDate, endDate, table} = args;
    const uploaderId = Number.parseInt(userInfo.id ?? '', 10);
    if (!uploaderId) return false;
    try {
      if (!(await this.syncedPostsUsable(uploaderId))) return false;
      const cached = await table
        .where('id')
        .between(
          `${userIdVal}_${startDate}`,
          `${userIdVal}_${year}-12-31￿`,
          true,
          true,
        )
        .last();
      if (cached) return false;

      const daily = new Map<string, number>();
      const hourly = new Array<number>(24).fill(0);
      let until = 0;
      await this.db.posts
        .where('[uploader_id+created_at]')
        .between([uploaderId, startDate], [uploaderId, endDate], true, false)
        .each((p: {created_at: string}) => {
          const date = String(p.created_at).slice(0, 10);
          daily.set(date, (daily.get(date) ?? 0) + 1);
          const hour = timestampHour(String(p.created_at));
          if (hour >= 0 && hour < 24) hourly[hour]++;
          until = Math.max(until, Date.parse(p.created_at) || 0);
        });
      if (daily.size === 0) return false;

      const days: DailyEntry[] = [...daily].map(([date, count]) => ({
        id: `${userIdVal}_${date}`,
        userId: userIdVal,
        date,
        count,
      }));
      const hours: HourlyStatEntry[] = hourly.map((count, h) => ({
        id: `${userIdVal}_uploads_${year}_${String(h).padStart(2, '0')}`,
        userId: userIdVal,
        metric: 'uploads',
        year,
        hour: h,
        count,
        until,
      }));
      await this.db.transaction(
        'rw',
        [table, this.db.hourly_stats],
        async () => {
          await table.bulkPut(days);
          await this.db.hourly_stats.bulkPut(hours);
        },
      );
      log.debug('Uploads year filled from synced posts', {
        year,
        days: days.length,
      });
      return true;
    } catch (e: unknown) {
      log.debug('Uploads year left to the API', {year, error: e});
      return false;
    }
  }

  /**
   * Fetches detail data for a single post (for hover preview cards). Uses a
   * minimal `only` parameter and returns the raw API response object.
   *
   * @param postId The post ID
   * @return The raw API post object, or null on failure
   */
  async fetchPostDetails(postId: number): Promise<DanbooruPost | null> {
    try {
      const url = `/posts/${postId}.json?only=id,created_at,score,fav_count,rating,media_asset[variants],preview_file_url,tag_string_artist,tag_string_copyright,tag_string_character`;
      const resp = await this.rateLimiter.fetch(url);
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data && data.id) return data;
    } catch (e) {
      log.warn(`Failed to fetch post details for post ${postId}`, {error: e});
    }
    return null;
  }

  /**
   * Retrieves cached statistics for a given user and key.
   *
   * When `maxAgeMs` is provided, records older than that age (relative to
   * `record.updated_at`) are treated as cache misses and return null —
   * callers then refetch and overwrite. This is the count-cache TTL path
   * used by /counts/posts.json-derived distributions (v9.6); pre-v9.6
   * callers pass nothing and get the original "trust cache until reset"
   * behaviour.
   *
   * @param {string} key The unique key for the stats (e.g., 'rating_dist').
   * @param {string|number} userId The user's ID.
   * @param {number} [maxAgeMs] Optional age cap in milliseconds.
   * @return {Promise<unknown>} The cached data or null if not found / expired.
   */
  async getStats(
    key: string,
    userId: string | number,
    maxAgeMs?: number,
  ): Promise<unknown> {
    try {
      const record = await this.db.piestats.get({key, userId});
      if (!record) return null;
      if (maxAgeMs !== undefined && record.updated_at) {
        const age = Date.now() - new Date(record.updated_at).getTime();
        // Negative ages (future-dated, clock skew) also miss so a corrupt
        // timestamp does not pin a stale value forever.
        if (age < 0 || age > maxAgeMs) return null;
      }
      return record.data;
    } catch (e: unknown) {
      log.warn('Failed to load stats cache', {error: e});
      return null;
    }
  }

  /**
   * Saves statistics to the cache.
   * @param {string} key The unique key for the stats.
   * @param {string|number} userId The user's ID.
   * @param {unknown} data The data to cache.
   * @return {Promise<void>}
   */
  async saveStats(
    key: string,
    userId: string | number,
    data: unknown,
  ): Promise<void> {
    try {
      await this.db.piestats.put({
        key,
        userId,
        data,
        updated_at: new Date().toISOString(),
      });
    } catch (e: unknown) {
      log.warn('Failed to save stats cache', {error: e});
    }
  }

  /**
   * Retrieves GrassApp layout settings for a specific user.
   * @param {string|number} userId The user's ID.
   * @return {Promise<GrassSettings|null>} The settings (width, xOffset) or null.
   */
  async getGrassSettings(
    userId: string | number,
  ): Promise<GrassSettings | null> {
    if (!userId) return null;
    try {
      return await this.db.grass_settings.get(userId.toString());
    } catch (e: unknown) {
      log.warn('Failed to load grass settings', {error: e});
      return null;
    }
  }

  /**
   * Saves GrassApp layout settings for a specific user.
   * @param {string|number} userId The user's ID.
   * @param {Record<string, unknown>} settings The settings to save.
   * @return {Promise<void>}
   */
  async saveGrassSettings(
    userId: string | number,
    settings: Record<string, unknown>,
  ): Promise<void> {
    if (!userId) return;
    try {
      await this.db.grass_settings.put({
        userId: userId.toString(),
        ...settings,
        updated_at: new Date().toISOString(),
      });
    } catch (e: unknown) {
      log.warn('Failed to save grass settings', {error: e});
    }
  }

  /**
   * Checks if a year is already marked as complete for a specific user and metric.
   * @param {string} userId
   * @param {Metric} metric
   * @param {number} year
   * @return {Promise<boolean>}
   */
  async checkYearCompletion(
    userId: string,
    metric: Metric,
    year: number,
  ): Promise<boolean> {
    const id = `${userId}_${metric}_${year}`;
    try {
      const record = await this.db.completed_years.get(id);
      return record?.rule === YEAR_COMPLETION_RULE;
    } catch (e: unknown) {
      log.warn('Failed to check year completion status', {error: e});
      return false;
    }
  }

  /**
   * Sum of a metric's cached daily counts over an inclusive date range.
   *
   * Rows are keyed `${userId}_${date}`, so a range read is a prefix scan on
   * the primary key. Callers must decide for themselves whether the cache is
   * trustworthy for the range — a 0 here means "no rows", which is only the
   * same as "no activity" once the year is known complete.
   *
   * @param {Metric} metric Which daily table to read.
   * @param {string} userId The `userId` half of the row key.
   * @param {string} startDate Inclusive `YYYY-MM-DD` lower bound.
   * @param {string} endDate Inclusive `YYYY-MM-DD` upper bound.
   * @return {Promise<number>} Summed counts (0 when nothing is cached).
   */
  async sumDailyCounts(
    metric: Metric,
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<number> {
    const table = this.db[metric];
    if (!table) return 0;
    try {
      const rows: DailyEntry[] = await table
        .where('id')
        .between(
          `${userId}_${startDate}`,
          `${userId}_${endDate}\uffff`,
          true,
          true,
        )
        .toArray();
      return rows.reduce((sum, row) => sum + (row.count || 0), 0);
    } catch (e: unknown) {
      log.warn('Failed to sum daily counts', {error: e, metric});
      return 0;
    }
  }

  /**
   * The twelve monthly totals of a past year, from what the browser already
   * holds; no request is sent. The year's own daily counts once it is marked
   * complete (a part-fetched year would pass its missing days off as quiet
   * ones), else, for uploads, the synced posts when they can stand for it.
   * @return null when neither does.
   */
  async storedMonthTotals(
    metric: Metric,
    user: TargetUser,
    year: number,
  ): Promise<number[] | null> {
    const userId = user.id || user.name;
    if (!userId) return null;
    const totals = new Array<number>(12).fill(0);
    const add = (date: string, count: number) => {
      totals[Number(date.slice(5, 7)) - 1] += count;
    };
    try {
      if (await this.checkYearCompletion(userId, metric, year)) {
        const rows: DailyEntry[] = await this.db[metric]
          .where('id')
          .between(
            `${userId}_${year}-01-01`,
            `${userId}_${year}-12-31\uffff`,
            true,
            true,
          )
          .toArray();
        for (const row of rows) add(row.date, row.count || 0);
        return totals;
      }
      const uploaderId = Number.parseInt(user.id ?? '', 10);
      if (metric !== 'uploads' || !uploaderId) return null;
      if (!(await this.syncedPostsUsable(uploaderId))) return null;
      // The index holds the date: no row is read.
      const keys = (await this.db.posts
        .where('[uploader_id+created_at]')
        .between(
          [uploaderId, `${year}-01-01`],
          [uploaderId, `${year + 1}-01-01`],
          true,
          false,
        )
        .keys()) as unknown as Array<[number, string]>;
      for (const [, createdAt] of keys) add(createdAt, 1);
      return totals;
    } catch (e: unknown) {
      log.debug('Could not read a stored year', {error: e, metric, year});
      return null;
    }
  }

  /**
   * Marks a year as complete for a specific user and metric.
   * @param {string} userId
   * @param {Metric} metric
   * @param {number} year
   */
  async markYearComplete(
    userId: string,
    metric: Metric,
    year: number,
  ): Promise<void> {
    try {
      await this.db.completed_years.put({
        id: `${userId}_${metric}_${year}`,
        userId,
        metric,
        year,
        timestamp: Date.now(),
        rule: YEAR_COMPLETION_RULE,
      });
    } catch (e: unknown) {
      log.warn('Failed to mark year complete', {error: e});
    }
  }

  /**
   * Fetches metric data for a specific year, leveraging caching and
   * efficient fetching strategies. Supports 'uploads', 'approvals', and
   * 'notes' metrics. Orchestrator only — the five private helpers below
   * (resolveMetricFetchConfig → runUploadsIntegrityCheck →
   * loadCachedYearState → fetchAndPersistYear → loadYearResultFromCache)
   * carry the actual logic.
   *
   * @param {Metric} metric - The metric type ('uploads' | 'approvals' | 'notes').
   * @param {TargetUser} userInfo - The target user's profile information.
   * @param {number} year - The specific year to fetch data for (e.g., 2026).
   * @param {Function|null} [onProgress=null] - Optional callback for reporting fetch progress (count).
   * @return {Promise<MetricData>} Returns an object containing daily counts map and hourly distribution array.
   */
  async getMetricData(
    metric: Metric,
    userInfo: TargetUser,
    year: number,
    onProgress: ((count: number) => void) | null = null,
  ): Promise<MetricData> {
    try {
      const cfg = this.resolveMetricFetchConfig(metric, userInfo, year);
      if (cfg === null) return {} as MetricData;
      const userIdVal = userInfo.id || userInfo.name;
      const isYearCompleteCache = await this.checkYearCompletion(
        userIdVal,
        metric,
        year,
      );

      if (!isYearCompleteCache) {
        await this.dropYearWithLostHours(cfg.table, userIdVal, metric, year);
      }

      // A year with nothing cached comes from the synced posts when they can
      // stand for it (T-601); the integrity count below then checks a past
      // year, and the current year fetches only what followed.
      if (metric === 'uploads' && !isYearCompleteCache) {
        await this.fillUploadsYearFromPosts({
          userInfo,
          userIdVal,
          year,
          startDate: cfg.startDate,
          endDate: cfg.endDate,
          table: cfg.table,
        });
      }

      const check = await this.runUploadsIntegrityCheck({
        metric,
        year,
        normalizedName: cfg.normalizedName,
        table: cfg.table,
        userIdVal,
        startDate: cfg.startDate,
        isYearCompleteCache,
      });

      const state = await this.loadCachedYearState({
        table: cfg.table,
        userIdVal,
        startDate: cfg.startDate,
        year,
        metric,
        check,
        isYearCompleteCache,
      });

      if (!isYearCompleteCache) {
        await this.fetchAndPersistYear({
          cfg,
          metric,
          year,
          userInfo,
          userIdVal,
          state,
          check,
          onProgress,
        });
      }

      return this.loadYearResultFromCache({
        table: cfg.table,
        userIdVal,
        startDate: cfg.startDate,
        year,
        metric,
        isYearCompleteCache,
        hourlyCounts: state.hourlyCounts,
      });
    } catch (e: unknown) {
      log.error('Metric data fetch failed', {error: e});
      throw e; // Propagate error to UI
    }
  }

  /**
   * Resolve the per-metric API endpoint + IndexedDB store + base query
   * params. The `/posts.json` endpoint caps at 200/page; the other two
   * endpoints allow up to 1000. Throws for the `notes` metric when
   * `userInfo.id` is missing (the .json endpoint requires it).
   */
  private resolveMetricFetchConfig(
    metric: Metric,
    userInfo: TargetUser,
    year: number,
  ): {
    endpoint: string;
    storeName: string;
    dateKey: string;
    idKey: string;
    params: Record<string, unknown>;
    normalizedName: string;
    startDate: string;
    endDate: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    table: any;
  } | null {
    const startDate = `${year}-01-01`;
    const endDate = `${year + 1}-01-01`;
    const normalizedName = (userInfo.name || '').replace(/ /g, '_');
    const params: Record<string, unknown> = {
      limit: metric === 'uploads' ? 200 : 1000,
    };
    let endpoint = '';
    let storeName = '';
    const dateKey = 'created_at';
    let idKey = '';

    switch (metric) {
      case 'uploads':
        endpoint = '/posts.json';
        storeName = 'uploads';
        idKey = 'uploader_id';
        params['only'] = 'uploader_id,created_at';
        break;
      case 'approvals':
        endpoint = '/post_approvals.json';
        storeName = 'approvals';
        idKey = 'user_id';
        params['search[user_id]'] = userInfo.id;
        params['only'] = 'id,post_id,created_at';
        break;
      case 'notes':
        if (!userInfo.id) throw new Error('User ID required for Notes');
        endpoint = '/note_versions.json';
        storeName = 'notes';
        idKey = 'updater_id';
        params['search[updater_id]'] = userInfo.id;
        params['only'] = 'updater_id,created_at';
        break;
      default:
        // Unknown metric: signal "no config, return empty MetricData".
        // Preserves the original getMetricData contract of swallowing
        // unsupported metrics rather than throwing — older callers may
        // pass synthetic metric strings during onboarding.
        return null;
    }

    return {
      endpoint,
      storeName,
      dateKey,
      idKey,
      params,
      normalizedName,
      startDate,
      endDate,
      table: this.db[storeName],
    };
  }

  /**
   * Past-year uploads-only integrity check: compare the remote count
   * (via `/counts/posts.json`) against the local Dexie sum. On mismatch,
   * delete this year's local rows, so the year is fetched whole
   * downstream. `'unknown'` when there is nothing to check or the count
   * cannot be had — a network error, or a `null` count
   * ({@link CountUnavailableError}, which used to read as 0 and wipe the
   * year) — the cache is still usable, just possibly stale, and the year
   * is not marked complete over it.
   */
  private async runUploadsIntegrityCheck(args: {
    metric: Metric;
    year: number;
    normalizedName: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    table: any;
    userIdVal: string;
    startDate: string;
    isYearCompleteCache: boolean;
  }): Promise<YearCheck> {
    const {
      metric,
      year,
      normalizedName,
      table,
      userIdVal,
      startDate,
      isYearCompleteCache,
    } = args;
    if (isYearCompleteCache || metric !== 'uploads' || year >= accountYear()) {
      return 'unknown';
    }

    try {
      // Align Remote check to strict year (Dec 31st) to match Local check
      const strictEndDate = `${year + 1}-01-01`;
      const checkRange = `${startDate}...${strictEndDate}`;
      const queryTags = `user:${normalizedName} date:${checkRange}`;

      const remoteCount = await this.fetchRemoteCount(queryTags);

      // Align Local check to match Remote (wide) range. Cursor iteration:
      // sum counts without loading all records into memory.
      const matchedEndDate = `${year}-12-31`;
      let localCount = 0;
      await table
        .where('id')
        .between(
          `${userIdVal}_${startDate}`,
          `${userIdVal}_${matchedEndDate}\uffff`,
          true,
          true, // Inclusive to match Remote's "..." behavior on Jan 1st
        )
        .each((cur: ApiItem) => {
          localCount += cur['count'] || 0;
        });

      if (remoteCount === localCount) return 'match';

      log.warn(`Data mismatch detected for ${year}, forcing full sync`, {
        remoteCount,
        localCount,
      });

      // Safe Deletion: Strictly delete up to Dec 31st of this year.
      // Using endDate (Jan 1st next year) + \uffff would also delete
      // "YYYY+1-01-01" because "YYYY+1-01-01" < "YYYY+1-01-01\uffff".
      const deleteEndDate = `${year}-12-31`;
      await table
        .where('id')
        .between(
          `${userIdVal}_${startDate}`,
          `${userIdVal}_${deleteEndDate}\uffff`,
          true,
          true,
        )
        .delete();

      return 'mismatch';
    } catch (e: unknown) {
      log.warn('Integrity check failed (Network/API), proceeding with cache', {
        error: e,
      });
      return 'unknown';
    }
  }

  /**
   * Drops a year's cached days when its hours were counted before v10 and
   * miss some of them (the hours froze at the first visit of each day), so
   * the year is filled or fetched whole again. Such hours carry no `until`
   * and add up to less than the days; hours that add up are kept.
   */
  private async dropYearWithLostHours(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    table: any,
    userIdVal: string,
    metric: Metric,
    year: number,
  ): Promise<void> {
    const hours: HourlyStatEntry[] = await this.db.hourly_stats
      .where('id')
      .between(
        `${userIdVal}_${metric}_${year}_00`,
        `${userIdVal}_${metric}_${year}_24`,
        true,
        false,
      )
      .toArray();
    if (hours.some(h => h.until !== undefined)) return;
    const days = await this.sumDailyCounts(
      metric,
      userIdVal,
      `${year}-01-01`,
      `${year}-12-31`,
    );
    if (days === 0 || days === hours.reduce((sum, h) => sum + h.count, 0)) {
      return;
    }
    log.info('Hourly counts incomplete, fetching the year again', {
      metric,
      year,
    });
    await table
      .where('id')
      .between(
        `${userIdVal}_${year}-01-01`,
        `${userIdVal}_${year}-12-31\uffff`,
        true,
        true,
      )
      .delete();
  }

  /**
   * Look up the last cached entry for this user/year and seed the
   * hourly-counts array from Dexie so the fetch loop can do delta merges
   * without double-counting. Skipped (returns the empty initial state)
   * when the count did not match or the year is fully cached.
   */
  private async loadCachedYearState(args: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    table: any;
    userIdVal: string;
    startDate: string;
    year: number;
    metric: Metric;
    check: YearCheck;
    isYearCompleteCache: boolean;
  }): Promise<{
    fetchFromDate: string | null;
    lastEntry: ApiItem | null;
    hourlyCounts: number[];
    hourlyUntil: number;
  }> {
    const {
      table,
      userIdVal,
      startDate,
      year,
      metric,
      check,
      isYearCompleteCache,
    } = args;
    const hourlyCounts = new Array<number>(24).fill(0);
    let hourlyUntil = 0;
    let lastEntry: ApiItem | null = null;
    let fetchFromDate: string | null = null;

    if (check !== 'mismatch' && !isYearCompleteCache) {
      lastEntry = await table
        .where('id')
        .between(
          `${userIdVal}_${startDate}`,
          `${userIdVal}_${year}-12-31\uffff`,
          true,
          true,
        )
        .last();

      const existingHourlyStats: Array<{
        hour: number;
        count: number;
        until?: number;
      }> = await this.db.hourly_stats
        .where('id')
        .between(
          `${userIdVal}_${metric}_${year}_00`,
          `${userIdVal}_${metric}_${year}_24`,
          true,
          false,
        )
        .toArray();

      // Without a cached day the year is fetched whole: counted from 0.
      if (lastEntry && existingHourlyStats.length > 0) {
        existingHourlyStats.forEach(stat => {
          if (stat.hour >= 0 && stat.hour < 24) {
            hourlyCounts[stat.hour] = stat.count;
          }
          hourlyUntil = Math.max(hourlyUntil, stat.until ?? 0);
        });
      }
    }

    if (lastEntry) {
      // A past year whose uploads count agrees needs nothing more: Jan 1
      // of the next year marks that. Any other year, past or current,
      // continues from the last entry, less a 3-day safety buffer.
      if (check === 'match') {
        fetchFromDate = `${year + 1}-01-01`;
      } else {
        const lastDate = new Date(lastEntry['date']);
        lastDate.setDate(lastDate.getDate() - 3);
        fetchFromDate = lastDate.toISOString().slice(0, 10);
      }
    }

    return {fetchFromDate, lastEntry, hourlyCounts, hourlyUntil};
  }

  /**
   * Build the server-side range query, run the paginated fetch, aggregate
   * the raw items into daily counts + an hourly histogram (delta-merged
   * with the existing hourlyCounts so days in the overlap window aren't
   * double-counted), and atomically upsert daily/approvals_detail/
   * hourly_stats. Marks a past year complete once its days are whole: the
   * count agreed, or everything it can lack was just fetched.
   *
   * Mutates `state.hourlyCounts` in place — the orchestrator's final
   * cache read picks up the merged values.
   */
  private async fetchAndPersistYear(args: {
    cfg: {
      endpoint: string;
      params: Record<string, unknown>;
      dateKey: string;
      idKey: string;
      normalizedName: string;
      startDate: string;
      endDate: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      table: any;
    };
    metric: Metric;
    year: number;
    userInfo: TargetUser;
    userIdVal: string;
    state: {
      fetchFromDate: string | null;
      lastEntry: ApiItem | null;
      hourlyCounts: number[];
      hourlyUntil: number;
    };
    check: YearCheck;
    onProgress: ((count: number) => void) | null;
  }): Promise<void> {
    const {cfg, metric, year, userInfo, userIdVal, state, check, onProgress} =
      args;
    const {
      endpoint,
      params,
      dateKey,
      idKey,
      normalizedName,
      startDate,
      endDate,
      table,
    } = cfg;
    const {fetchFromDate, lastEntry, hourlyCounts, hourlyUntil} = state;

    // [Strategy B] Server-side range filtering. Narrow endDate when we
    // have cached data for the current year — fetching to Jan 1 of NEXT
    // year forces the API to scan months of empty range.
    //
    // Symmetric ±3-day window around today:
    //   - Backward: the existing `lastEntry - 3 days` rollback (in
    //     loadCachedYearState) catches mis-aligned rows near the cache
    //     boundary.
    //   - Forward: +3 days catches (1) any future-dated posts (rare
    //     but possible — backend queueing / clock skew / rating
    //     review) and (2) any browser↔Danbooru timezone offset.
    //     Danbooru's `date:A...B` is upper-bound-exclusive AND
    //     evaluated in the user's configured TZ, while
    //     `toISOString()` serializes in UTC — so when the Danbooru TZ
    //     is ahead of UTC (e.g. KST = UTC+9), a +1 UTC cutoff falls on
    //     the very day the user is uploading and silently excludes
    //     today's posts. +3 days absorbs both concerns.
    const rangeStart = fetchFromDate || startDate;
    let effectiveEndDate = endDate;
    if (lastEntry && year === accountYear()) {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() + 3);
      effectiveEndDate = cutoff.toISOString().slice(0, 10);
    }
    const fetchRange = `${rangeStart}...${effectiveEndDate}`;

    if (metric === 'uploads') {
      params['tags'] = `user:${normalizedName} date:${fetchRange}`;
    } else if (metric === 'notes' || metric === 'approvals') {
      params['search[created_at]'] = fetchRange;
    }

    // Delta fetch: we have cached data and are only fetching a small
    // range. Use batch size 1 to avoid wasted parallel requests that
    // return empty pages.
    const isDeltaFetch = !!lastEntry;
    // A past year whose count agrees asks from Jan 1 of the next year to that same day,
    // an empty range (`a...b` excludes b): nothing to fetch (T-601 — a year
    // filled from the synced posts lands here after its integrity count).
    const items =
      rangeStart >= effectiveEndDate
        ? []
        : await this.fetchAllPages(
            endpoint,
            params,
            null,
            dateKey,
            'desc',
            onProgress,
            isDeltaFetch,
          );

    const dailyCounts: Record<string, {count: number; postList: number[]}> = {};
    const seenUntil =
      lastEntry && hourlyUntil === 0
        ? countedUntil(items, dateKey, lastEntry)
        : hourlyUntil;
    let until = seenUntil;

    items.forEach((item: ApiItem) => {
      const rawDate = item[dateKey] || item['created_at'];
      if (!rawDate) return;

      // Strict User ID Check
      if (
        userInfo.id &&
        item[idKey] &&
        String(item[idKey]) !== String(userInfo.id)
      ) {
        log.warn('ID mismatch, skipping item', {
          expected: userInfo.id,
          got: item[idKey],
          itemDate: rawDate,
        });
        return;
      }

      const dateStr = String(rawDate).slice(0, 10);
      if (!dailyCounts[dateStr]) {
        dailyCounts[dateStr] = {count: 0, postList: []};
      }
      dailyCounts[dateStr].count += 1;
      if (item['post_id']) {
        dailyCounts[dateStr].postList.push(item['post_id']);
      }

      // The cached hours already hold everything up to `seenUntil`; the
      // overlapped buffer days would be counted twice.
      const at = Date.parse(String(rawDate)) || 0;
      const isNewData = !lastEntry || at > seenUntil;
      until = Math.max(until, at);

      // The hour as written, in the zone the day above is read in (T-702).
      const hour = timestampHour(String(rawDate));
      if (isNewData && hour >= 0 && hour < 24) {
        hourlyCounts[hour]++;
      }
    });

    const bulkData: DailyEntry[] = [];
    const detailData: ApprovalDetailEntry[] = [];

    Object.entries(dailyCounts).forEach(([date, entry]) => {
      const id = `${userIdVal}_${date}`;
      bulkData.push({id, userId: userIdVal, date, count: entry.count});
      if (metric === 'approvals') {
        detailData.push({id, userId: userIdVal, post_list: entry.postList});
      }
    });

    const hourlyBulk: HourlyStatEntry[] = [];
    hourlyCounts.forEach((count, h) => {
      hourlyBulk.push({
        id: `${userIdVal}_${metric}_${year}_${String(h).padStart(2, '0')}`,
        userId: userIdVal,
        metric,
        year,
        hour: h,
        count,
        until,
      });
    });

    await this.db.transaction(
      'rw',
      [table, this.db.approvals_detail, this.db.hourly_stats],
      async () => {
        if (bulkData.length > 0) {
          await table.bulkPut(bulkData);
        }
        if (detailData.length > 0) {
          await this.db.approvals_detail.bulkPut(detailData);
        }
        await this.db.hourly_stats.bulkPut(hourlyBulk);
      },
    );

    // An uploads year kept from the cache without a count to check it stays
    // open, so the next visit asks again. Approvals and notes have no count:
    // their cached days are whole up to the last visit, and the rest came now.
    const whole = metric !== 'uploads' || !lastEntry || check === 'match';
    if (year < accountYear() && whole) {
      await this.markYearComplete(userIdVal, metric, year);
    }
  }

  /**
   * Read the full year's daily counts back out of Dexie and assemble the
   * result. When the year is fully cached we re-read hourly_stats from
   * scratch (the fetch path never ran, so `hourlyCounts` is still the
   * zero-filled initial array); otherwise we keep the in-memory hourly
   * array that fetchAndPersistYear just updated in place.
   */
  private async loadYearResultFromCache(args: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    table: any;
    userIdVal: string;
    startDate: string;
    year: number;
    metric: Metric;
    isYearCompleteCache: boolean;
    hourlyCounts: number[];
  }): Promise<MetricData> {
    const {
      table,
      userIdVal,
      startDate,
      year,
      metric,
      isYearCompleteCache,
      hourlyCounts,
    } = args;

    const dataEndDate = `${year}-12-31`;
    const fullYearData: DailyEntry[] = await table
      .where('id')
      .between(
        `${userIdVal}_${startDate}`,
        `${userIdVal}_${dataEndDate}\uffff`,
        true,
        true,
      )
      .toArray();

    const resultMap: Record<string, number> = {};
    fullYearData.forEach(i => (resultMap[i.date] = i.count));

    let hourly = hourlyCounts;
    if (isYearCompleteCache) {
      const cachedHourly: Array<{hour: number; count: number}> =
        await this.db.hourly_stats
          .where('id')
          .between(
            `${userIdVal}_${metric}_${year}_00`,
            `${userIdVal}_${metric}_${year}_24`,
            true,
            false,
          )
          .toArray();
      hourly = new Array<number>(24).fill(0);
      cachedHourly.forEach(stat => {
        if (stat.hour >= 0 && stat.hour < 24) {
          hourly[stat.hour] = stat.count;
        }
      });
    }

    return {daily: resultMap, hourly};
  }

  /**
   * Clears the cache for a specific metric and user.
   * @param {Metric} _metric 'uploads', 'approvals', or 'notes'.
   * @param {TargetUser} userInfo User info object.
   * @return {Promise<boolean>} True if successful.
   */
  async clearCache(_metric: Metric, userInfo: TargetUser): Promise<boolean> {
    try {
      await this.deleteGrassRows(userInfo.id || userInfo.name);
      return true;
    } catch (e: unknown) {
      log.error('Clear cache failed', {error: e});
      return false;
    }
  }

  /** Deletes every row of `userIdVal` in {@link GRASS_TABLES}. */
  private async deleteGrassRows(userIdVal: string): Promise<void> {
    for (const storeName of GRASS_TABLES) {
      const table = this.db[storeName];
      const items = await table.where('userId').equals(userIdVal).primaryKeys();
      if (items.length > 0) await table.bulkDelete(items);
    }
  }

  /**
   * Records that this user's Grass was opened (T-606): the cache sweep
   * drops a Grass cache {@link GRASS_CACHE_RETENTION_MS} after the last
   * visit. Kept in `sync_meta`, so only for a numeric id.
   */
  async noteGrassVisit(userInfo: TargetUser, now = Date.now()): Promise<void> {
    const id = Number.parseInt(userInfo.id ?? '', 10);
    if (id > 0) await patchSyncMeta(this.db, id, {lastVisitedAt: now});
  }

  /**
   * Once a day, drops the Grass cache of users not opened for
   * {@link GRASS_CACHE_RETENTION_MS} (T-606, decision G-6; audit DA-10's
   * Grass part): the six tables {@link clearCache} empties, so their past
   * years are fetched again on the next visit. Never `currentUserIdVal`. A
   * user cached before visits were recorded gets one now, which starts
   * their 90 days; a user known only by name (no numeric id, so no
   * `sync_meta` row) is left alone. Failures are logged, never thrown.
   * @return how many users' caches were dropped
   */
  async sweepGrassCache(
    currentUserIdVal: string,
    now = Date.now(),
  ): Promise<number> {
    if (!claimDailySweep(GRASS_SWEEP_KEY, now)) return 0;
    await this.sweepPreviewStats(now);
    let dropped = 0;
    try {
      const userIds = new Set<string>();
      for (const name of ['uploads', 'approvals', 'notes']) {
        const keys = await this.db[name].orderBy('userId').uniqueKeys();
        for (const k of keys) userIds.add(String(k));
      }
      for (const uid of userIds) {
        if (uid === currentUserIdVal) continue;
        const numeric = Number(uid);
        if (!Number.isInteger(numeric) || numeric <= 0) continue;
        const visited = (await readSyncMeta(this.db, numeric))?.lastVisitedAt;
        if (visited === undefined) {
          await patchSyncMeta(this.db, numeric, {lastVisitedAt: now});
        } else if (now - visited > GRASS_CACHE_RETENTION_MS) {
          await this.deleteGrassRows(uid);
          dropped++;
        }
      }
      if (dropped > 0) log.info('Unused Grass caches dropped', {dropped});
    } catch (e: unknown) {
      log.warn('Grass cache sweep failed', {error: e});
    }
    return dropped;
  }

  /**
   * Drops the cached statistics of users with no synced rows once they are
   * {@link CONFIG.ANALYTICS_CLEANUP_THRESHOLD_MS} old: what the preview
   * popover kept of a profile it was opened on (about 45 KB each). Nothing
   * else removes them, since the clean-up after a sync goes by the rows. A
   * synced user's go with their rows.
   */
  private async sweepPreviewStats(now: number): Promise<void> {
    if (!this.db.piestats || !this.db.posts) return;
    try {
      const synced = new Set(
        (await this.db.posts.orderBy('uploader_id').uniqueKeys()).map(String),
      );
      const before = new Date(
        now - CONFIG.ANALYTICS_CLEANUP_THRESHOLD_MS,
      ).toISOString();
      const keys: Array<[string, string | number]> = await this.db.piestats
        .where('updated_at')
        .below(before)
        .primaryKeys();
      const unused = keys.filter(([, userId]) => !synced.has(String(userId)));
      if (unused.length === 0) return;
      await this.db.piestats.bulkDelete(unused);
      log.info('Old preview statistics dropped', {rows: unused.length});
    } catch (e: unknown) {
      log.warn('Preview statistics sweep failed', {error: e});
    }
  }

  /**
   * One page, retried like the full sync's (T-603, audit DA-22): a 429, a
   * 5xx, a network failure or an unreadable body is asked again up to
   * {@link SYNC_PAGE_MAX_ATTEMPTS} times, each wait covering what is left
   * of the shared limiter's pause ({@link syncRetryDelayMs}). Before, four
   * 429s in a row — 1, 2 and 4 s apart, shorter than a long pause — failed
   * the year, and a network error failed it at once.
   */
  private async fetchPageWithRetry(
    url: string,
    page: number,
  ): Promise<ApiItem[]> {
    let failures = 0;
    for (;;) {
      try {
        const resp = await this.rateLimiter.fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return await resp.json();
      } catch (e: unknown) {
        failures++;
        const kind = classifySyncFetchError(e);
        if (kind === 'fatal' || failures >= SYNC_PAGE_MAX_ATTEMPTS) throw e;
        const waitMs = syncRetryDelayMs(
          kind,
          failures,
          this.rateLimiter.backoffRemainingMs(),
        );
        log.warn(`Page ${page} failed, retrying`, {
          page,
          kind,
          failures,
          waitMs,
          error: e instanceof Error ? e.message : String(e),
        });
        await new Promise(r => setTimeout(r, waitMs));
      }
    }
  }

  /**
   * Fetches pages from an API endpoint until a stop condition is met.
   * Handles pagination and batching automatically.
   * @param {string} endpoint The API endpoint (e.g., '/posts.json').
   * @param {Record<string, unknown>} params Query parameters for the API.
   * @param {string|null} [stopDate=null] ISO Date string (YYYY-MM-DD). If encountered, stops fetching.
   * @param {string} [dateKey='created_at'] Key to check date against.
   * @param {string} [direction='desc'] Fetch direction ('desc' or 'asc').
   * @param {Function|null} [onProgress=null] Optional callback for reporting fetch progress (count).
   * @return {Promise<ApiItem[]>} List of all fetched items up to the stop condition.
   */
  // T-26 baseline: complexity 30. Page loop × stop-condition (date /
  // cursor / empty) × ascending vs descending direction (the per-page retry
  // is fetchPageWithRetry since T-603). Critical path used by every metric
  // fetch. Depth-7 nesting in the stopDate inner loop has a separate
  // per-line disable below.
  // eslint-disable-next-line complexity
  async fetchAllPages(
    endpoint: string,
    params: Record<string, unknown>,
    stopDate: string | null = null,
    dateKey = 'created_at',
    direction = 'desc',
    onProgress: ((count: number) => void) | null = null,
    isDelta = false,
  ): Promise<ApiItem[]> {
    let allItems: ApiItem[] = [];
    let page = 1;

    // Adaptive Batch Size: page 1 alone, then — only when it came back
    // full — 5 pages at a time for a full fetch, 3 for a delta (narrow
    // range, usually under a page). A full fetch used to ask 5 at once, so
    // a year under 200 uploads cost 4 empty answers (T-604, audit DA-12).
    const FULL_BATCH = 5;
    const DELTA_SCALE_UP = 3;
    let batchSize = 1;
    const isApprovals = endpoint.includes('/post_approvals.json');
    const DELAY_BETWEEN_BATCHES = 150;

    while (true) {
      const promises: Array<Promise<{page: number; data: ApiItem[]}>> = [];

      // 1. Prepare Batch Requests
      for (let i = 0; i < batchSize; i++) {
        const currentPage = page + i;
        // URLSearchParams requires string values; params contains mixed types at runtime

        const q = new URLSearchParams({
          ...params,
          page: currentPage,
        } as unknown as Record<string, string>);
        const url = `${this.baseUrl}${endpoint}?${q.toString()}`;

        // [New] Fetch Task with Limit, Random Delay & Retry for Approvals
        const fetchTask = async (): Promise<{
          page: number;
          data: ApiItem[];
        }> => {
          // 1. Random Start Delay (Approvals Only)
          if (isApprovals) {
            const delay = Math.floor(Math.random() * 300) + 200; // 200~500ms
            await new Promise(r => setTimeout(r, delay));
          }

          // 2. Retries as the full sync's (T-603)
          return {
            page: currentPage,
            data: await this.fetchPageWithRetry(url, currentPage),
          };
        };

        promises.push(
          fetchTask().catch((e: unknown) => {
            log.error(`Critical fetch error on page ${currentPage}`, {
              page: currentPage,
              error: e,
            });
            throw e; // Fail fast to prevent data corruption
          }),
        );
      }

      // 2. Execute Batch
      const batchResults = await Promise.all(promises);

      // Sort results by page number to process in order
      batchResults.sort((a, b) => a.page - b.page);

      let finished = false;

      // 3. Process Results
      for (const res of batchResults) {
        const json = res.data;
        if (!Array.isArray(json) || json.length === 0) {
          finished = true;
          continue;
        }

        // Check for stopDate in this page
        if (stopDate) {
          for (const item of json) {
            const itemDate = (item[dateKey] || '').slice(0, 10);

            if (itemDate) {
              let shouldStop = false;
              // T-26 baseline: max-depth 7. The asc/desc direction split sits
              // at the deepest level of the per-item stopDate inner loop;
              // hoisting it out would require duplicating the loop or
              // building a comparator just to satisfy the linter.
              /* eslint-disable max-depth */
              if (direction === 'desc') {
                // Descending: Stop if item is OLDER (smaller) than stopDate
                if (itemDate < stopDate) shouldStop = true;
              } else {
                // Ascending: Stop if item is NEWER (larger) than stopDate
                if (itemDate > stopDate) shouldStop = true;
              }
              /* eslint-enable max-depth */

              if (shouldStop) {
                finished = true;
                break; // Break item loop
              }
            }
            allItems.push(item);
          }
          if (finished) break; // Break page loop
        } else {
          allItems = allItems.concat(json);
        }

        if (onProgress) {
          onProgress(allItems.length);
        }

        if (json.length < (params['limit'] as number)) {
          finished = true;
        }
      }

      if (finished) break;

      // Advance page by the batch size used for THIS iteration's fetches,
      // not the potentially updated one.
      const fetchedBatch = batchSize;

      // Adaptive scale-up: page 1 came back full, so there is more — ask
      // the rest in parallel batches.
      if (page === 1) {
        const limit = params['limit'] as number;
        const firstPageFull = batchResults[0]?.data?.length === limit;
        if (firstPageFull) {
          batchSize = isDelta ? DELTA_SCALE_UP : FULL_BATCH;
        }
      }

      page += fetchedBatch;
      if (page > 1000) {
        log.warn('Hit safety page limit of 1000, stopping fetch');
        break;
      }
      await new Promise(r => setTimeout(r, DELAY_BETWEEN_BATCHES));
    }
    return allItems;
  }

  /**
   * Fetches the promotion date (when user became Approver) if applicable.
   * @param {string} userName
   * @return {Promise<string|null>} Date string (YYYY-MM-DD) or null.
   */
  async fetchPromotionDate(userName: string): Promise<string | null> {
    try {
      const encodedName = encodeURIComponent(userName);
      // body_matches=to+Approver is a token AND search, so it also matches
      // later transitions whose body mentions Approver (e.g. "to Moderator
      // from Approver"). Fetch a small page and pick the oldest entry by
      // created_at to get the actual first promotion to Approver.
      const url = `${this.baseUrl}/user_feedbacks.json?search[body_matches]=to+Approver&search[category]=neutral&search[hide_bans]=No&search[user_name]=${encodedName}&limit=20`;

      const resp = await this.rateLimiter.fetch(url);
      if (!resp.ok) return null;
      const json: ApiItem[] = await resp.json();

      if (!Array.isArray(json) || json.length === 0) {
        return null; // Not found (maybe invited differently or too old)
      }

      const oldest = json
        .filter(item => typeof item['created_at'] === 'string')
        .map(item => String(item['created_at']))
        .sort()[0];

      return oldest ? oldest.slice(0, 10) : null;
    } catch (e: unknown) {
      log.warn('Failed to fetch promotion date', {error: e});
      return null;
    }
  }

  /**
   * Gets statistics about the cache usage across storage methods.
   * Calculates item counts and approximate byte sizes for IndexedDB and LocalStorage.
   * Static: it makes no requests, so the settings popover can call it
   * without a manager (which would need the tab's rate limiter).
   * @return {Promise<{indexedDB: {count: number, size: number}, localStorage: {count: number, size: number}}>} Object containing count and size stats.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static async getCacheStats(db: any): Promise<{
    indexedDB: {count: number; size: number};
    localStorage: {count: number; size: number};
  }> {
    const stats = {
      indexedDB: {
        count: 0,
        size: 0,
      },
      localStorage: {
        count: 0,
        size: 0,
      },
    };

    // 1. IndexedDB Stats
    try {
      const tables = ['uploads', 'approvals', 'notes'];
      for (const t of tables) {
        const c = await db[t].count();
        stats.indexedDB.count += c;
      }
      // Approximate size: navigator.storage (Origin total)
      if (navigator.storage && navigator.storage.estimate) {
        // StorageEstimate.usageDetails is non-standard; cast to access it
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const est = (await navigator.storage.estimate()) as any;
        if (est.usageDetails && est.usageDetails.indexedDB) {
          stats.indexedDB.size = est.usageDetails.indexedDB;
        } else {
          stats.indexedDB.size = est.usage; // Fallback to total origin usage
        }
      }
    } catch (e: unknown) {
      log.warn('Failed to get IndexedDB stats', {error: e});
    }

    // 2. LocalStorage Stats
    let lsCount = 0;
    let lsSize = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CONFIG.STORAGE_PREFIX)) {
        lsCount++;
        const val = localStorage.getItem(k);
        if (val) lsSize += (k.length + val.length) * 2;
      }
    }
    stats.localStorage.count = lsCount;
    stats.localStorage.size = lsSize;

    return stats;
  }

  /**
   * Fetches the total post count for a given tag query.
   * @param {string} tags Tag query string.
   * @return {Promise<number>} Total count.
   */
  async fetchRemoteCount(tags: string): Promise<number> {
    return fetchRemoteCount(this.rateLimiter, tags);
  }
}
