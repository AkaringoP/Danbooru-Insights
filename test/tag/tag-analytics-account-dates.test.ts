// @vitest-environment jsdom
/**
 * Every date on the tag dashboard is a day of the viewer's Danbooru account
 * time zone, like its months and like Danbooru's own (T-305 follow-up).
 * The header and the status label used the browser's calendar; UTC days
 * came between.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Database} from '../../src/core/database';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';
import type {SettingsManager} from '../../src/core/settings';
import type {DanbooruPost, TagAnalyticsMeta} from '../../src/types';

vi.mock('d3', () => ({}));

import {TagAnalyticsApp} from '../../src/apps/tag-analytics-app';

const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  process.env.TZ = ORIGINAL_TZ;
  document.body.innerHTML = '';
  delete document.body.dataset.currentUserTimeZone;
});

/** Seoul, checking the switch took effect (else the test proves nothing). */
function inSeoul(): void {
  process.env.TZ = 'Asia/Seoul';
  expect(new Date('2026-11-13T20:00:00Z').getDate()).toBe(14);
}

type Internals = {
  buildDashboardHeader(meta: TagAnalyticsMeta, c: string, l: string): string;
  buildMainGrid(meta: TagAnalyticsMeta): string;
};

function makeApp() {
  const app = new TagAnalyticsApp(
    {} as unknown as Database,
    {} as unknown as SettingsManager,
    'touhou',
    {fetch: vi.fn()} as unknown as RateLimitedFetch,
  );
  return {app, internals: app as unknown as Internals};
}

// 20:00 UTC on Nov 13 is 05:00 on Nov 14 in Seoul.
const LATE_UTC = '2026-11-13T15:00:00-05:00';

describe('tag dashboard dates', () => {
  it("shows the created and updated dates as the account's days, not the browser's", () => {
    // The account is in US Eastern (no zone on the page), the browser in Seoul.
    inSeoul();
    const {internals} = makeApp();
    const html = internals.buildDashboardHeader(
      {
        name: 'touhou',
        created_at: LATE_UTC,
        updatedAt: Date.parse(LATE_UTC),
      } as TagAnalyticsMeta,
      '#000',
      'Copyright',
    );
    expect(html).toContain('Created: 2026-11-13');
    expect(html).toMatch(/Updated: 2026-11-13\b/);
  });

  it('shows the latest post date as its day in the account zone, not UTC', () => {
    const {internals} = makeApp();
    // 22:00 in New York is 03:00 the next day in UTC.
    const latestPost = {
      id: 1,
      created_at: '2026-11-13T22:00:00-05:00',
      rating: 'g',
    } as DanbooruPost;
    const html = internals.buildMainGrid({
      name: 'touhou',
      historyData: [],
      latestPost,
    } as unknown as TagAnalyticsMeta);
    expect(html).toContain('di-nsfw-monitor-sublabel">2026-11-13<');

    // The same post seen by an account in Seoul, where it is noon the 14th.
    document.body.dataset.currentUserTimeZone = 'Seoul';
    const seoul = internals.buildMainGrid({
      name: 'touhou',
      historyData: [],
      latestPost,
    } as unknown as TagAnalyticsMeta);
    expect(seoul).toContain('di-nsfw-monitor-sublabel">2026-11-14<');
  });

  it("shows the status label next to the button as the account's day", () => {
    inSeoul();
    document.body.innerHTML = '<span id="tag-analytics-status"></span>';
    const {app} = makeApp();
    app._showUpdatedStatus(Date.parse(LATE_UTC));
    expect(document.getElementById('tag-analytics-status')?.textContent).toBe(
      'Updated: 2026-11-13',
    );
  });
});
