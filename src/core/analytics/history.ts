/**
 * What the uploads and the account did over time: the sync's state, the summary
 * and monthly numbers, promotions and the timeline.
 */
import type {ApiItem} from '../data-manager';
import {createLogger} from '../logger';
import type {
  TargetUser,
  ScatterDataPoint,
  UserStatsRecord,
  DanbooruUserFeedback,
} from '../../types';
import type {
  SummaryStats,
  MonthlyStatEntry,
  PromotionEvent,
  LevelChangeEvent,
  TimelineMilestone,
} from './types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/**
 * Uploads per day key, all time and since `oneYearAgo`, with the first and
 * last upload: the summary's pass over a {@link RowSnapshot}.
 */
function tallyUploadDays(
  points: ScatterDataPoint[],
  days: string[],
  oneYearAgo: Date,
): {
  historyAll: Record<string, number>;
  history1Year: Record<string, number>;
  first: Date | null;
  last: Date | null;
  count1Year: number;
} {
  const historyAll: Record<string, number> = {};
  const history1Year: Record<string, number> = {};
  const since = oneYearAgo.getTime();
  let first = Infinity;
  let last = -Infinity;
  let count1Year = 0;
  for (let i = 0; i < points.length; i++) {
    const day = days[i];
    historyAll[day] = (historyAll[day] || 0) + 1;
    const at = points[i].d;
    if (at < first) first = at;
    if (at > last) last = at;
    if (at >= since) {
      history1Year[day] = (history1Year[day] || 0) + 1;
      count1Year++;
    }
  }
  return {
    historyAll,
    history1Year,
    first: Number.isFinite(first) ? new Date(first) : null,
    last: Number.isFinite(last) ? new Date(last) : null,
    count1Year,
  };
}

/** The day with the most uploads; on a tie, the first one met. */
function busiestDay(history: Record<string, number>): {
  count: number;
  date: string;
} {
  let count = 0;
  let date = 'N/A';
  for (const [day, n] of Object.entries(history)) {
    if (n > count) {
      count = n;
      date = day;
    }
  }
  return {count, date};
}

/** The longest run of consecutive days among sorted `YYYY-MM-DD` keys. */
function longestStreak(sortedDates: string[]): {
  length: number;
  start: string | null;
  end: string | null;
} {
  let best = {
    length: 0,
    start: null as string | null,
    end: null as string | null,
  };
  let current = 0;
  let currentStart: string | null = null;
  let previous: Date | null = null;
  for (const dateStr of sortedDates) {
    const d = new Date(dateStr);
    d.setHours(0, 0, 0, 0);
    if (!previous) {
      current = 1;
      currentStart = dateStr;
    } else {
      const diffDays = Math.round(
        (d.getTime() - previous.getTime()) / (1000 * 60 * 60 * 24),
      );
      if (diffDays === 1) {
        current++;
      } else if (diffDays > 1) {
        current = 1;
        currentStart = dateStr;
      }
    }
    if (current > best.length) {
      best = {length: current, start: currentStart, end: dateStr};
    }
    previous = d;
  }
  return best;
}

/**
 * Retrieves synchronization statistics for a specific user from the local database.
 * @param {!Object} userInfo The user's information object.
 * @return {Promise<{count: number, lastSync: ?string}>} Object containing post count and last sync date.
 */
export async function getSyncStats(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<{count: number; lastSync: string | null}> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return {count: 0, lastSync: null};

  // Walks the [uploader_id+created_at] compound index (DB v11) from the
  // newest post backwards and stops at the first hit, so the latest entry
  // for this specific user is resolved in O(log n) instead of scanning the
  // full posts table (a scan not keyed by user could also return another
  // user's latest created_at).
  const [count, lastEntry] = await Promise.all([
    manager.rowCount(uploaderId),
    manager.db.posts
      .where('[uploader_id+created_at]')
      .between([uploaderId, ''], [uploaderId, '\uffff'])
      .last(),
  ]);

  return {
    count,
    lastSync: lastEntry ? lastEntry.created_at : null,
  };
}

/**
 * Calculates summary statistics including max uploads, streaks, and active days.
 * Iterates through all synced posts for the user to determine the most active day and longest upload streak.
 * @param {!Object} userInfo The user's information object.
 * @return {Promise<{maxUploads: number, maxDate: string, firstUploadDate: ?Date, lastUploadDate: ?Date, count1Year: number, maxUploads1Year: number, maxDate1Year: string, maxStreak: number, maxStreakStart: ?string, maxStreakEnd: ?string, activeDays: number}>} Summary stats.
 */
