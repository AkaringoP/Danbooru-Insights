// Shared interfaces and type aliases for DanbooruInsights.

/**
 * Escape hatch for d3 selections, scales, transitions, and datums.
 *
 * `d3` is typed as `any`, since `@types/d3` breaks the app files' typing, so d3 lacks first-class TypeScript types
 * in this project. Use this alias **only at d3 call sites** instead of
 * bare `any` so:
 *   1. The intent is auditable in code review (you can grep `D3Any` to
 *      find every d3 escape hatch).
 *   2. The `@typescript-eslint/no-explicit-any` rule stays universally
 *      enforced as `error` everywhere else, with no file-level overrides.
 *   3. If d3 typing improves later, removing the alias is a single
 *      mechanical find-replace.
 *
 * Do **not** use `D3Any` for non-d3 reasons (API responses, JSON, lazy
 * typing). Those must use real types and will be caught in review.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type D3Any = any;

/**
 * Escape hatch for CalHeatmap (https://cal-heatmap.com/) instances and
 * options. Mirrors the `D3Any` pattern: there is no `@types/cal-heatmap`
 * package, and CalHeatmap is loaded as an external global at runtime via
 * `@require` / `externalGlobals` (docs/architecture.md, "Libraries").
 *
 * Use this alias **only at CalHeatmap call sites** (e.g. `new CalHeatmap()`,
 * `cal.paint(...)`, `cal.on(...)`). Do not use it for non-CalHeatmap reasons.
 * Grep for `CalHeatmapAny` to audit every usage.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CalHeatmapAny = any;

/** A named grass (heatmap level) color palette. */
export interface GrassOption {
  name: string;
  /** Five-step color ramp [empty, level1, level2, level3, level4]. */
  levels: string[];
}

/** A color theme definition for the contribution graph. */
export interface Theme {
  name: string;
  bg: string;
  empty: string;
  text: string;
  /** Five-step color ramp for contribution levels (lightest → darkest). */
  levels?: string[];
  /** Custom scrollbar thumb color. */
  scrollbar?: string;
  /** Selectable grass color palettes (4 options per theme). */
  grassOptions?: GrassOption[];
}

/**
 * Four-element threshold tuple [L1, L2, L3, L4]. Always strictly increasing
 * after validation. Locking the length at the type level removes a class of
 * runtime errors (`vals[3]` becoming undefined) and lets the storage layer
 * narrow length-4 invariant at compile time.
 */
export type Threshold4 = [number, number, number, number];

/** Threshold values for each contribution metric. */
interface ThresholdMap {
  uploads: Threshold4;
  approvals: Threshold4;
  notes: Threshold4;
}

/** Cadence options for the auto-tune scheduler. All boundaries fall on the
 *  1st of the relevant period. */
export type ScheduleInterval =
  | 'monthly' // 1st of every month
  | 'quarterly' // 1st of Jan / Apr / Jul / Oct
  | 'semiannual' // 1st of Jan / Jul
  | 'yearly'; // 1st of Jan

export interface AutoTuneSchedule {
  enabled: boolean;
  interval: ScheduleInterval;
}

/** Dark mode preference: auto follows Danbooru, or forced light/dark. */
export type DarkModePreference = 'auto' | 'light' | 'dark';

/** Persisted user settings stored in localStorage. */
export interface SettingsData {
  /** The graph's theme. `light` may be a choice or the one first stored. */
  theme: string;
  /** Whether the viewer picked `theme` ({@link SettingsData.theme}). */
  themeChosen?: boolean;
  thresholds: ThresholdMap;
  /** Maps userId → last used metric mode. */
  rememberedModes: Record<string, string>;
  /**
   * Per-profile threshold overrides, keyed by viewed userId. Each entry may
   * cover a subset of metrics: unset metrics fall through to the global
   * `thresholds`. Set by the auto-tune button or saturation-detection prompt.
   */
  perProfileThresholds?: Record<string, Partial<ThresholdMap>>;
  /**
   * Auto-tune scheduler config (global toggle + cadence). When enabled, the
   * grass renderer runs an auto-tune sweep on each profile visit if the
   * current period boundary has not yet been handled for that profile.
   */
  autoTuneSchedule?: AutoTuneSchedule;
  /**
   * Per-profile, per-metric "last decided this period" timestamps (epoch
   * ms). Updated whenever the user takes a definitive action on a tuning
   * prompt (Apply / scheduler Dismiss) so the scheduler skips profiles
   * already handled in the current period.
   */
  perProfileTuneTimes?: Record<string, Partial<Record<Metric, number>>>;
  /**
   * When the viewer said no to tuning a profile's thresholds (epoch ms, per
   * metric): Dismiss on the graph's suggestion, or Undo after a tuning. The
   * suggestion stays away for `TUNE_SNOOZE_MS` after it.
   */
  tuneSnoozedAt?: Record<string, Partial<Record<Metric, number>>>;
  /** Max post-count diff allowed before triggering an automatic sync. */
  syncThreshold?: number;
  /** Per-theme grass palette index (themeKey → 0-3). */
  grassIndexByTheme?: Record<string, number>;
  /** Dark mode preference (default: 'auto'). */
  darkMode?: DarkModePreference;
  /** The dashboards' seasonal backdrop (default: on). */
  seasonalBackdrop?: boolean;
  /** Enable magnet-snap when resizing grass to full width (default: true). */
  snapToEdge?: boolean;
  /** How a desktop opens the preview popover (default: 'hover'). */
  previewOpen?: PreviewOpenMode;
}

