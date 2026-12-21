/**
 * Pure helpers for a tag's monthly post history from Danbooru's reports
 * (`/reports/posts.json` with `search[period]=month`): one request for the
 * whole history instead of one count per month (TASK.md T-301, PLAN.md 4.2).
 *
 * What the server does (danbooru/danbooru `75a7dcc`,
 * `ReportsController#show`, `Report#dataframe`, `Aggregatable#timeseries`):
 * - Reports need a login: a logged-out request gets 403 (`ReportPolicy`,
 *   since `0b537fc`, 2026-11-15).
 * - The reply is an array of rows `{date: "YYYY-MM-DD", posts: n}`, newest
 *   month first. Every month between `from` and `to` has a row: months
 *   without posts come back as 0 (`generate_series` + `COALESCE`).
 * - Months are calendar months in the viewer's account time zone
 *   (`core/account-time-zone.ts`), and so are `from` and `to`: `from` from
 *   its midnight, `to` up to the end of its day (`from...to.next_day`). The
 *   default `to` is a day ahead of today, in case the browser's clock is
 *   behind; the month that day reaches into can come back as a future
 *   bucket, which {@link trimMonthlyCounts} drops.
 * - Searches read a bare date as midnight in the same zone, so the month
 *   a bar counts is `date:YYYY-MM-01...<next month>-01`
 *   ({@link monthPostsQuery}).
 *
 * Until 2026-11-25 (danbooru `cb1bf4c`) months were UTC months and `to`
 * stopped at its 00:00; the history was built for that through v9.13.
 *
 * No network here: the data service (T-302) sends the request through the
 * shared rate limiter, where `/reports/` has its own lane.
 */
import {accountIanaZone, zonedDateString} from './account-time-zone';
import type {HistoryEntry} from '../types';

/** Posts per month of the account's time zone, keyed `YYYY-MM`. */
export type MonthlyCounts = Map<string, number>;

/** Earliest `from` worth asking for: Danbooru's first posts are from 2005. */
export const MONTHLY_REPORT_FROM = '2005-01-01';

/** Days past today that the default `to` reaches; see the module doc. */
const MONTHLY_REPORT_TO_MARGIN_DAYS = 1;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A reply that is not the list of month rows we asked for. */
export class MonthlyReportFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MonthlyReportFormatError';
  }
}

/** `YYYY-MM-DD` of the day `date` falls in, in `zone` (the account's). */
export function zonedDayString(
  date: Date,
  zone: string = accountIanaZone(),
): string {
  return zonedDateString(date, zone) ?? date.toISOString().slice(0, 10);
}

/**
 * The default `to`: today in `zone` plus
 * {@link MONTHLY_REPORT_TO_MARGIN_DAYS}; `to` counts its whole day.
 */
export function defaultReportTo(
  now: Date = new Date(),
  zone: string = accountIanaZone(),
): string {
  return zonedDayString(
    new Date(now.getTime() + MONTHLY_REPORT_TO_MARGIN_DAYS * DAY_MS),
    zone,
  );
}

/**
 * The reports URL for `tagName`'s monthly history. `status:any` so deleted
 * posts count, as on the tag's own post count; it is a free metatag, so the
 * search stays at one term for any viewer.
 *
 * @param range `from` / `to` as `YYYY-MM-DD`; default from
 *     {@link MONTHLY_REPORT_FROM} to {@link defaultReportTo}.
 */
export function buildMonthlyReportUrl(
  tagName: string,
  range: {from?: string; to?: string} = {},
  now: Date = new Date(),
): string {
  const params = new URLSearchParams({
    'search[tags]': `${tagName} status:any`,
    'search[period]': 'month',
    'search[from]': range.from ?? MONTHLY_REPORT_FROM,
    'search[to]': range.to ?? defaultReportTo(now),
  });
  return `/reports/posts.json?${params.toString()}`;
}

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])(?:-|$)/;

