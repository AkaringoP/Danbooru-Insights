---
paths:
  - "src/core/**"
  - "test/common/database*"
---

# Database Schema (Dexie.js)

Schema changes require a new version number in `database.ts` (Dexie.js migration requirement).

## Tables

| Table | Key fields | Purpose |
|---|---|---|
| `uploads` | id, userId, date, count | Daily upload counts |
| `approvals` | id, userId, date, count | Daily approval counts |
| `notes` | id, userId, date, count | Daily note edit counts |
| `posts` | id, uploader_id, [uploader_id+no], [uploader_id+created_at] | Full post history. Since v13 only these indexes; `no`, `created_at`, `score`, `rating`, `tag_count_general` are still stored in every row but unindexed (no reader; each index was rewritten on every bulkPut). Rows of fields version 2 also hold `upd` (`updated_at`, ms), `pend`, `flag`, `tc` (`tag_count`), `chr`, `cpy` (character / copyright tag strings): short names, since IndexedDB stores key names in every row; built by `toPostRecord` (`core/post-record.ts`). Rows of fields version 3 also hold `tf`: which of the secondary pies' tags the post has, as sorted indices into `TAG_FLAG_NAMES` (`core/post-tag-flags.ts`): the general and meta strings are read and not kept. Rows written at fields version 4 (v10) also hold `src` (the source's host, `''` none, `'?'` not a URL) and `art` (the artist tags). Rows written since v9.12 hold no thumbnail; a milestone row gets `variants` (Danbooru's `media_asset.variants`, `[]` when it gave none) and `preview_file_url` from the milestone lookup, once per write |
| `piestats` | [key+userId], updated_at | Cached pie chart and other dashboard statistics; no expiry of its own, readers that need fresh data apply the count cache TTL (10 min by default). A user without synced rows (a profile only previewed) has theirs deleted after 14 days, in the daily Grass sweep (`sweepPreviewStats`, v10) |
| `completed_years` | userId, metric, year | Past year completion flags. `rule` (unindexed): 2 since v10; a mark without it is not trusted (sync-strategies.md) |
| `hourly_stats` | userId, metric, year | 24-hour distribution cache. Hours as written in the items' timestamps (the viewer's account time zone) since v9.12; rows counted before it hold the browser's hours, with no mark to tell them apart. `until` (v10, unindexed): the last item counted |
| `tag_analytics` | tagName, updatedAt, lastFullScanAt | Wiki/artist tag report cache (24h expiry); `lastFullScanAt` schemaless, added v12 for 90-day forced rescan |
| `grass_settings` | userId, width, xOffset | Graph layout persistence |
| `user_stats` | userId | User-level aggregate counters (v10). Keyed by the **string** user id (`userInfo.id`), unlike `sync_meta`. Deleted with the user's rows by `clearUserData`, the stale-user cleanup and the quota eviction |
| `tag_monthly_counts` | [tag+yearMonth], tag, fetchedAt | Per-tag, per-month post counts; distance-based TTL (v12). Written by the monthly history's layers 2–3 only; `basis` (unindexed) names the time zone of the month (`'utc'`, or `tz:<IANA id>` since the months follow the account's zone); only rows of the viewer's zone are read, rows without one (the browser's months, before v9.12) are swept. Deleted with their tag's expired report, and in the tag page's daily sweep when no report owns them |
| `sync_meta` | userId | Per-user sync state (`SyncMetaRecord`, v13): `fieldsVersion`, `changeWatermark`, catch-up resume point, the viewer's time zone at the sync, a sync-in-progress mark, last visit. Keyed by the numeric uploader id (as `posts.uploader_id`; IndexedDB keys `1` and `"1"` differ). Helpers in `core/sync-meta.ts` (`patchSyncMeta`: read-merge-write in one transaction). A sync that wrote every row from the first post (Full sync from `startId` 0, or Quick sync) sets `fieldsVersion` to `POST_FIELDS_VERSION` (4 today), `changeWatermark` (server `Date` of its first page) and `timeZone` (a Rails zone name such as `Seoul`, not an IANA id); a resume sync sets none. Deleted with the user's rows by `clearUserData`, the stale-user cleanup and the quota eviction. `lastVisitedAt` is set when the user's profile (Grass) is opened and drives the 90-day Grass cache sweep; a user with only Grass data has a row holding just that. Since v10 also `pendingSync` (what an unfinished first sync established) and `renumbering` (a sync from the start is writing over existing rows). Since v10.5.3 `profileCountOver`: how far the profile's upload counter stood above the rows when a sync last completed, taken off the counter when the total is read (sync-strategies.md, "The user's total") |
| `tag_implications_cache` | tagName, fetchedAt | Global cache for top-level (implication antecedent) flags, shared by tag pages and user pies via `core/top-level-tags.ts`; 180d TTL (v12), expired rows deleted by `pruneImplicationCache` in the tag page's daily sweep and in the stale-user cleanup after a user sync |

Key compound indexes: `[uploader_id+no]` (milestone lookups), `[uploader_id+created_at]` (per-user last-sync lookup, v11), `[tag+yearMonth]` (monthly count cache, v12). `[uploader_id+score]` was dropped in v13 (no reader since v9.8.0). Before adding a query on a `posts` field, check it has an index: `where` / `orderBy` on an unindexed field throws.

## Native versions and older copies (v9.13)

Dexie opens IndexedDB at `verno × 10` (schema v13 → native 130). A native version that is **not a multiple of 10** was set by a Dexie 4 schema patch: Dexie 4 opens a database at the version it holds, and when an index or store it declares is missing it adds it by reopening at the native version + 1.

Copies of the script from v5.x to v8 (installed from the old `AkaringoP/JavaScripts` repository) `@require` Dexie unpinned from unpkg and so run Dexie 4. Their schema declares the `posts` indexes v13 dropped (`no, created_at, score, rating, tag_count_general`) and, for v5–v7, `bubble_data`. An old copy that opens a v13 database puts them back and leaves it at 131. Dexie 3.2.7 (v9 up to v9.12.2) refused a database above its own version (`VersionError`); Dexie 4.4.7 (v9.13) opens it, and the extra indexes cost only write time.

- **Leave the extra indexes and stores**. Removing them would need a version above the old copy's, and a still-installed old copy would raise it again on its next load; each raise reloads the open v9 tabs (`onVersionChange`).
- `oldCopyTraces` (`core/database.ts`) warns once per page when it finds either sign; the diagnostic panel's System section shows the same as **Old copy trace** (`dev/diagnostic.ts`, its own copy of the check: `dev/` may not import `core/`).
- A schema change still bumps `this.version(N)`: a declared version must stay above any native version an old copy can leave (it raises by one from a multiple of 10, so `N × 10` stays above it).
- Real-IndexedDB tests: `test/common/database-migration.test.ts` (every starting state, the old copy's patch simulated and checked against the real Dexie 4) and `test/e2e/db-migration.spec.ts` (Chromium's own IndexedDB).