/**
 * How a desktop opens the profile's preview popover: by a mouse resting on
 * 📊, or by a 📋 button of its own on the status line. A touch screen has
 * the button whatever this says.
 */
export type PreviewOpenMode = 'hover' | 'button';

/** Contribution metric identifier. */
export type Metric = 'uploads' | 'approvals' | 'notes';

/** Target user profile extracted from the DOM. */
export interface TargetUser {
  name: string;
  normalizedName: string;
  id: string | null;
  created_at: string;
  joinDate: Date;
  level_string: string | null;
}

/** Aggregated metric data for a single year. */
export interface MetricData {
  /** Maps ISO date strings (YYYY-MM-DD) to post counts. */
  daily: Record<string, number>;
  /** Post counts indexed by hour-of-day (0–23). */
  hourly: number[];
}

/**
 * Per-month activity summary for the grass month-label hover popover.
 * Computed purely from a single year's `daily` map (no DB/network) by
 * `computeMonthStats` in `src/core/grass-month-stats.ts`.
 */
export interface MonthStats {
  year: number;
  /** 0-indexed month (0 = January). */
  month: number;
  metric: Metric;
  /** Sum of the month's daily counts. */
  total: number;
  /** Days in the month with count > 0. */
  activeDays: number;
  /**
   * Calendar-day denominator: full days-in-month for a past month, days
   * elapsed for the in-progress month, 0 for a future month.
   */
  denominatorDays: number;
  /** activeDays / denominatorDays (0 when denominatorDays is 0). */
  activeRatio: number;
  /** Highest-count day, ties broken toward the earliest date. Null if empty. */
  busiest: {date: string; count: number} | null;
  /** total / denominatorDays, rounded to 1 decimal (0 when denom is 0). */
  average: number;
  /**
   * Month-over-month change vs the previous month, in percent. Null when it
   * cannot be computed: January (previous month is last year, out of the
   * in-memory year) or a zero previous total with no current activity.
   */
  momPct: number | null;
  /**
   * What `momPct` is measured against: the previous month's total, or its
   * daily average when this month is still in progress.
   */
  momBefore?: number;
  /** Previous total was 0 but this month has activity → show "new" not a %. */
  momIsNew: boolean;
  /**
   * Change vs the same month a year before, in percent. Filled in by the
   * popover once it has read that year, and only when it is stored in the
   * browser; unset otherwise, and when that month was empty.
   */
  yoyPct?: number;
  /** That month's total (its daily average for a month in progress). */
  yoyBefore?: number;
  /**
   * The month is the current one: its total is not whole yet, so it is
   * compared with other months by the day.
   */
  inProgress: boolean;
  /**
   * The year before, month by month (twelve), under the same conditions;
   * unset also when it had no activity at all.
   */
  lastYearSeries?: number[];
  /** total === 0 → popover collapses to a "no activity" line. */
  empty: boolean;
  /**
   * Per-day counts for the popover's sparkline, index 0 = the 1st. Sized to
   * the days that have actually happened: a full month for a past one, only
   * the elapsed days for the in-progress one (so the chart doesn't end in a
   * run of fake zeroes), and empty for a future month.
   */
  series: number[];
  /**
   * Per-month totals for the whole year, index 0 = January: the context the
   * daily `series` lacks (where this month sits among its siblings). Sized
   * like `series`: all twelve for a finished year, only the elapsed months
   * for the current one.
   */
  yearSeries: number[];
}

/** Danbooru post media variant (modern API). */
export interface PostVariant {
  type: string;
  url: string;
  file_ext: string;
  width?: number;
  height?: number;
}

/** GrassApp layout settings persisted per user. */
export interface GrassSettings {
  userId: string;
  /** Legacy single-layout width (pre-vertical-drag). Still read as a
   *  fallback for inline values when per-mode fields are absent; new
   *  writes populate inlineWidth/belowWidth instead. */
  width?: number;
  /** Legacy single-layout xOffset. Same fallback role as `width`. */
  xOffset?: number;
  /** Per-layout-mode persistence so horizontal resize/offset is
   *  preserved across inline↔below switches. `null` means "not yet set
   *  for this mode": applyConstraints falls through to natural width. */
  inlineWidth?: number | null;
  inlineXOffset?: number | null;
  belowWidth?: number | null;
  belowXOffset?: number | null;
  layoutMode?: 'inline' | 'below';
  updated_at: string;
}

