/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  availableUpdate,
  checkForUpdate,
  compareVersions,
  latestAnnounced,
  onUpdateChecked,
  scheduleUpdateCheck,
  SCRIPT_INSTALL_URL,
  updateCheckDue,
  updateCheckKnown,
  updateCheckUrl,
  versionsNamed,
} from '../src/core/update-check';
import type {RateLimitedFetch} from '../src/core/rate-limiter';
import {markUpdateOn, updateNoticeGroup} from '../src/ui/update-notice';
import {APP_AUTHOR_ID, APP_VERSION} from '../src/version';

const KEY = 'di.update.check';
const DAY = 24 * 60 * 60 * 1000;
const NEWER = '99.1.0';

const limiterOf = (answer: () => unknown) => {
  const fetch = vi.fn(async () => answer());
  const limiter = {fetch} as unknown as RateLimitedFetch;
  (limiter as unknown as {group: unknown}).group = () => ({limiter});
  return {limiter, fetch};
};
const ok = (posts: unknown) => ({
  ok: true,
  status: 200,
  json: async () => posts,
});
const post = (id: number, body: string, creator = APP_AUTHOR_ID) => ({
  id,
  creator_id: creator,
  body,
});
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('versions', () => {
  it('compares by number, not by text', () => {
    expect(compareVersions('10.2.0', '9.13.4')).toBeGreaterThan(0);
    expect(compareVersions('10.2.0', '10.10.0')).toBeLessThan(0);
    expect(compareVersions('10.2.0', '10.2.0')).toBe(0);
    // Anything that is not a version decides nothing.
    expect(compareVersions('next', '10.2.0')).toBe(0);
  });

  it('reads a release as the announcements write it, not a bare number', () => {
    expect(
      versionsNamed('Pushed [b]Version 10.0.0[/b], a major update'),
    ).toEqual(['10.0.0']);
    expect(versionsNamed('fixed in v9.0.1 and V9.0.2.')).toEqual([
      '9.0.1',
      '9.0.2',
    ]);
    // A library's or a browser's version, an address, a longer number.
    expect(versionsNamed('needs Dexie 4.4.7 and Firefox 131.0.0')).toEqual([]);
    expect(versionsNamed('version 1.2.3.4 or v1.2.3456')).toEqual([]);
  });

  it("takes the highest version of the author's posts, and its newest post", () => {
    const posts = [
      post(50, 'Somebody else says Version 99.0.0 is out', 123),
      post(40, 'Pushed [b]Version 10.2.0[/b]'),
      post(30, 'Pushed [b]Version 10.0.0[/b]'),
      post(10, 'The first post, updated: Version 10.2.0'),
    ];
    expect(latestAnnounced(posts, APP_AUTHOR_ID)).toEqual({
      version: '10.2.0',
      postId: 40,
    });
    expect(latestAnnounced([post(1, 'hello')], APP_AUTHOR_ID)).toBeNull();
    expect(latestAnnounced([{id: 1}, {}], APP_AUTHOR_ID)).toBeNull();
  });
});

