// @vitest-environment jsdom

import {afterEach, describe, expect, it} from 'vitest';
import {
  SEASONS,
  currentSeason,
  isAnniversary,
  seasonOn,
} from '../../src/core/seasons';

describe('seasonOn', () => {
  it.each([
    ['2027-03-24', null],
    ['2027-03-25', 'sakura'],
    ['2027-04-07', 'sakura'],
    ['2027-04-08', null],
    ['2026-07-31', null],
    ['2026-08-01', 'fireworks'],
    ['2026-08-14', 'fireworks'],
    ['2026-10-17', null],
    ['2026-10-18', 'halloween'],
    ['2026-10-31', 'halloween'],
    ['2026-11-01', null],
    ['2026-12-11', null],
    ['2026-12-12', 'christmas'],
    ['2026-12-25', 'christmas'],
    ['2026-12-26', null],
    ['06-15', null],
  ])('%s → %s', (day, id) => {
    expect(seasonOn(day)?.id ?? null).toBe(id);
  });

  it('keeps the seasons apart, in calendar order', () => {
    for (let i = 1; i < SEASONS.length; i++) {
      expect(SEASONS[i].start > SEASONS[i - 1].end).toBe(true);
    }
    for (const s of SEASONS) expect(s.start <= s.end).toBe(true);
  });
});

describe('currentSeason', () => {
  afterEach(() => {
    delete document.body.dataset.currentUserTimeZone;
  });

  // 2026-12-26 03:00 UTC is still 25 December in New York.
  const lateChristmas = Date.parse('2026-12-26T03:00:00Z');

  it("reads the day in the account's time zone", () => {
    document.body.dataset.currentUserTimeZone = 'UTC';
    expect(currentSeason(lateChristmas)).toBeNull();
    document.body.dataset.currentUserTimeZone = 'Eastern Time (US & Canada)';
    expect(currentSeason(lateChristmas)?.id).toBe('christmas');
  });

  it("uses Danbooru's default zone for a logged-out viewer", () => {
    expect(currentSeason(lateChristmas)?.id).toBe('christmas');
  });
});

describe('isAnniversary', () => {
  it.each([
    ['2026-03-04', '2019-03-04', true],
    ['2026-03-05', '2019-03-04', false],
    // The day itself, and a join date the page did not give (today).
    ['2019-03-04', '2019-03-04', false],
    ['2026-02-28', '2020-02-29', true],
    ['2026-03-01', '2020-02-29', false],
    ['2028-02-28', '2020-02-29', false],
    ['2028-02-29', '2020-02-29', true],
    // An ISO time, as a <time> element writes it.
    ['2026-03-04', '2019-03-04T23:30:00.000-05:00', true],
    ['2026-03-04', 'unknown', false],
    ['2026-03-04', '', false],
  ])('%s of %s → %s', (day, since, expected) => {
    expect(isAnniversary(day, since)).toBe(expected);
  });
});

describe('birthdays', () => {
  afterEach(() => {
    delete document.body.dataset.currentUserTimeZone;
  });
  const inZone = (zone: string) => {
    document.body.dataset.currentUserTimeZone = zone;
  };
  const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);

  it("is Danbooru's birthday on post #1's day in the viewer's zone", () => {
    inZone('UTC');
    expect(currentSeason(noon('2027-05-23'))).toBeNull();
    expect(currentSeason(noon('2027-05-24'))?.id).toBe('siteday');
    expect(currentSeason(noon('2027-05-25'))).toBeNull();
    inZone('Eastern Time (US & Canada)');
    expect(currentSeason(noon('2027-05-23'))?.id).toBe('siteday');
    expect(currentSeason(noon('2027-05-24'))).toBeNull();
  });

  it("is the user's join day once a year, before a season and the site's", () => {
    inZone('UTC');
    expect(currentSeason(noon('2026-06-15'), '2022-06-15')?.id).toBe('joinday');
    expect(currentSeason(noon('2026-06-16'), '2022-06-15')).toBeNull();
    expect(currentSeason(noon('2026-12-20'), '2022-12-20')?.id).toBe('joinday');
    expect(currentSeason(noon('2026-12-21'), '2022-12-20')?.id).toBe(
      'christmas',
    );
    expect(currentSeason(noon('2027-05-24'), '2022-05-24')?.id).toBe('joinday');
  });

  it("takes the day from the viewer's zone", () => {
    // 2026-06-16 03:00 UTC is still 15 June in New York.
    const late = Date.parse('2026-06-16T03:00:00Z');
    inZone('Eastern Time (US & Canada)');
    expect(currentSeason(late, '2022-06-15')?.id).toBe('joinday');
    inZone('Seoul');
    expect(currentSeason(late, '2022-06-15')).toBeNull();
  });
});