/** Distribution chart item (character, copyright, hair, breasts, etc.). */
export interface DistributionItem {
  name: string;
  tagName?: string;
  originalTag?: string;
  /**
   * Accurate per-user (or per-fav) count from `/counts/posts.json`.
   * Source of truth for top-10 *selection* (`selectTopKByCount` in
   * `src/core/related-tag-rerank.ts`) and for sub-tag breakdown rows.
   * Do not substitute `frequency` here: `frequency` is sample-based, and
   * ranking on it swaps close pairs (madoka/sensei) and lets tags into the
   * top 10 that do not belong there (Unbreakable).
   */
  count: number;
  /**
   * Danbooru `/related_tag.json` sample-estimated frequency (up to
   * 5,000 md5-ordered posts). Used as the 1st-pass candidate ordering
   * before count-rerank in `selectTopKByCount`. Do not use for final
   * *selection* or display: the sample SE on close pairs can flip
   * ranks (madoka/sensei class).
   */
  frequency: number;
  thumb: string | null;
  /**
   * The rule that picked a character's thumbnail among the uploads of the
   * character alone (`CHARACTER_PICTURE_RULE`). One kept without the
   * current number is picked again.
   */
  thumbRule?: number;
  /**
   * When a thumbnail picked from the synced rows was picked (ms). A day
   * later, or without it, the pie's next lookup picks it again.
   */
  thumbAt?: number;
  /**
   * The post the thumbnail is of, opened by a tap on it. A thumbnail saved
   * without it is asked for again.
   */
  thumbPost?: number;
  /**
   * What narrows a search for the tag down to that post, for a character
   * (`chartags:2 solo`); others are found by their score alone.
   */
  thumbTerms?: string;
  isOther: boolean;
  /**
   * The count could not be had: a 422 (the query is over the viewer's
   * search tag limit), a `null` count, or a request lost after its retry.
   * `count` is then 0 but means "unknown", not "none": the legend shows "—"
   * and the slice is left out of the pie and its percentages.
   */
  unknown?: boolean;
  /**
   * With `unknown`: the count was not asked at all, because its search uses
   * more tags than the viewer's limit allows (anonymous 2, Member 3).
   * The legend shows a lock instead of "—".
   */
  locked?: boolean;
  /**
   * Fav_Copy and the remote Artist pie: this slice's exact count has
   * not come back (yet), so `count` is the `/related_tag.json` estimate
   * (`frequency × the favourites`, or the uploads). The legend marks it with
   * "≈".
   */
  estimated?: boolean;
  /**
   * Sub-tag breakdown for legend hover/tap. Populated for Copy /
   * Char distributions when the top-level tag has implications
   * (sub-tags) that the user actually uses (not Fav_Copy: one
   * count per sub-series would take that tab minutes). Empty/undefined = no
   * tooltip.
   * Entry counts come from `/counts/posts.json` via `attachSubTagBreakdowns`.
   */
  subTags?: SubTagBreakdownEntry[];
}

/** Single row in a sub-tag breakdown (DistributionItem.subTags). */
export interface SubTagBreakdownEntry {
  tagName: string;
  count: number;
  /** 0..1: share of the parent's sub-tag user-count sum. */
  share: number;
  /** True for the trailing "Others" bucket; not clickable in UI. */
  isOther: boolean;
}

/** Sync progress state for AnalyticsDataManager. */
export interface SyncProgress {
  current: number;
  total: number;
  message: string;
}

/** CalHeatmap datum bound to SVG rect elements. */
export interface CalHeatmapDatum {
  /** Unix timestamp in milliseconds. */
  t: number;
  /** Contribution count (null if no data). */
  v: number | null;
}

/** Scatter plot data point. */
export interface ScatterDataPoint {
  id: number;
  /** Date timestamp. */
  d: number;
  /** Score. */
  s: number;
  /** General tag count. */
  t: number;
  /** Tag count in all. Undefined for a row stored before it was kept. */
  tc?: number;
  /** Rating (g/s/q/e). */
  r: string;
  /** Down score (negative integer; undefined if not yet backfilled). */
  dn?: number;
  /** True if post is deleted. Undefined if not yet backfilled. */
  del?: boolean;
  /** True if post is banned. Undefined if not yet backfilled. */
  ban?: boolean;
}

/** Daily count record for uploads/approvals/notes tables. */
export interface DailyCountRecord {
  /** Composite key: `${userId}_${date}`. */
  id: string;
  userId: string;
  date: string;
  count: number;
}

/** Completed year cache record. */
export interface CompletedYearRecord {
  id: string;
  userId: string;
  metric: string;
  year: number;
  /** The rule the year was completed under; see `YEAR_COMPLETION_RULE`. */
  rule?: number;
}

/** Approval detail record. */
export interface ApprovalDetailRecord {
  /** Composite key: `${userId}_${date}`. */
  id: string;
  userId: string;
  /** Ordered list of post IDs approved on this date. */
  post_list?: number[];
}

/** Hourly stats cache record. */
export interface HourlyStatRecord {
  id: string;
  userId: string;
  metric: string;
  year: number;
  hour: number;
  count: number;
  /** The newest timestamp (ms) the hours include. */
  until?: number;
}

/** Full post record stored in the `posts` IndexedDB table. */
export interface PostRecord {
  id: number;
  uploader_id: number;
  /** User-scoped sequence number (1-based, per uploader_id). */
  no: number;
  created_at: string;
  /** Total score (up_score + down_score; down_score is negative). */
  score: number;
  /** Up score (non-negative integer); undefined until metadata backfill. */
  up_score?: number;
  /** Down score (negative integer); undefined until metadata backfill. */
  down_score?: number;
  /** Whether the post has been deleted. Undefined until metadata backfill. */
  is_deleted?: boolean;
  /** Whether the post has been banned. Undefined until metadata backfill. */
  is_banned?: boolean;
  rating: string;
  tag_count_general: number;
  variants?: PostVariant[];
  preview_file_url?: string;
  file_url?: string;
  tag_string_copyright?: string;
  tag_string_character?: string;

  // Fields version 2, under short names: IndexedDB stores the key
  // names in every row. Absent on rows from before; `sync_meta.fieldsVersion`
  // says whether all of a user's rows hold them.
  /** `updated_at`, ms since epoch (server clock). */
  upd?: number;
  /** `is_pending`. */
  pend?: boolean;
  /** `is_flagged`. */
  flag?: boolean;
  /** `tag_count` (tags of every category). */
  tc?: number;
  /** `tag_string_character` (space-separated). */
  chr?: string;
  /** `tag_string_copyright` (space-separated). */
  cpy?: string;

  // Fields version 3.
  /**
   * Which of the secondary pies' tags the post has: sorted indices into
   * `TAG_FLAG_NAMES` (`core/post-tag-flags`), `[]` for none. Absent on rows
   * from before.
   */
  tf?: number[];