/**
 * Reads a monthly report reply into posts per month.
 *
 * Throws {@link MonthlyReportFormatError} on anything but an array of rows
 * with a dated `date` and a whole, non-negative `posts`. One bad row fails
 * the whole reply rather than leaving its month out: a missing month would
 * later read as a month without posts, a wrong 0 (decision G-4).
 */
export function parseMonthlyReport(body: unknown): MonthlyCounts {
  if (!Array.isArray(body)) {
    throw new MonthlyReportFormatError('Monthly report is not a list');
  }
  const counts: MonthlyCounts = new Map();
  for (const row of body as unknown[]) {
    const {date, posts} = (row ?? {}) as {date?: unknown; posts?: unknown};
    const month = typeof date === 'string' ? MONTH_KEY.exec(date) : null;
    if (!month) {
      throw new MonthlyReportFormatError(
        `Monthly report row without a date: ${JSON.stringify(row)}`,
      );
    }
    if (typeof posts !== 'number' || !Number.isInteger(posts) || posts < 0) {
      throw new MonthlyReportFormatError(
        `Monthly report row without a post count: ${JSON.stringify(row)}`,
      );
    }
    const key = `${month[1]}-${month[2]}`;
    counts.set(key, (counts.get(key) ?? 0) + posts);
  }
  return counts;
}

/**
 * Adds up the replies for parts of one range (layer 2 of T-302, which halves
 * a range the server could not finish). A month that two parts both report
 * is summed, never replaced (PLAN.md N-02); the halves of
 * {@link splitReportRange} share no day, so each month is in one of them.
 */
export function mergeMonthlyCounts(parts: MonthlyCounts[]): MonthlyCounts {
  const merged: MonthlyCounts = new Map();
  for (const part of parts) {
    for (const [month, posts] of part) {
      merged.set(month, (merged.get(month) ?? 0) + posts);
    }
  }
  return merged;
}

