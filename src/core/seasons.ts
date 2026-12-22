/**
 * The dashboards' seasons (v10): two weeks of the year each, the window
 * behind the widgets takes a season's drawings and, on the user dashboard,
 * its colour (`ui/seasonal-backdrop.ts`). The widgets keep the dashboard's
 * light or dark theme; only the backdrop changes. The days are the
 * viewer's account time zone's, as every date the dashboards show. Adding
 * a season is one entry here and its drawing.
 *
 * Two birthdays take a single day each: the day the dashboard's user
 * joined Danbooru, and Danbooru's own, the day of post #1.
 */
import {zonedDateString} from './account-time-zone';

export type SeasonId =
  | 'sakura'
  | 'fireworks'
  | 'halloween'
  | 'christmas'
  | 'joinday'
  | 'siteday';

/** What the backdrop draws: a season, or a birthday. */
export interface Backdrop {
  id: SeasonId;
  name: string;
  /**
   * The user dashboard window's colour behind the widgets. Every text
   * colour of the dashboard's theme that can sit on it reaches 4.5:1 there
   * (the light theme's muted grey with the darker grey the backdrop CSS
   * sets).
   */
  backdrop: {light: string; dark: string};
}

export interface Season extends Backdrop {
  /** First day, `MM-DD`, inclusive. */
  start: string;
  /** Last day, `MM-DD`, inclusive. Before `start` for a season that
   * runs over the new year. */
  end: string;
}

export const SEASONS: readonly Season[] = [
  {
    id: 'sakura',
    name: 'Cherry blossoms',
    start: '03-25',
    end: '04-07',
    backdrop: {light: '#fff0f5', dark: '#221a30'},
  },
  {
    id: 'fireworks',
    name: 'Summer fireworks',
    start: '08-01',
    end: '08-14',
    backdrop: {light: '#eef2fb', dark: '#0c1230'},
  },
  {
    id: 'halloween',
    name: 'Halloween',
    start: '10-18',
    end: '10-31',
    backdrop: {light: '#f8f1e4', dark: '#1e1924'},
  },
  {
    id: 'christmas',
    name: 'Christmas',
    start: '12-12',
    end: '12-25',
    backdrop: {light: '#f1f6f2', dark: '#0f211a'},
  },
];

/** The season a day (`YYYY-MM-DD` or `MM-DD`) falls in, or null. */
export function seasonOn(day: string): Season | null {
  const md = day.slice(-5);
  for (const season of SEASONS) {
    const inside =
      season.start <= season.end
        ? md >= season.start && md <= season.end
        : md >= season.start || md <= season.end;
    if (inside) return season;
  }
  return null;
}

const BIRTHDAY_BACKDROP = {light: '#fff6ea', dark: '#241a2e'};

/** The user's join day. */
export const JOIN_DAY: Backdrop = {
  id: 'joinday',
  name: 'Join day',
  backdrop: BIRTHDAY_BACKDROP,
};

/** Danbooru's birthday. */
export const SITE_DAY: Backdrop = {
  id: 'siteday',
  name: "Danbooru's birthday",
  backdrop: BIRTHDAY_BACKDROP,
};

/**
 * When post #1 was uploaded (`/posts/1.json`, 2026-12-22). Danbooru puts a
 * party hat on that post on its day in the viewer's time zone
 * (`PostsHelper#is_danbirthday?`): 23 May in the Americas, 24 May east of
 * them.
 */
const FIRST_POST_AT = '2005-05-23T23:35:31-04:00';

/** Who stands beside the box on Danbooru's birthday. */
export type SiteDayGuest = 'woah' | 'cheer';

/** The year of the last birthday a dashboard was opened on. */
const GREETED_KEY = 'di.siteday.greeted';

/**
 * For a dashboard opening on Danbooru's birthday: the first of the day in
 * this browser, on either dashboard, meets a blob staring at the box; the
 * later ones a laughing one.
 */
export function greetSiteDay(now: number = Date.now()): SiteDayGuest {
  const year = zonedDateString(now)?.slice(0, 4) ?? '';
  try {
    if (localStorage.getItem(GREETED_KEY) === year) return 'cheer';
    localStorage.setItem(GREETED_KEY, year);
  } catch {
    // No storage: every open is a first one.
  }
  return 'woah';
}

/**
 * Whether `day` is an anniversary of `since` (both `YYYY-MM-DD`): the same
 * day of a later year, 29 February's on the 28th when a year has none. The
 * day itself is not one, which also leaves out a join date the page did
 * not give (it reads as today).
 */
export function isAnniversary(day: string, since: string): boolean {
  const year = Number(day.slice(0, 4));
  if (!(year > Number(since.slice(0, 4)))) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const md = since.slice(5, 10);
  return day.slice(5) === (md === '02-29' && !leap ? '02-28' : md);
}

/**
 * Today's backdrop in the viewer's account time zone, or null. A birthday
 * goes before a season, the user's before Danbooru's.
 *
 * @param joined The dashboard user's join date as the profile page writes
 *     it, `YYYY-MM-DD…`, already a day of the viewer's zone; none on a tag
 *     dashboard.
 */
export function currentSeason(
  now: number = Date.now(),
  joined?: string,
): Backdrop | null {
  const day = zonedDateString(now);
  if (day === null) return null;
  if (joined && isAnniversary(day, joined)) return JOIN_DAY;
  const site = zonedDateString(FIRST_POST_AT);
  if (site && isAnniversary(day, site)) return SITE_DAY;
  return seasonOn(day);
}
