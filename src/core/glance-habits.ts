/**
 * Lifetime habits for the dashboard's At a glance (v10): which series led
 * which years, a lean toward the weekend, a weekday or a season, and how
 * many tags the uploads span. Pure: the numbers only, worded by
 * `profile-summary.ts`. No request: the inputs come from the open's one
 * scan of the rows and the taste timeline.
 */
import type {TagShare} from '../types';
import {NOT_AN_ARTIST} from './related-tag-rerank';

/** A year's uploads and its most uploaded copyright (the taste timeline's). */
export interface YearLeader {
  /** `YYYY`, in the account's time zone. */
  year: string;
  posts: number;
  top: TagShare | null;
}

/** Years in a row that one copyright led. */
interface TasteEra {
  tag: string;
  from: string;
  to: string;
}

/** The latest era and the last one before it led by another copyright. */
export interface TasteShift {
  before: TasteEra;
  after: TasteEra;
  /** Whether `after` runs to the latest year with uploads. */
  current: boolean;
}

/** A year leads only with this many uploads… */
const ERA_MIN_POSTS = 30;
/** …and its top copyright on this share of them. */
const ERA_MIN_SHARE = 0.25;
/** An era is this many years in a row at least. */
const ERA_MIN_YEARS = 2;

/**
 * The shift between the last two eras led by different copyrights, or
 * null when no copyright led two years in a row, or only one ever did.
 * `leaders` is oldest first.
 */
export function tasteShift(leaders: YearLeader[]): TasteShift | null {
  const runs: TasteEra[] = [];
  for (const l of leaders) {
    const led =
      l.top &&
      l.posts >= ERA_MIN_POSTS &&
      l.top.count / l.posts >= ERA_MIN_SHARE
        ? l.top.tag
        : null;
    if (!led) continue;
    const last = runs[runs.length - 1];
    if (last?.tag === led && Number(last.to) === Number(l.year) - 1) {
      last.to = l.year;
    } else {
      runs.push({tag: led, from: l.year, to: l.year});
    }
  }
  const eras = runs.filter(
    r => Number(r.to) - Number(r.from) + 1 >= ERA_MIN_YEARS,
  );
  const after = eras[eras.length - 1];
  if (!after) return null;
  const before = [...eras].reverse().find(e => e.tag !== after.tag);
  if (!before) return null;
  return {
    after,
    before,
    current: after.to === leaders[leaders.length - 1].year,
  };
}

/** Uploads a lean needs before it is read. */
const HABIT_MIN_UPLOADS = 300;
/** Saturday and Sunday hold 2/7 (29%) of days: a lean is far from that. */
const WEEKEND_HIGH = 0.4;
const WEEKEND_LOW = 0.15;
/** One weekday holds 1/7 (14%). */
const DAY_HIGH = 0.25;

/** A lean of the uploads' weekdays (0 = Sunday … 6 = Saturday). */
export type WeekLean =
  | {kind: 'weekend' | 'weekday'; share: number}
  | {kind: 'day'; day: number; share: number};

/** Weekday of a `YYYY-MM-DD` day as written (no time zone moves it). */
function weekdayOf(day: string): number {
  return new Date(`${day.slice(0, 10)}T00:00:00Z`).getUTCDay();
}

/** The uploads' weekdays: the weekend's share and the busiest day's. */
export interface WeekShares {
  weekend: number;
  /** 0 = Sunday … 6 = Saturday. */
  day: number;
  dayShare: number;
}

/**
 * The weekend's share of the uploads and the weekday with the most, or null
 * under 300 uploads. `days` are the uploads' days in the account's time
 * zone, one per upload.
 */
export function weekShares(days: string[]): WeekShares | null {
  if (days.length < HABIT_MIN_UPLOADS) return null;
  const perDay = new Array<number>(7).fill(0);
  const memo = new Map<string, number>();
  for (const day of days) {
    let w = memo.get(day);
    if (w === undefined) {
      w = weekdayOf(day);
      memo.set(day, w);
    }
    perDay[w]++;
  }
  const n = days.length;
  const top = perDay.indexOf(Math.max(...perDay));
  return {
    weekend: (perDay[0] + perDay[6]) / n,
    day: top,
    dayShare: perDay[top] / n,
  };
}

/**
 * The weekend's share when it is far from its 29%, else one weekday's when
 * it holds 25% or more, else null.
 */
export function weekLean(days: string[]): WeekLean | null {
  const shares = weekShares(days);
  if (!shares) return null;
  const {weekend, day, dayShare} = shares;
  if (weekend >= WEEKEND_HIGH) return {kind: 'weekend', share: weekend};
  if (weekend <= WEEKEND_LOW) return {kind: 'weekday', share: weekend};
  return dayShare >= DAY_HIGH ? {kind: 'day', day, share: dayShare} : null;
}

