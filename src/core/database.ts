import Dexie, {type Table} from 'dexie';
import {createLogger} from './logger';
import type {
  DailyCountRecord,
  PostRecord,
  PieStatRecord,
  CompletedYearRecord,
  ApprovalDetailRecord,
  HourlyStatRecord,
  TagAnalyticsReport,
  GrassSettings,
  UserStatsRecord,
  MonthlyCountRecord,
  TagImplicationCacheRecord,
  SyncMetaRecord,
} from '../types';

const log = createLogger('Database');

/**
 * Multi-tab `versionchange` handler. Exposed for testability; closes the
 * database and reloads the page so the upgrading tab in another window
 * can proceed instead of getting stuck behind us. Per Resolved Decisions
 * (Task 0.1): no confirm prompt — DanbooruInsights is a read-only widget.
 */
export function onVersionChange(db: Dexie): void {
  db.close();
  window.location.reload();
}

/**
 * Multi-tab `blocked` handler. Exposed for testability. Reaching this
 * point means another tab is waiting for us to close — `versionchange`
 * should normally have closed us first, so this is a diagnostic warning
 * rather than an action.
 */
export function onBlocked(): void {
  log.warn(
    'DB upgrade blocked by another tab — versionchange handler should have closed us first',
  );
}

/**
 * Signs that an old copy of the script has opened the database (T-806).
 * Copies from v5.x–v8 load Dexie unpinned, so they now run Dexie 4, which
 * opens a database at whatever version it holds and, when an index or
 * store it declares is missing, adds it by raising the native version by
 * one. A version Dexie declared is always a multiple of 10 (`verno × 10`),
 * so any other number is such a patch; `bubble_data` is a store only
 * v5–v7 declared (dropped in v8). The extra indexes and the store are left
 * in place (decision D-2): taking them out would make an old copy still
 * installed put them back on every page load.
 * @return One line per sign found; empty when there is none.
 */
export function oldCopyTraces(
  nativeVersion: number,
  storeNames: readonly string[],
): string[] {
  const traces: string[] = [];
  if (nativeVersion % 10 !== 0) {
    traces.push(
      `native version ${nativeVersion} is not a multiple of 10 (a Dexie 4 schema patch)`,
    );
  }
  if (storeNames.includes('bubble_data')) {
    traces.push('bubble_data store present (declared only by v5–v7)');
  }
  return traces;
}

// --- 1.5 Database (Dexie.js) ---
/**
 * Dexie.js database for caching Danbooru Grass data.
 * Manages schema versions and data persistence.
 * @extends Dexie
 */
export class Database extends Dexie {
  uploads!: Table<DailyCountRecord, string>;
  approvals!: Table<DailyCountRecord, string>;
  notes!: Table<DailyCountRecord, string>;
  posts!: Table<PostRecord, number>;
  piestats!: Table<PieStatRecord, [string, string | number]>;
  completed_years!: Table<CompletedYearRecord, string>;
  approvals_detail!: Table<ApprovalDetailRecord, string>;
  hourly_stats!: Table<HourlyStatRecord, string>;
  tag_analytics!: Table<TagAnalyticsReport, string>;
  grass_settings!: Table<GrassSettings, string>;
  user_stats!: Table<UserStatsRecord, string>;
  tag_monthly_counts!: Table<MonthlyCountRecord, [string, string]>;
  tag_implications_cache!: Table<TagImplicationCacheRecord, string>;
  sync_meta!: Table<SyncMetaRecord, number>;