export async function getSummaryStats(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<SummaryStats> {
  const empty = () =>
    ({
      maxUploads: 0,
      maxDate: 'N/A',
      firstUploadDate: null,
      lastUploadDate: null,
    }) as SummaryStats;
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return empty();

  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

  // From the open's one scan of the rows, in the same row order.
  const {points, days} = await manager.getRowSnapshot(uploaderId);
  if (points.length === 0) return empty();

  const tally = tallyUploadDays(points, days, oneYearAgo);
  const sortedDates = Object.keys(tally.historyAll).sort();
  const all = busiestDay(tally.historyAll);
  const lastYear = busiestDay(tally.history1Year);
  const streak = longestStreak(sortedDates);

  return {
    maxUploads: all.count,
    maxDate: all.date,
    firstUploadDate: tally.first,
    lastUploadDate: tally.last,
    count1Year: tally.count1Year,
    maxUploads1Year: lastYear.count,
    maxDate1Year: lastYear.date,
    maxStreak: streak.length,
    maxStreakStart: streak.start,
    maxStreakEnd: streak.end,
    activeDays: sortedDates.length,
  };
}

/**
 * Aggregates post counts by month from the local IndexedDB.
 * Handles linear timeline generation by filling gaps with 0-count months.
 * @param {!Object} userInfo The user's information object.
 * @param {?Date=} minDate Optional start date to ensure the timeline begins at a specific point.
 * @return {Promise<!Array<{date: string, count: number, label: string}>>} Array of monthly stats.
 */
export async function getMonthlyStats(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  minDate: Date | null,
): Promise<MonthlyStatEntry[]> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return [];

  const counts: Record<string, number> = {}; // "2023-01": 5
  const ratings = new Map<string, MonthlyStatEntry['ratings']>();

  // From the open's one scan of the rows: a day key's first seven
  // characters are `created_at`'s ("YYYY-MM"); `days[i]` is `points[i]`'s.
  const {days, points} = await manager.getRowSnapshot(uploaderId);
  days.forEach((day, i) => {
    const month = day.substring(0, 7);
    counts[month] = (counts[month] || 0) + 1;
    const r = points[i]?.r;
    if (r !== 'g' && r !== 's' && r !== 'q' && r !== 'e') return;
    const split = ratings.get(month) ?? {g: 0, s: 0, q: 0, e: 0};
    split[r]++;
    ratings.set(month, split);
  });

  // Convert to array and Fill Gaps for Linear timeline
  let results: MonthlyStatEntry[] = [];
  const keys = Object.keys(counts).sort();

  if (keys.length > 0) {
    let startKey = keys[0];
    const endKey = keys[keys.length - 1];

    // Extend start date if minDate is provided and earlier
    if (minDate) {
      const mY = minDate.getFullYear();
      const mM = minDate.getMonth() + 1;
      const mKey = `${mY}-${String(mM).padStart(2, '0')}`;
      if (mKey < startKey) startKey = mKey;
    }

    let [y, m] = startKey.split('-').map(Number);
    const [endY, endM] = endKey.split('-').map(Number);

    // Loop until we pass endYear/endMonth
    while (y < endY || (y === endY && m <= endM)) {
      const k = `${y}-${String(m).padStart(2, '0')}`;
      results.push({
        date: k,
        count: counts[k] || 0,
        label: k,
        ratings: ratings.get(k) ?? {g: 0, s: 0, q: 0, e: 0},
      });

      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
  } else {
    // No data
    results = [];
  }

  return results;
}

/**
 * Fetches user-level aggregate counts (gentags<10 / tagcount<10) used by
 * the scatter plot Tag Count mode Y=10 click feature. Cached in the
 * `user_stats` table with a 24h expiry.
 *
 * @param userInfo Target user
 * @param force If true, ignore cache and refetch
 */
export async function getUserStats(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  force: boolean,
): Promise<{gentags_lt_10: number; tagcount_lt_10: number} | null> {
  const userId = userInfo.id;
  if (!userId) return null;

  // Local rows: always current, no count; stored all the same, so the
  // cache stays filled for when the rows cannot be used.
  const local = await manager.getLocalDistributions(parseInt(userId));
  if (local) {
    const fromRows = {
      gentags_lt_10: local.gentagsUnder10,
      tagcount_lt_10: local.tagcountUnder10,
    };
    await manager.db.user_stats.put({
      userId,
      ...fromRows,
      updated_at: Date.now(),
    });
    return fromRows;
  }

  if (!force) {
    const cached = await manager.db.user_stats.get(userId);
    if (cached && Date.now() - cached.updated_at < 24 * 60 * 60 * 1000) {
      return {
        gentags_lt_10: cached.gentags_lt_10,
        tagcount_lt_10: cached.tagcount_lt_10,
      };
    }
  }

  const normalizedName = userInfo.name.replace(/ /g, '_');
  const fetchCount = (tagQuery: string): Promise<number | null> =>
    manager.fetchRemoteCount(tagQuery).catch(e => {
      log.warn('Count query failed for user stats', {tagQuery, error: e});
      return null;
    });

  const [gentags, tagcount] = await Promise.all([
    fetchCount(`user:${normalizedName} gentags:<10`),
    fetchCount(`user:${normalizedName} tagcount:<10`),
  ]);
  if (gentags === null || tagcount === null) {
    // A lost count is not a 0: keep whatever was stored (even past its
    // 24 h) and store nothing, so the next open asks again.
    const stale = await manager.db.user_stats.get(userId);
    return stale
      ? {
          gentags_lt_10: stale.gentags_lt_10,
          tagcount_lt_10: stale.tagcount_lt_10,
        }
      : null;
  }

  const record: UserStatsRecord = {
    userId,
    gentags_lt_10: gentags,
    tagcount_lt_10: tagcount,
    updated_at: Date.now(),
  };
  await manager.db.user_stats.put(record);

  return {gentags_lt_10: gentags, tagcount_lt_10: tagcount};
}

/**
 * Fetches the date when the user was promoted to a level that can approve posts (Approver+).
 * @param {string} userName
 * @return {Promise<string|null>} ISO date string (YYYY-MM-DD) or null.
 */
export async function fetchPromotionDate(
  manager: AnalyticsDataManager,
  userName: string,
): Promise<string | null> {
  const history = await manager.getPromotionHistory({name: userName});
  // Look for promotion to Approver, Admin, Moderator, etc.
  // Roles: Member -> Gold -> Platinum -> Builder -> Contributor -> Approver -> Moderator -> Admin
  // We look for the FIRST event where they reached 'Approver' level or higher.
  // Since it's hard to parse exact level order from text, we just look for 'Approver', 'Moderator', 'Admin'.
  // Actually, 'Builder' might also be relevant if we track that. But user asked for Approvals.
  // Let's assume 'Approver' or higher.

  // Simplified: Just find the earliest "Promoted to X" where X is Approver+.
  // But for safety, let's just use the logic: "When did they start approving?"
  // Better: Use the /user_feedbacks result to find "promoted to Approver".

  const targetRoles = ['Approver', 'Moderator', 'Admin'];
  const promoEvent = history.find(h =>
    targetRoles.some(r => h.role.includes(r)),
  );

  if (promoEvent) {
    return promoEvent.date.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Fetches promotion history from user feedbacks.
 * @param {Object} userInfo The user's info object.
 * @return {Promise<Array<{date: Date, role: string}>>}
 */
export async function getPromotionHistory(
  manager: AnalyticsDataManager,
  userInfo: {
    name: string;
  },
): Promise<PromotionEvent[]> {
  if (!userInfo.name) return [];
  try {
    const normalizedName = userInfo.name.replace(/ /g, '_');
    const url = `/user_feedbacks.json?commit=Search&search%5Bbody_matches%5D=promoted&search%5Buser_name%5D=${encodeURIComponent(normalizedName)}`;
    const feedbacks = await manager.rateLimiter.fetch(url).then(r => r.json());

    if (!Array.isArray(feedbacks)) return [];

    return feedbacks
      .map((f: DanbooruUserFeedback) => {
        // Parse Body: "promoted to a Builder level account"
        const match = f.body.match(/promoted to a (.+?) level/i);
        const role = match ? match[1] : 'Unknown';
        return {
          date: new Date(f.created_at),
          role: role,
        };
      })
      .filter((item: PromotionEvent) => item.role !== 'Unknown')
      .sort(
        (a: PromotionEvent, b: PromotionEvent) =>
          a.date.getTime() - b.date.getTime(),
      );
  } catch (e: unknown) {
    log.error('Failed to fetch promotion history', {error: e});
    return [];
  }
}

/**
 * Fetches user level change history from user_feedbacks API.
 * Handles both "from X to Y" and "to Y from X" body formats.
 * @param {!Object} userInfo The user's info object.
 * @return {!Promise<!Array<!LevelChangeEvent>>}
 */
export async function getLevelChangeHistory(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
): Promise<LevelChangeEvent[]> {
  if (!userInfo.name) return [];
  const normalizedName = userInfo.name.replace(/ /g, '_');

  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'level_change_history';

  const cached = await manager.tryGetCachedStats<
    Array<Omit<LevelChangeEvent, 'date'> & {date: string}>
  >(cacheKey, uploaderId, forceRefresh);
  if (cached) {
    // Dates were JSON-stringified to strings when cached: revive them.
    return cached.map(e => ({...e, date: new Date(e.date)}));
  }

  // Known Danbooru levels ordered by rank (lowest → highest)
  const LEVEL_HIERARCHY = [
    'Restricted',
    'Member',
    'Gold',
    'Platinum',
    'Builder',
    'Contributor',
    'Janitor',
    'Approver',
    'Moderator',
    'Admin',
    'Owner',
  ];
  const levelRank = new Map(
    LEVEL_HIERARCHY.map((l, i) => [l.toLowerCase(), i]),
  );

  /**
   * Parses a feedback body into {fromLevel, toLevel, isPromotion} or null.
   * Extracts all known level names from text, then uses promotion/demotion
   * keyword + level hierarchy to determine from/to direction.
   */
  const parse = (
    body: string,
  ): {fromLevel: string; toLevel: string; isPromotion: boolean} | null => {
    // Find all known levels mentioned in the body (case-insensitive, unique)
    const found: string[] = [];
    const bodyLower = body.toLowerCase();
    for (const level of LEVEL_HIERARCHY) {
      if (bodyLower.includes(level.toLowerCase()) && !found.includes(level)) {
        found.push(level);
      }
    }
    if (found.length < 2) return null;

    // Determine promotion vs demotion from keywords
    const isPromotion = /promot/i.test(body);

    // Sort the two levels by hierarchy rank
    const sorted = found
      .slice(0, 2)
      .sort(
        (a, b) =>
          (levelRank.get(a.toLowerCase()) ?? 0) -
          (levelRank.get(b.toLowerCase()) ?? 0),
      );
    const [lower, higher] = sorted;

    // Promotion: lower → higher, Demotion: higher → lower
    return isPromotion
      ? {fromLevel: lower, toLevel: higher, isPromotion: true}
      : {fromLevel: higher, toLevel: lower, isPromotion: false};
  };

  try {
    const base = `/user_feedbacks.json?commit=Search&search[category]=neutral&search[user_name]=${encodeURIComponent(normalizedName)}`;
    // A refused request or an error body is a failure, not "no changes":
    // read as none it would be saved, and shown, as an account that was
    // never promoted.
    const feedbacks = async (words: string): Promise<ApiItem[]> => {
      const response = await manager.rateLimiter.fetch(
        `${base}&search[body_matches]=${words}`,
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) throw new Error('Not a list');
      return rows as ApiItem[];
    };
    const all = (
      await Promise.all([
        feedbacks('promoted+to+from'),
        feedbacks('demoted+to+from'),
      ])
    ).flat();

    const events: LevelChangeEvent[] = [];
    for (const fb of all) {
      const body: string = fb.body || '';
      const parsed = parse(body);
      if (!parsed) continue;
      events.push({
        date: new Date(fb.created_at),
        fromLevel: parsed.fromLevel,
        toLevel: parsed.toLevel,
        isPromotion: parsed.isPromotion,
      });
    }

    // Sort oldest first, deduplicate by date+fromLevel+toLevel
    events.sort((a, b) => a.date.getTime() - b.date.getTime());
    const seen = new Set<string>();
    const dedup = events.filter(e => {
      const key = `${e.date.getTime()}-${e.fromLevel}-${e.toLevel}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (uploaderId) await manager.saveStats(cacheKey, uploaderId, dedup);
    return dedup;
  } catch (e: unknown) {
    log.warn('Failed to fetch level change history', {error: e});
    // The changes saved before are still true; without them the widgets
    // are told the load failed ({@link AnalyticsDataManager.loadFailed}).
    const saved = uploaderId
      ? ((await manager.getStats(cacheKey, uploaderId)) as Array<
          Omit<LevelChangeEvent, 'date'> & {date: string}
        > | null)
      : null;
    if (saved) return saved.map(e => ({...e, date: new Date(e.date)}));
    return manager.failedLoad(cacheKey);
  }
}

/**
 * Fetches milestone posts for the timeline (100th, 1000th, 10000th, N*10000th).
 * Lightweight: no thumbnail fetch, date only.
 * @param {!Object} userInfo The user's info object.
 * @return {!Promise<!Array<!TimelineMilestone>>}
 */
export async function getTimelineMilestones(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<TimelineMilestone[]> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return [];

  const total = await manager.rowCount(uploaderId);
  if (total === 0) return [];

  const targets: number[] = [];
  if (total >= 100) targets.push(100);
  if (total >= 1000) targets.push(1000);
  for (let i = 10000; i <= total; i += 10000) targets.push(i);

  if (targets.length === 0) return [];

  const matches: ApiItem[] = await manager.db.posts
    .where('[uploader_id+no]')
    .anyOf(targets.map(no => [uploaderId, no]))
    .toArray();

  const map = new Map(matches.map(p => [p.no, p]));

  return targets
    .map(t => {
      const p = map.get(t);
      if (!p || !p.created_at) return null;
      return {index: t, date: new Date(p.created_at)};
    })
    .filter(Boolean) as TimelineMilestone[];
}