  // Fields version 4.
  /**
   * The host of the post's `source` (`core/source-sites`' `sourceHostOf`):
   * lower case, without a leading `www.`; `''` for no source, `'?'` for a
   * source that is not an http(s) URL. Absent on rows from before.
   */
  src?: string;
  /** `tag_string_artist` (space-separated). */
  art?: string;
}

/**
 * Per-user sync state in the `sync_meta` table (schema v13). One row per
 * synced uploader, filled in by the sync, the fields backfill, the
 * row-count check and the change catch-up.
 * Every field but the key is optional: a row is written a piece at a time.
 */
export interface SyncMetaRecord {
  /**
   * Uploader id, as in `posts.uploader_id`, a number: IndexedDB keys `1`
   * and `"1"` are different, so a string id would miss the row.
   */
  userId: number;
  /**
   * Which post fields the user's rows hold. 2: the tag fields
   * (`updated_at`, pending / flagged, `tag_count`, character and copyright
   * tag strings). Absent: rows from before, so the pies keep counting.
   */
  fieldsVersion?: number;
  /**
   * Latest `updated_at` (ms since epoch, server clock) the user's rows are
   * known to reflect: the first response's `Date` of the full sync or
   * backfill that filled them, then the newest change the catch-up saw.
   */
  changeWatermark?: number;
  /**
   * A fields backfill under way: every row the user had when it
   * started is fetched again, in id ranges walked in parallel. Cleared when
   * it completes.
   */
  backfill?: {
    /** Server time (ms) of its first response: the watermark once done. */
    from: number;
    /** Each id range: done up to `after`, ends at `to` (inclusive). */
    ranges: Array<{after: number; to: number}>;
    /**
     * The fields version it writes and the viewer's time zone it started
     * in. A plan is resumed only when both are the current ones; one
     * without them (saved before they were recorded) starts over.
     */
    version?: number;
    timeZone?: string;
  };
  /**
   * Where an interrupted change catch-up resumes
   * (`core/change-catch-up.ts`).
   */
  catchUp?: {
    /** The next `order:change` page it would have read. */
    page: number;
    /** Newest `updated_at` (ms) on its first page. */
    headAt: number;
  };
  /** When the last change catch-up completed (ms): one per count TTL. */
  caughtUpAt?: number;
  /**
   * The catch-up ran past the page limit: the rows cannot be brought up to
   * date by it. The pies count remotely and the next sync starts over.
   */
  needsFullSync?: boolean;
  /**
   * The viewer's Danbooru time zone during the sync
   * (`<body data-current-user-time-zone>`): Grass may reuse the rows'
   * dates only under the same one. A Rails zone name such as "Seoul"
   * (seen 2026-11-15), not an IANA id: compare it, do not hand it to
   * `Intl` (which throws on "Seoul").
   */
  timeZone?: string;
  /**
   * Set when a sync starts and cleared when it ends (ms since epoch).
   * Cleanup keeps the rows of a user with one set.
   */
  syncStartedAt?: number;
  /**
   * A sync from the start is writing over the user's rows, or was cut off
   * doing it: some carry their new number and some the old one, so the next
   * sync starts over instead of resuming. Cleared when one completes.
   */
  renumbering?: boolean;
  /** Last time this user's dashboard was opened (ms since epoch). */
  lastVisitedAt?: number;
  /**
   * What a first sync will put on record once every row is in: the fields
   * version it writes, the server time of its first response and the
   * viewer's time zone. Kept from its first page on, so that a resume that
   * completes an interrupted one can record them too; without it the fields
   * backfill would then fetch every row again.
   */
  pendingSync?: {
    fieldsVersion: number;
    changeWatermark: number;
    timeZone?: string;
  };
  /**
   * How far the profile's upload counter stood above the user's posts when
   * a sync last completed: the counter's own error, taken off it when the
   * total is read (`core/analytics/post-count.ts`). Absent: none.
   */
  profileCountOver?: number;
}

/** User-level aggregate statistics stored in the `user_stats` table. */
export interface UserStatsRecord {
  /** User ID (string form to match other user-keyed tables). */
  userId: string;
  /** Count of posts where general tag count is below 10. */
  gentags_lt_10: number;
  /** Count of posts where total tag count is below 10. */
  tagcount_lt_10: number;
  /** Last refresh timestamp (ms since epoch). */
  updated_at: number;
}

/** Cached pie chart statistics record in the `piestats` table. */
export interface PieStatRecord {
  key: string;
  userId: string | number;
  data: unknown;
  updated_at: string;
}

/** Monthly post count history entry. */
export interface HistoryEntry {
  /** Date string in YYYY-MM-DD format (always first of month). */
  date: string;
  count: number;
  cumulative: number;
}

/** User ranking entry for tag analytics leaderboards. */
export interface UserRanking {
  id: string | number;
  count: number;
  rank?: number;
  name?: string;
  level?: string | null;
}

/** Milestone post entry. */
export interface MilestoneEntry {
  /** Milestone target number (e.g. 1, 100, 1000). */
  milestone: number;
  post: {
    id: number;
    created_at: string;
    uploader_id: number;
    uploader_name?: string;
    uploader_level?: string;
    rating: string;
    score?: number;
    media_asset?: {variants?: PostVariant[]};
    variants?: PostVariant[];
    preview_file_url?: string;
    file_url?: string;
  };
}

/** A single tag cloud entry with name and frequency. */
export interface TagCloudItem {
  /** Display name (underscores replaced with spaces). */
  name: string;
  /** Raw tag name for URL construction. */
  tagName: string;
  /** Co-occurrence frequency (0..1) from related_tag API. */
  frequency: number;
  /** Estimated post count (frequency × total query posts). */
  count: number;
}