/** The `YYYY-MM` after `month`. */
function nextMonthKey(month: string): string {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12
    ? `${year + 1}-01`
    : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/** Months since year 0 for a `YYYY-MM…` string, to count and step months. */
function monthIndex(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/** `YYYY-MM-01` of a {@link monthIndex}. */
function monthStart(index: number): string {
  const year = Math.floor(index / 12);
  return `${year}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

/** The `YYYY-MM-01` after `month` (`YYYY-MM…`). */
export function nextMonthStart(month: string): string {
  return monthStart(monthIndex(month) + 1);
}

/**
 * `YYYY-MM-DD` of the day an instant falls in, in the account's time zone
 * (or `zone`), or null when it cannot be read. The tag dashboard shows
 * every date this way, like its months and like Danbooru: `created_at` is
 * written in that zone, and the browser's calendar may differ from it.
 */
export function accountDayOf(
  timestamp: string | number,
  zone: string = accountIanaZone(),
): string | null {
  return zonedDateString(timestamp, zone);
}

/**
 * `YYYY-MM-01` of the month an instant falls in, in the account's time zone
 * (or `zone`): the history bar a post belongs to. Null when `timestamp`
 * cannot be read.
 */
export function accountMonthStartOf(
  timestamp: string | number,
  zone: string = accountIanaZone(),
): string | null {
  const day = zonedDateString(timestamp, zone);
  return day ? `${day.slice(0, 7)}-01` : null;
}

/**
 * The post search a history bar opens: `tagName`'s posts in the month
 * starting `month` (`YYYY-MM-01`). Bare dates: Danbooru reads them as
 * midnight in the account's time zone, the zone the bars count in, and
 * `a...b` excludes `b`. Built from the string alone, so the browser's time
 * zone cannot shift it.
 */
export function monthPostsQuery(tagName: string, month: string): string {
  const start = `${month.slice(0, 7)}-01`;
  return `${tagName} date:${start}...${nextMonthStart(month)}`;
}

/**
 * The `date:` term of the search for a tag's first `posts` posts, from its
 * history: from the first month to the start of the month after the one
 * whose running total reaches `posts` (`a...b` excludes `b`; bare dates,
 * midnights in the account's time zone like the months); open-ended when
 * the total never gets there, null for an empty history.
 *
 * A narrow range keeps the search small: the open `date:>=<first month>`
 * matched the whole tag (1.1M posts for touhou) and could answer 500.
 */
export function firstPostsDateTerm(
  history: HistoryEntry[],
  posts: number,
): string | null {
  const first = history[0];
  if (!first) return null;
  const start = `${first.date.slice(0, 7)}-01`;
  const reached = history.find(h => h.cumulative >= posts);
  if (!reached) return `date:>=${start}`;
  return `date:${start}...${nextMonthStart(reached.date)}`;
}

/** Every `YYYY-MM` from `from` to `to`, both included (empty if reversed). */
export function monthKeysBetween(from: string, to: string): string[] {
  const keys: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonthKey(m)) {
    keys.push(m);
  }
  return keys;
}

/**
 * Where to halve a report range the server could not finish in time
 * (layer 2 of T-302) at the first day of the month in the middle, or null
 * when either half would cover fewer than `minMonths` months — the
 * smallest piece worth asking for on its own.
 *
 * The halves are `[from, firstTo]` and `[secondFrom, to]`, `firstTo` the
 * day before `secondFrom`: Danbooru counts `to`'s whole day, so halves
 * meeting on one date counted that day twice.
 */
export function splitReportRange(
  from: string,
  to: string,
  minMonths: number,
): {firstTo: string; secondFrom: string} | null {
  const first = monthIndex(from);
  const months = monthIndex(to) - first + 1;
  const half = Math.floor(months / 2);
  if (half < minMonths || months - half < minMonths) return null;
  const secondFrom = monthStart(first + half);
  const [y, m] = secondFrom.split('-').map(Number);
  const firstTo = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  return {firstTo, secondFrom};
}

/**
 * The history the chart shows: one entry per month, in order, from the
 * tag's first month with posts to the last month asked for (at most the
 * current month in `zone`, the account's time zone), with a running total.
 *
 * - Months before the first one with posts are dropped (the request starts
 *   in 2005 for every tag).
 * - Months after the current month are dropped (the `to` margin).
 * - Months without posts in between, and up to the last month asked for,
 *   stay as 0. The server sends them as 0; one missing in between is
 *   filled with 0 too, so the chart always gets consecutive months.
 *
 * A tag without posts gives an empty history.
 */
export function trimMonthlyCounts(
  counts: MonthlyCounts,
  now: Date = new Date(),
  zone: string = accountIanaZone(),
): HistoryEntry[] {
  const current = zonedDayString(now, zone).slice(0, 7);
  const months = [...counts.keys()].filter(m => m <= current).sort();
  const first = months.find(m => (counts.get(m) ?? 0) > 0);
  if (first === undefined) return [];
  const last = months[months.length - 1];

  const history: HistoryEntry[] = [];
  let cumulative = 0;
  for (let month = first; month <= last; month = nextMonthKey(month)) {
    const count = counts.get(month) ?? 0;
    cumulative += count;
    history.push({date: `${month}-01`, count, cumulative});
  }
  return history;
}

/**
 * Reads a grouped report (`search[group]` without `search[period]`): rows
 * like `{rating: "g", posts: 12}` or `{is_deleted: true, posts: 3}`, one
 * per value that has posts. Keys are the values as strings. Throws on
 * anything but such a list, so a broken reply is never read as zeros.
 */
export function parseGroupReport(
  body: unknown,
  column: string,
): Map<string, number> {
  if (!Array.isArray(body)) throw new Error('Group report is not a list');
  const counts = new Map<string, number>();
  for (const row of body as unknown[]) {
    const r = (row ?? {}) as Record<string, unknown>;
    const value = r[column];
    const posts = r['posts'];
    if (
      (typeof value !== 'string' && typeof value !== 'boolean') ||
      typeof posts !== 'number' ||
      !Number.isInteger(posts) ||
      posts < 0
    ) {
      throw new Error(`Group report row unreadable: ${JSON.stringify(row)}`);
    }
    const key = String(value);
    counts.set(key, (counts.get(key) ?? 0) + posts);
  }
  return counts;
}
