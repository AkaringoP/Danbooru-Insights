// @vitest-environment jsdom

import {afterEach, describe, expect, it} from 'vitest';
import {SEASONS, currentSeason, seasonOn} from '../src/core/seasons';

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