/** A tag created by a user, parsed from NNTBot forum reports. */
export interface CreatedTagItem {
  /** Raw tag name (underscore format). */
  tagName: string;
  /** Display name (underscores replaced with spaces). */
  displayName: string;
  /**
   * Current post count on Danbooru, of the alias target for an aliased tag.
   * Null when the tag is empty and its alias could not be checked.
   */
  postCount: number | null;
  /** Whether the tag is deprecated. */
  isDeprecated: boolean;
  /** Alias target tag name, or null if not aliased. */
  aliasedTo: string | null;
  /** Date when the tag first appeared in the NNTBot report (YYYY-MM-DD). */
  reportDate: string;
}

// =========================================================================
// Danbooru API Response Types
//
// Minimal-but-sufficient interfaces for the Danbooru REST API responses
// consumed by this project. See `.claude/rules/api-endpoints.md` for the
// endpoint catalog. Field optionality reflects two realities:
//   1. Most fetches use `only=...` to request a subset of fields, so even
//      "obvious" fields are absent from the response object.
//   2. Some fields (e.g. `uploader_name`, `up_score`) are introduced by
//      newer Danbooru schema versions or backfilled by this project's own
//      code after the initial fetch.
// Use `unknown` for genuinely opaque blobs; do not speculate fields.
// =========================================================================

/**
 * Post object from `/posts.json`, `/posts/{id}.json`, `/posts/random.json`.
 *
 * Only `id`, `created_at`, `uploader_id`, and `rating` are universally
 * present: every other field depends on the request's `only=` parameter or
 * the post's age (e.g. `up_score`/`down_score` were added later).
 *
 * The trailing `uploader_name` / `uploader_level` / `approver_name` /
 * `approver_level` fields are NOT from the Danbooru API. They are filled
 * in-place by `TagAnalyticsDataService.backfillUploaderNames()` after a
 * separate `/users.json` fetch; they live here so the same response
 * objects can be passed around without re-typing.
 */
export interface DanbooruPost {
  id: number;
  created_at: string;
  /** Last change to the post (tags, rating, status…), ISO with offset. */
  updated_at?: string;
  uploader_id: number;
  rating: string;

  // Score & engagement
  score?: number;
  up_score?: number;
  down_score?: number;
  fav_count?: number;
  tag_count_general?: number;
  tag_count_character?: number;
  /** Tags of every category. */
  tag_count?: number;

  // Status flags (modern post schema)
  is_deleted?: boolean;
  is_banned?: boolean;
  is_pending?: boolean;
  is_flagged?: boolean;

  // Approval
  approver_id?: number;

  // Tag strings (only included when requested via `only=`)
  tag_string_artist?: string;
  tag_string_copyright?: string;
  tag_string_character?: string;
  tag_string_general?: string;
  tag_string_meta?: string;

  // Media. Danbooru sends the sizes under `media_asset` when asked with
  // `only=…,media_asset[variants]` (checked 2026-11-16), never a
  // top-level `variants`, which only holds a stored row's copy (the
  // milestone lookup). *_file_url are the fallbacks (preview: the 180×180
  // jpg).
  media_asset?: {variants?: PostVariant[]};
  variants?: PostVariant[];
  preview_file_url?: string;
  file_url?: string;
  large_file_url?: string;
  /** Where the post came from, as the uploader gave it (`''` for none). */
  source?: string;

  /** The account, when asked with `only=…,uploader[id,name,level_string]`. */
  uploader?: {id: number; name: string; level_string: string};

  // Backfilled by this project AFTER fetching (not from the API)
  uploader_name?: string;
  uploader_level?: string;
}

/* ----- Dashboard preview popover (feature view-models) ----- */

/**
 * Post status driving the preview popover's thumbnail border colour.
 * `appealed` is a deleted post with a pending appeal, resolved via a
 * separate `status:appealed` id query, not a per-post API flag.
 */
export type PostPreviewStatus =
  | 'active'
  | 'pending'
  | 'appealed'
  | 'flagged'
  | 'deleted';

/** One thumbnail cell in the preview popover's recent-posts grid. */
export interface PostPreview {
  id: number;
  /** 180x180 variant URL (falls back to best-available, then ''). */
  thumbUrl: string;
  score: number;
  /** General tag count (`tag_count_general`); undefined when the API omits it. */
  generalTags?: number;
  /**
   * Tags the *uploader* added on the post's first version (`added_tags` length,
   * which merges the uploader's own ~1h follow-up edits). Drives the
   * "mintagged" (under-tagged by the uploader) orange label. Undefined when the
   * post_versions lookup missed: left unflagged (fail-open).
   */
  uploaderTagCount?: number;
  /** Danbooru rating letter ('g' | 's' | 'q' | 'e'); '' when the API omits it. */
  rating: string;
  status: PostPreviewStatus;
}

/** Activity feed types shown in the preview popover's distribution strip. */
export type ActivityType =
  | 'upload' // post_versions is_new=true (the upload itself)
  | 'edit' // post_versions is_new=false (later tag/metadata edits)
  | 'note'
  | 'wiki'
  | 'artist'
  | 'commentary'
  | 'pool'
  | 'forum'
  | 'approval'
  | 'comment'
  | 'appeal'
  // cross-cutting: a malicious-looking upload/comment (section B). Named
  // 'suspicious' (not 'flagged') to avoid clashing with Danbooru's
  // status:flagged / the is_flagged PostPreviewStatus used in section A.
  | 'suspicious';