describe('checkForUpdate', () => {
  it("asks for the author's posts in the script's topic, once", async () => {
    const {limiter, fetch} = limiterOf(() =>
      ok([post(7, `Pushed [b]Version ${NEWER}[/b]`)]),
    );
    const heard = vi.fn();
    const off = onUpdateChecked(heard);
    expect(updateCheckDue(1000)).toBe(true);

    await checkForUpdate(limiter, 1000);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updateCheckUrl()).toBe(
      `/forum_posts.json?search[topic_id]=34968&search[creator_id]=${APP_AUTHOR_ID}&limit=20&only=id,creator_id,body`,
    );
    expect(fetch).toHaveBeenCalledWith(updateCheckUrl());
    expect(stored()).toEqual({at: 1000, version: NEWER, postId: 7});
    expect(availableUpdate()).toEqual({version: NEWER, postId: 7});
    expect(heard).toHaveBeenCalledTimes(1);
    expect(updateCheckDue(1000 + DAY - 1)).toBe(false);
    expect(updateCheckDue(1000 + DAY)).toBe(true);
    off();
  });

  it('knows no update when the running version is the announced one', async () => {
    const {limiter} = limiterOf(() =>
      ok([post(7, `Pushed Version ${APP_VERSION}`), post(6, 'Version 1.0.0')]),
    );
    expect(updateCheckKnown()).toBe(false);
    await checkForUpdate(limiter, 1000);
    expect(availableUpdate()).toBeNull();
    expect(updateCheckKnown()).toBe(true);
  });

  it('forgets the notice once the announced version is installed', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({at: 1, version: APP_VERSION, postId: 7}),
    );
    expect(availableUpdate()).toBeNull();
    // Garbage in the store is no update either.
    localStorage.setItem(KEY, '{"at":1,"version":"<b>","postId":7}');
    expect(availableUpdate()).toBeNull();
    localStorage.setItem(KEY, 'not json');
    expect(availableUpdate()).toBeNull();
    expect(updateCheckDue(5)).toBe(true);
  });

  it('keeps what it knew when the check fails, and tries again in an hour', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({at: 0, version: NEWER, postId: 7}),
    );
    const now = 10 * DAY;
    for (const answer of [
      () => ({ok: false, status: 429, json: async () => ({})}),
      () => ok({success: false}),
      () => {
        throw new TypeError('network');
      },
    ]) {
      const {limiter} = limiterOf(answer);
      await checkForUpdate(limiter, now);
      expect(availableUpdate()).toEqual({version: NEWER, postId: 7});
      expect(updateCheckDue(now + 59 * 60 * 1000)).toBe(false);
      expect(updateCheckDue(now + 60 * 60 * 1000)).toBe(true);
    }
  });

  it('is scheduled a few seconds in, and only when a day has passed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(5 * DAY);
    const {limiter, fetch} = limiterOf(() => ok([]));
    scheduleUpdateCheck(limiter);
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Checked just now: the next page asks nothing.
    scheduleUpdateCheck(limiter);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Another tab that claimed the check meanwhile is not asked over.
    vi.setSystemTime(7 * DAY);
    scheduleUpdateCheck(limiter);
    localStorage.setItem(KEY, JSON.stringify({at: Date.now()}));
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('the update notice', () => {
  const announce = (version: string, postId = 7) =>
    localStorage.setItem(KEY, JSON.stringify({at: 1, version, postId}));

  it('names the running version alone before any check', () => {
    const group = updateNoticeGroup();
    expect(group.textContent).toBe(`VersionDanbooru Insights ${APP_VERSION}`);
    expect(group.querySelector('a')).toBeNull();
  });

  it('says up to date once a check found nothing newer', () => {
    announce(APP_VERSION);
    const group = updateNoticeGroup();
    expect(group.textContent).toContain('Up to date');
    expect(group.querySelector('a')).toBeNull();
  });

  it('offers the newer version: install and what is new, in new tabs', () => {
    announce(NEWER, 491226);
    const group = updateNoticeGroup();
    expect(group.dataset.update).toBe(NEWER);
    expect(group.textContent).toContain(`Version ${NEWER} is available.`);
    const install = group.querySelector<HTMLAnchorElement>(
      'a.di-update-install',
    )!;
    expect(install.textContent).toBe(`Install ${NEWER}`);
    expect(install.getAttribute('href')).toBe(SCRIPT_INSTALL_URL);
    expect(SCRIPT_INSTALL_URL).toMatch(/\/danbooruinsights\.user\.js$/);
    expect(install.target).toBe('_blank');
    const notes = group.querySelector<HTMLAnchorElement>('a.di-update-notes')!;
    expect(notes.getAttribute('href')).toBe('/forum_posts/491226');
    expect(notes.rel).toBe('noopener');
  });

  it('dots the ⚙ while a newer version is announced, and when a check says so', async () => {
    const gear = document.createElement('span');
    gear.title = 'Settings';
    document.body.append(gear);
    markUpdateOn(gear);
    expect(gear.querySelector('.di-update-dot')).toBeNull();
    expect(gear.getAttribute('aria-label')).toBe('Settings');

    const {limiter} = limiterOf(() => ok([post(9, `Version ${NEWER}`)]));
    await checkForUpdate(limiter, 1000);
    expect(gear.querySelectorAll('.di-update-dot')).toHaveLength(1);
    expect(gear.title).toBe(`Settings (version ${NEWER} is available)`);
    expect(gear.getAttribute('aria-label')).toBe(gear.title);

    // Installed since: the next check takes the dot away.
    const same = limiterOf(() => ok([post(9, `Version ${APP_VERSION}`)]));
    await checkForUpdate(same.limiter, 2000);
    expect(gear.querySelector('.di-update-dot')).toBeNull();
    expect(gear.title).toBe('Settings');
  });
});