type Season = 'winter' | 'spring' | 'summer' | 'autumn';

/** Months 1–12 to their season (December with January and February). */
const SEASON_OF_MONTH: Season[] = [
  'winter',
  'winter',
  'spring',
  'spring',
  'spring',
  'summer',
  'summer',
  'summer',
  'autumn',
  'autumn',
  'autumn',
  'winter',
];
const SEASONS: Season[] = ['winter', 'spring', 'summer', 'autumn'];
/** A season holds a quarter: a lean is this share or more. */
const SEASON_HIGH = 0.35;
/** A year counts with this many uploads… */
const SEASON_MIN_YEAR_UPLOADS = 50;
/** …and a lean needs this many such years. */
const SEASON_MIN_YEARS = 2;

export interface SeasonLean {
  season: Season;
  /** The season's share of a year's uploads, averaged over the years. */
  share: number;
}

/**
 * The season with the largest share of a year's uploads on average, or
 * null. Only whole years count — those after the first upload's year and
 * before the latest's — each as much as another, so a year of growth does
 * not tilt the result toward its later months.
 */
export function seasonShares(days: string[]): SeasonLean | null {
  if (days.length < HABIT_MIN_UPLOADS) return null;
  const years = new Map<string, number[]>();
  let first = '9999';
  let last = '0000';
  for (const day of days) {
    const year = day.slice(0, 4);
    if (year < first) first = year;
    if (year > last) last = year;
    let months = years.get(year);
    if (!months) {
      months = new Array<number>(12).fill(0);
      years.set(year, months);
    }
    months[Number(day.slice(5, 7)) - 1]++;
  }
  const shares: Record<Season, number> = {
    winter: 0,
    spring: 0,
    summer: 0,
    autumn: 0,
  };
  let counted = 0;
  for (const [year, months] of years) {
    if (year === first || year === last) continue;
    const total = months.reduce((a, b) => a + b, 0);
    if (total < SEASON_MIN_YEAR_UPLOADS) continue;
    counted++;
    months.forEach((n, m) => (shares[SEASON_OF_MONTH[m]] += n / total));
  }
  if (counted < SEASON_MIN_YEARS) return null;
  const season = SEASONS.reduce((a, b) => (shares[b] > shares[a] ? b : a));
  return {season, share: shares[season] / counted};
}

/** {@link seasonShares}' season when it holds 35% or more, or null. */
export function seasonLean(days: string[]): SeasonLean | null {
  const top = seasonShares(days);
  return top && top.share >= SEASON_HIGH ? top : null;
}

/** How steadily the uploads come. */
export interface UploadRhythm {
  /** The share of the days, first upload to latest, with an upload. */
  activeShare: number;
  /** Uploads on such a day, on average. */
  perActiveDay: number;
}

const DAY_MS = 86_400_000;
/** A shorter time from the first upload to the latest says nothing. */
const RHYTHM_MIN_DAYS = 30;

/**
 * On how many of the days from the first upload to the latest there was an
 * upload, and how many on such a day; null under 300 uploads or 30 days.
 */
export function uploadRhythm(days: string[]): UploadRhythm | null {
  if (days.length < HABIT_MIN_UPLOADS) return null;
  const active = new Set<string>();
  let first = '9999-99-99';
  let last = '0000-00-00';
  for (const full of days) {
    const day = full.slice(0, 10);
    active.add(day);
    if (day < first) first = day;
    if (day > last) last = day;
  }
  const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const span = Math.round((at(last) - at(first)) / DAY_MS) + 1;
  if (!(span >= RHYTHM_MIN_DAYS)) return null;
  return {
    activeShare: active.size / span,
    perActiveDay: days.length / active.size,
  };
}

/**
 * How many artists the uploads are by, and the one with the most (the
 * first by name on a tie); tags that name no artist are left out.
 */
export function artistBreadth(artists: ReadonlyMap<string, number>): {
  artists: number;
  topArtist: TagShare | null;
} {
  let count = 0;
  let top: TagShare | null = null;
  for (const [tag, uploads] of artists) {
    if (NOT_AN_ARTIST.has(tag)) continue;
    count++;
    if (
      !top ||
      uploads > top.count ||
      (uploads === top.count && tag < top.tag)
    ) {
      top = {tag, count: uploads};
    }
  }
  return {artists: count, topArtist: top};
}

/** "about" numbers: exact below 100, then to the ten, then to the hundred. */
export function approxCount(n: number): number {
  if (n < 100) return n;
  if (n < 1000) return Math.round(n / 10) * 10;
  return Math.round(n / 100) * 100;
}