/** One activity occurrence: a type plus its timestamp (ms since epoch). */
export interface ActivitySegment {
  type: ActivityType;
  /** Epoch milliseconds (parsed from updated_at/created_at). */
  ts: number;
  /**
   * The Danbooru post this segment points at, set only for `suspicious`
   * segments: a suspicious upload's own post, or the post a suspicious
   * comment is attached to. Used to build the legend's `id:` link-out.
   */
  postId?: number;
  /**
   * Id used to anchor (`#`-scroll) this segment's row on its type's index
   * page: the post id for `upload` (gallery `#post_<id>`), else the native
   * record id (post_version, note_version, comment, …). The oldest in-window
   * value per type becomes the legend link's scroll target.
   */
  anchorId?: number;
}

/** Merged recent-activity result for the distribution strip. */
export interface ActivityDistribution {
  /** Most-recent-first, capped at the requested limit (e.g. 100). */
  recent: ActivitySegment[];
  /** Per-type tally within `recent` (all types present, zero-filled). */
  counts: Record<ActivityType, number>;
  /**
   * Deduped post ids of the `suspicious` segments in `recent` (uploads' own
   * posts + the posts suspicious comments sit on). Drives the legend's
   * "open the exact flagged posts" `id:` link; empty when none resolved.
   */
  suspiciousPostIds: number[];
  /**
   * Per type, the `anchorId` of the *oldest* in-window segment: the legend
   * link appends `#<prefix>_<id>` so the page scrolls to that boundary item.
   * Absent for types with no resolvable id. `suspicious` is excluded (its
   * anchor comes from {@link suspiciousPostIds}).
   */
  oldestAnchorByType: Partial<Record<ActivityType, number>>;
  /** How many feeds could not be loaded and are missing from the rest. */
  failedFeeds?: number;
}

/**
 * One upload in the profile-summary ("At a glance") pane's analysis. Built
 * from either the live recent-uploads fetch or a local scatter point, so the
 * fields only the live fetch carries are optional: `undefined` means
 * "unknown", and the summary skips whatever depends on it.
 */
export interface WindowPoint {
  id: number;
  /** Upload time (ms since epoch). */
  ts: number;
  del?: boolean;
  ban?: boolean;
  pending?: boolean;
  flagged?: boolean;
  score?: number;
  /** General tag count (current value, not the uploader's first version). */
  gentags: number;
  rating: string;
  copyrights?: string[];
  characters?: string[];
  /** The source's host (`core/source-sites`' `sourceHostOf`), when asked. */
  src?: string;
}

/** One site's share of a user's posts (`core/source-sites`' `tallySources`). */
export interface SourceSiteCount {
  site: string;
  count: number;
  /** The domain most of its posts' sources are on, to search them by. */
  domain: string;
  /** Every domain its posts' sources are on, most posts first
   * (`domain` the first). */
  domains: string[];
}

/** A user's posts by the site of their source. */
export interface SourceTally {
  /** Named sites, most posts first (ties by name). */
  sites: SourceSiteCount[];
  /** Posts whose source names no site the table knows, or is not a URL. */
  other: number;
  /** Posts without a source. */
  none: number;
  /** Every post counted. */
  total: number;
}

/** A tag and how many of the user's uploads carry it. */
export interface TagShare {
  tag: string;
  count: number;
}

/** Everything the profile summary needs, already loaded by the dashboard. */
export interface ProfileSummaryInput {
  /** Underscored user name, for `user:<name>` search links. */
  userName: string;
  firstUploadDate: Date | null;
  /** Total uploads (deleted included, as in Danbooru's default search). */
  total: number;
  /** Lifetime deleted uploads (status_dist), or null when unknown. */
  lifetimeDeleted: number | null;
  /** Other lifetime status counts (status_dist) for the lifetime view. */
  lifetimeStatus?: {pending: number; flagged: number; banned: number} | null;
  /** Raw tag names of the lifetime top copyrights / characters (pie). */
  copyrightTop: string[];
  characterTop: string[];
  /** Lifetime top tags with their upload counts (dashboard focus clause). */
  lifetimeFocus?: {copyright: TagShare[]; character: TagShare[]};
  /** Every locally synced upload: the "usual" baseline. */
  lifetimePoints: WindowPoint[];
  /** The most recent uploads (live fetch, or local newest-200 fallback). */
  window: WindowPoint[];
  /**
   * Dashboard only: each upload's day (`YYYY-MM-DD`, the account's
   * time zone), for the weekday and season lean.
   */
  uploadDays?: string[];
  /**
   * Dashboard only: how many copyright and character tags the uploads
   * carry, a series and its sub-series each counted; null when the rows
   * cannot stand for the pies.
   */
  breadth?: {
    copyrights: number;
    characters: number;
    /**
     * The artists the uploads are by and the one with the most, when the
     * rows hold their artist tags (fields version 4).
     */
    artists?: number;
    topArtist?: TagShare | null;
  } | null;
  /** Dashboard only: each year's uploads and top copyright, oldest first. */
  yearLeaders?: Array<{year: string; posts: number; top: TagShare | null}>;
  /**
   * The uploads by source site: all of them (`life`) and, on the dashboard,
   * those of the last 12 months (`lately`). The dashboard counts them from
   * the rows (fields version 4), the popover reads the cached Source pie;
   * null or absent when neither has them.
   */
  sources?: {life: SourceTally; lately: SourceTally | null} | null;
}