  /**
   * Initializes the database with defined schemas.
   */
  constructor() {
    super('DanbooruGrassDB');

    // [v1] Existing schema (used up to v3.1) - For Grass feature
    // Do not modify. (Legacy)
    this.version(1).stores({
      uploads: 'id, userId, date, count', // id: [userId]_[date]
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',
    });

    // [v2] New schema (v4.0 update) - Analytics feature added
    // Keep existing tables, define new 'posts' table.
    this.version(2).stores({
      // 1. Keep existing tables (Grass)
      uploads: 'id, userId, date, count',
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',

      // 2. Add new table (Analytics)
      // Index description:
      // PK: id (Post ID is unique global)
      // no: User-specific sequence (1-based index)
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general',
    });

    // [v3] Stats Cache
    // Cache expensive aggregations (Pie Charts)
    // PK: [key+userId] (Compound key for uniqueness per user per metric)
    this.version(3).stores({
      uploads: 'id, userId, date, count',
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general',
      piestats: '[key+userId], userId, updated_at',
    });

    // [v4] Completed Years Cache
    // Tracks if a full year data has been successfully fetched/synced.
    // PK: [userId+metric+year] (Compound key)
    this.version(4).stores({
      uploads: 'id, userId, date, count',
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general', // Analytics
      piestats: '[key+userId], userId, updated_at', // Pie Stats
      completed_years: 'id, userId, metric, year', // Full Year Cache Status
      approvals_detail: 'id, userId', // Detailed Post IDs for Approvals
      hourly_stats: 'id, userId, metric, year', // Hourly aggregation (24 rows/year)
    });

    // [v5] Bubble Chart Data
    // PK: [userId+copyright]
    this.version(5).stores({
      uploads: 'id, userId, date, count',
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general',
      piestats: '[key+userId], userId, updated_at',
      completed_years: 'id, userId, metric, year',
      approvals_detail: 'id, userId',
      hourly_stats: 'id, userId, metric, year',
      bubble_data: '[userId+copyright], userId, copyright, updated_at',
    });

    // [v6] Tag Analytics Cache
    this.version(6).stores({
      uploads: 'id, userId, date, count',
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general',
      piestats: '[key+userId], userId, updated_at',
      completed_years: 'id, userId, metric, year',
      approvals_detail: 'id, userId',
      hourly_stats: 'id, userId, metric, year',
      bubble_data: '[userId+copyright], userId, copyright, updated_at',
      tag_analytics: 'tagName, updatedAt',
    });

    // [v7] Per-User GrassApp Layout Settings
    this.version(7).stores({
      uploads: 'id, userId, date, count',
      approvals: 'id, userId, date, count',
      notes: 'id, userId, date, count',
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general',
      piestats: '[key+userId], userId, updated_at',
      completed_years: 'id, userId, metric, year',
      approvals_detail: 'id, userId',
      hourly_stats: 'id, userId, metric, year',
      bubble_data: '[userId+copyright], userId, copyright, updated_at',
      tag_analytics: 'tagName, updatedAt',
      grass_settings: 'userId', // PK: userId
    });

    // [v8] Remove Bubble Chart Data
    this.version(8).stores({
      bubble_data: null,
    });

    // [v9] Add compound indexes to posts table for efficient per-user queries
    // [uploader_id+no]    — getMilestones: look up milestone posts by user-scoped sequence number
    // [uploader_id+score] — reserved. Was getTopScorePost (removed v9.8.0
    //                       review); kept to avoid a schema-only version bump.
    this.version(9).stores({
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general, [uploader_id+no], [uploader_id+score]',
    });

    // [v10] Add user_stats table for user-level aggregate counts
    // (e.g. gentags<10 / tagcount<10 counters used by the scatter plot's
    // Tag Count mode Y=10 click feature). down_score field is also added to
    // posts records for the Score mode downvote filter, but it's stored
    // schemaless (no index needed) so the posts schema string is unchanged.
    this.version(10).stores({
      user_stats: 'userId',
    });

    // [v11] Add [uploader_id+created_at] compound index to posts.
    // getSyncStats previously did `orderBy('created_at').last()` on the
    // whole posts table, which scans every user's records and could also
    // return another user's latest date. The compound index lets us pick
    // the newest post for a specific uploader directly.
    this.version(11).stores({
      posts:
        'id, uploader_id, no, created_at, score, rating, tag_count_general, [uploader_id+no], [uploader_id+score], [uploader_id+created_at]',
    });

    // [v12] Tag analytics caching layer for sync-time optimization.
    // - tag_monthly_counts: per-tag, per-month post counts. Since T-301–T-303
    //   only the monthly history's fallback layers write them (summed
    //   report halves, or one count per month), in months of the viewer's
    //   account time zone (`basis`: `'utc'` or `tz:<IANA id>`), so a later
    //   run asks only for what follows the closed months
    //   (`fetchMonthlyHistory`). Compound PK `[tag+yearMonth]`,
    //   `tag` index for bulk per-tag reads and deletes, `fetchedAt` for the
    //   distance-based TTL (checked on read). Rows go with their tag's report
    //   and in the tag page's daily sweep (T-309). See `MonthlyCountRecord`.
    // - tag_implications_cache: global cache for top-level flags (core/top-level-tags).
    //   `tag_implications` is effectively immutable; caching here lets
    //   `fetchRelatedTagDistribution` skip up to 20 API calls per session.
    //   PK is `tagName` (global, not per-analytics-target). `fetchedAt` is
    //   the 180-day TTL, which `pruneImplicationCache` deletes by (T-309).
    // `tag_analytics.lastFullScanAt` is a new schemaless field (no index)
    // for the 90-day forced-rescan policy; added in types.ts only.
    this.version(12).stores({
      tag_monthly_counts: '[tag+yearMonth], tag, fetchedAt',
      tag_implications_cache: 'tagName, fetchedAt',
    });

    // [v13] (T-401, audit DA-02) `posts` keeps only the indexes something
    // reads: the per-user key, `[uploader_id+no]` (milestones) and
    // `[uploader_id+created_at]` (newest post). `no`, `created_at`, `score`,
    // `rating`, `tag_count_general` and `[uploader_id+score]` had no reader
    // left, and every one was rewritten on each bulkPut (audit measure, 50k
    // rows: 7.0 → 4.7 s to write, 112 → 65 MB). The fields stay in the rows.
    // - sync_meta: per-user sync state (`SyncMetaRecord`), keyed by the
    //   numeric uploader id. The completion stamp
    //   (`danbooru_grass_last_sync_*`) stays in localStorage; the
    //   `di_post_metadata_v2_*` flag is no longer read or written, only
    //   removed with a user's data (T-403: `fieldsVersion` 2 covers it).
    // Other open tabs on v12 get `versionchange` and reload once.
    this.version(13).stores({
      posts: 'id, uploader_id, [uploader_id+no], [uploader_id+created_at]',
      sync_meta: 'userId',
    });

    // Multi-tab coordination. Without these handlers, opening a newer
    // userscript build in another tab causes the upgrading tab to deadlock
    // ('blocked') while the older tab keeps holding a connection at the
    // previous schema version — surfaced in our v9.3.0 baseline as
    // "Upgrade 'DanbooruGrassDB' blocked by other connection ..." in S5.
    this.on('versionchange', () => onVersionChange(this));
    this.on('blocked', () => onBlocked());
    // Once per page (a non-sticky subscriber): say so when an old copy has
    // been here, since only the user can remove it.
    this.on('ready', () => {
      const idb = this.backendDB();
      const traces = oldCopyTraces(
        idb.version,
        Array.from(idb.objectStoreNames),
      );
      if (traces.length > 0) {
        log.warn(
          'An older copy of Danbooru Insights has opened this database — remove it from the userscript manager',
          {traces},
        );
      }
    });
  }
}
