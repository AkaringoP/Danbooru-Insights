/**
 * The dashboards' seasons (v10): two weeks of the year each, the window
 * behind the widgets takes a season's drawings and, on the user dashboard,
 * its colour (`ui/seasonal-backdrop.ts`). The widgets keep the dashboard's
 * light or dark theme; only the backdrop changes. The days are the
 * viewer's account time zone's, as every date the dashboards show. Adding
 * a season is one entry here and its drawing.
 */
import {zonedDateString} from './account-time-zone';

export type SeasonId = 'sakura' | 'fireworks' | 'halloween' | 'christmas';

export interface Season {
  id: SeasonId;
  name: string;
  /** First day, `MM-DD`, inclusive. */
  start: string;
  /** Last day, `MM-DD`, inclusive. Before `start` for a season that
   * runs over the new year. */
  end: string;
  /**
   * The user dashboard window's colour behind the widgets. Every text
   * colour of the dashboard's theme that can sit on it reaches 4.5:1 there
   * (the light theme's muted grey with the darker grey the backdrop CSS
   * sets).
   */
  backdrop: {light: string; dark: string};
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

/** Today's season in the viewer's account time zone, or null. */
export function currentSeason(now: number = Date.now()): Season | null {
  const day = zonedDateString(now);
  return day === null ? null : seasonOn(day);
}