/** `recent`: newest-window view (popover). `lifetime`: all synced uploads (dashboard). */
export type SummaryScope = 'recent' | 'lifetime';
/**
 * How much the dashboard's card says (the viewer's choice): `brief` one
 * line of the essentials, `detailed` the habits written out as well.
 */
export type SummaryDetail = 'brief' | 'standard' | 'detailed';

/** Tone of a pane part: `good` praise, `info` neutral note, `warn`/`bad` concerns. */
export type SummarySeverity = 'good' | 'info' | 'warn' | 'bad';

/** Danbooru tag category of a tag-name link (drives its colour). */
export type SummaryTagCategory = 'copyright' | 'character';

/** A run of pane text; with `href` it renders as a link. */
export interface SummaryPart {
  text: string;
  href?: string;
  severity?: SummarySeverity;
  title?: string;
  category?: SummaryTagCategory;
  /** The raw tag name of a tag link: it gets a tag card. */
  tag?: string;
}

/** One upload-health finding about the recent window. */
export interface SummaryFlag {
  id: string;
  severity: SummarySeverity;
  /** Sort key within a severity: the share of the window it affects. */
  weight: number;
  part: SummaryPart;
}

/** Built pane content: up to two lines of parts. */
export interface ProfileSummary {
  lines: SummaryPart[][];
  /** Flags that did not fit inline (shown as "+N more"). */
  overflow: SummaryFlag[];
  /**
   * The lines are long enough to be paragraphs (the detailed card): an
   * empty line goes between them.
   */
  spaced?: boolean;
}

/**
 * User object from `/users.json`.
 * The project always requests `only=id,name,level_string` so other fields
 * are normally absent. `created_at` is included only on a few endpoints
 * that fetch the full user record.
 */
export interface DanbooruUser {
  id: number;
  name: string;
  level_string: string;
  created_at?: string;
}

/**
 * Tag object from `/tags.json`.
 * Category codes: 0=General, 1=Artist, 3=Copyright, 4=Character, 5=Meta.
 */
export interface DanbooruTag {
  id?: number;
  name: string;
  post_count: number;
  created_at: string;
  category: number;
}

/**
 * One entry from `/related_tag.json`'s `related_tags` array.
 *
 * Two response shapes coexist in the wild: some entries put `frequency`
 * directly on the item, others nest it inside a sub-object also called
 * `related_tag` (yes, the naming is confusing). Consumer code handles both
 * via `item.related_tag?.frequency ?? item.frequency`.
 */
export interface DanbooruRelatedTag {
  tag: {
    name: string;
    post_count?: number;
    category?: number;
  };
  frequency: number;
  related_tag?: {
    frequency: number;
  };
}

/** Top-level response from `/related_tag.json`. */
export interface DanbooruRelatedTagResponse {
  query?: string;
  /** Total post count for the query (e.g. `user:foo`); used to scale frequency → count. */
  post_count?: number;
  related_tags: DanbooruRelatedTag[];
}

/**
 * Tag implication entry from `/tag_implications.json`.
 * Used by `getTopLevelFlags()` (core/top-level-tags): if any implication
 * exists for a tag, it is
 * NOT considered top-level.
 */
export interface DanbooruTagImplication {
  id: number;
  antecedent_name: string;
  consequent_name: string;
  status?: string;
}

/**
 * User feedback entry from `/user_feedbacks.json`.
 * Body text is parsed for promotion/demotion history (see
 * `getPromotionHistory` / `getLevelChangeHistory`).
 */
export interface DanbooruUserFeedback {
  id?: number;
  user_id?: number;
  created_at: string;
  body: string;
  category?: string;
}

// =========================================================================
// End of Danbooru API Response Types
// =========================================================================

/** Cached tag analytics report stored in the `tag_analytics` table. */
export interface TagAnalyticsReport {
  tagName: string;
  updatedAt: number;
  data: TagAnalyticsMeta;
  /**
   * Timestamp (ms) of the last full monthly-count scan. Used by the 90-day
   * forced rescan policy in `fetchMonthlyCounts` to recover from slow
   * erosion that the 2% drift guard misses (rare individual post deletions
   * accumulating over time). Absent on pre-v12 records.
   */
  lastFullScanAt?: number;
  /**
   * Timestamp (ms) of the last refresh of the count-only deferred overlays
   * (statusCounts + ratingCounts). Decoupled from `updatedAt` because
   * `_checkCache` bumps `updatedAt` on every cache hit when refreshing
   * volatile post fields, but the count overlays only refresh when the
   * count-cache TTL elapses. Absent on older records.
   */
  countsUpdatedAt?: number;
}

/**
 * Monthly post count cache entry stored in the `tag_monthly_counts` table.
 * Key: `[tag+yearMonth]`. Distance-based TTL applied at read time:
 *   - current + last month: always stale (forced refetch, matches Delta sync)
 *   - 2–12 months old: 7 days
 *   - 13–36 months old: 30 days
 *   - 37+ months old: 180 days
 */
export interface MonthlyCountRecord {
  tag: string;
  /** `YYYY-MM`. */
  yearMonth: string;
  count: number;
  /** Fetch timestamp in ms since epoch. */
  fetchedAt: number;
  /**
   * The time zone whose calendar month this counts
   * (`core/account-time-zone.ts` `historyBasisOf`): `'utc'` for UTC (also
   * the mark of records written while months were UTC),
   * `tz:<IANA id>` for any other. Only rows of the viewer's account zone
   * are read; rows without a mark (the browser's months) are swept. Not
   * indexed, so adding it needed no schema version.
   */
  basis?: string;
}

/**
 * Cached top-level flag (tag_implications lookup) stored in the
 * `tag_implications_cache` table. Global cache, not tied to the current
 * analytics target tag. `tag_implications` is effectively immutable, so a
 * 180-day TTL is applied at read time.
 */
export interface TagImplicationCacheRecord {
  /**
   * Two key shapes coexist in this table:
   *  - `<tagName>`: antecedent-keyed (`getTopLevelFlags` lookup, populated
   *    by `fetchTopLevelTagsBatch`). The meaningful field is `isTopLevel`.
   *  - `consequent:<parent>`: consequent-keyed (sub-tag breakdown,
   *    populated by `fetchSubTagsForParents`). The meaningful
   *    field is `subs`; `isTopLevel` is a `false` placeholder ignored on
   *    read because callers query the two shapes by distinct key
   *    prefixes (no cross-contamination).
   */
  tagName: string;
  isTopLevel: boolean;
  /** Present for consequent-keyed rows: list of sub-tag candidate names. */
  subs?: string[];
  /** Fetch timestamp in ms since epoch. */
  fetchedAt: number;
  /**
   * Embedded schema version stamped at write time. Read sites compare
   * against `IMPLICATIONS_CACHE_SCHEMA_VERSION` to detect contract drift
   * (e.g. the URL changing between releases) without a Dexie version bump.
   * Optional in the type because older records on existing clones lack
   * the field; absence is treated as a mismatch and forces a re-fetch.
   */
  schemaVersion?: number;
}

/**
 * Result of a post sync. A worker that exhausts its retries stops quietly and
 * leaves the DB prefix-consistent, so the run resolves normally even though it
 * did not cover every page; this carries that distinction out to the
 * caller, which decides whether to report success or warn.
 */
export interface SyncOutcome {
  /** True only when every page was fetched and committed. */
  complete: boolean;
  /**
   * False when the run never began: no user id, or another sync already
   * holds the global lock. Nothing was fetched and nothing changed, which is
   * a different thing from "fetched part of it": there is no partial data to
   * warn about and no reason to force a post-paint revalidate. Callers must
   * check this before treating `complete: false` as an incomplete *fetch*.
   */
  started: boolean;
  /** The run did not begin because another tab is syncing this user. */
  elsewhere?: boolean;
}

/** One of the four report rankings of a tag page. */
export type RankingSlot =
  | 'uploaderAll'
  | 'approverAll'
  | 'uploaderYear'
  | 'approverYear';

/**
 * Posts per slice of a tag-page count pie (status, rating, commentary,
 * translation). `null` is a count that could not be had: lost after its
 * retry, a `null` from Danbooru, or over the viewer's search tag limit and
 * never asked. It shows as unknown and is never read as 0.
 */
export type TagCountMap = Record<string, number | null>;

/** Complete tag analytics metadata. */
export interface TagAnalyticsMeta {
  name: string;
  /** Category ID: 1=Artist, 3=Copyright, 4=Character. */
  category: number;
  post_count: number;
  created_at: string;
  updatedAt: number;
  /**
   * Timestamp (ms) of the last refresh of count-only overlays
   * (statusCounts + ratingCounts). Surfaced from the cache record so the
   * app layer can compare against the user-configured count-cache TTL
   * and decide whether to re-run the deferred counts on cache hit.
   */
  countsUpdatedAt?: number;
  firstPost?: DanbooruPost;
  hundredthPost?: DanbooruPost;
  timeToHundred?: number;
  historyData: HistoryEntry[];
  /**
   * The time zone whose calendar months `historyData` counts, marked as
   * `MonthlyCountRecord.basis`. A record is used only when it is the
   * viewer's account zone (`hasAccountHistory`); records without it were
   * written before the history followed the account's zone, and counted the
   * browser's months.
   */
  historyBasis?: string;
  /**
   * The history was not asked for: the viewer was logged out, and
   * Danbooru's reports need a login. `historyData` and the milestones are
   * empty; a logged-in viewer does not use such a record.
   */
  historyLocked?: boolean;
  precalculatedMilestones: MilestoneEntry[];
  rankings: {
    uploader: {
      allTime: UserRanking[];
      year: UserRanking[];
      first100: UserRanking[];
    };
    approver: {
      allTime: UserRanking[];
      year: UserRanking[];
      first100: UserRanking[];
    };
  };
  /**
   * Report rankings Danbooru did not return, with nothing cached in their
   * place: their list is empty and shows as unavailable, not as "No Data"
   * (a report that timed out, or a logged-out viewer, who is not asked:
   * reports need a login).
   */
  rankingsFailed?: RankingSlot[];
  statusCounts: TagCountMap;
  ratingCounts: TagCountMap;
  commentaryCounts?: TagCountMap;
  translationCounts?: TagCountMap;
  copyrightCounts?: Record<string, number>;
  characterCounts?: Record<string, number>;
  /**
   * Which related-tag pies hold exact counts. A large tag's are related-tag
   * approximations until the user opens that tab, which counts them; a small
   * tag's are counted from its posts. Absent = approximate.
   */
  relatedCountsExact?: {
    copyright?: boolean;
    character?: boolean;
    artist?: boolean;
  };
  /**
   * Top Artists: the tag's most frequent artists. Estimates from
   * `/related_tag.json` until counted (`relatedCountsExact.artist`); a small
   * tag's are counted from its posts. Absent on reports saved before it, and
   * on artist tags, which do not show it.
   */
  artistCounts?: Record<string, number>;
  latestPost?: DanbooruPost;
  trendingPost?: DanbooruPost;
  trendingPostNSFW?: DanbooruPost;
  /** The posts of the last day. Null when the count did not come. */
  newPostCount?: number | null;
}
