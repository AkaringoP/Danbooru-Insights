/**
 * @vitest-environment jsdom
 */
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  availableUpdate,
  checkForUpdate,
  checkOnOpen,
  compareVersions,
  latestListed,
  newestVersion,
  onUpdateChecked,
  releaseNotesUrl,
  scheduleUpdateCheck,
  sectionOf,
  SCRIPT_INSTALL_URL,
  updateCheckDue,
  updateCheckFailed,
  updateCheckUrl,
  versionsNamed,
} from '../../src/core/update-check';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';
import {markUpdateOn, updateNoticeGroup} from '../../src/ui/update-notice';
import {APP_AUTHOR_ID, APP_FORUM_POST_ID, APP_VERSION} from '../../src/version';

const changelog = readFileSync('CHANGELOG.md', 'utf8').replace(/\r\n/g, '\n');
const KEY = 'di.update.check';
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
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
/** The author's post as Danbooru returns it (CRLF line ends). */
const post = (
  body: string,
  creator = APP_AUTHOR_ID,
  id = APP_FORUM_POST_ID,
) => ({id, creator_id: creator, body: body.replace(/\n/g, '\r\n')});
/** The post's shape: an introduction, the newest release, all of them. */
const intro = (latest: string, history = 'Version 1.0') =>
  [
    'A userscript. It needs Tampermonkey; tested as v10.0.0 and up.',
    '',
    'h4. Final',
    '',
    'Any feedback is appreciated.',
    '',
    'h4. Latest edits',
    '',
    '* (2026-12-25)',
    `** [b]Version ${latest}[/b] — What it brought.`,
    '',
    'h4. Versions ',
    '',
    '[expand]',
    `** [b]${history}[/b] — Initial release.`,
    '** [b]Version 98.0.0[/b] — An older one.',
    '[/expand]',
  ].join('\n');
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

  it('reads a release as the post writes it, not a bare number', () => {
    expect(
      versionsNamed('** [b]Version 10.0.0[/b] — A dashboard you arrange'),
    ).toEqual(['10.0.0']);
    expect(versionsNamed('fixed in v9.0.1 and V9.0.2.')).toEqual([
      '9.0.1',
      '9.0.2',
    ]);
    // The early releases had two parts.
    expect(versionsNamed('[b]Version 6.5[/b]')).toEqual(['6.5.0']);
    // A library's or a browser's version, an address, a longer number.
    expect(versionsNamed('needs Dexie 4.4.7 and Firefox 131.0.0')).toEqual([]);
    expect(versionsNamed('version 1.2.3.4 or v1.2.3456')).toEqual([]);
  });

  it('cuts a section out of the post by its heading', () => {
    const body = intro('10.2.0');
    expect(sectionOf(body, 'latest edits')).toContain('Version 10.2.0');
    expect(sectionOf(body, 'latest edits')).not.toContain('98.0.0');
    // The heading has a space after it on the site; the last section runs
    // to the end.
    expect(sectionOf(body, 'versions')).toContain('Version 98.0.0');
    expect(sectionOf(body, 'final')).toBe('\nAny feedback is appreciated.\n');
    expect(sectionOf(body, 'changes')).toBeNull();
  });

  it('takes the highest version under Latest edits', () => {
    expect(latestListed(post(intro('10.2.0')))).toBe('10.2.0');
    // Two rows there: the higher, whatever their order.
    const two = intro('10.2.0').replace(
      'h4. Versions',
      '** [b]Version 10.2.1[/b] — A fix.\n\nh4. Versions',
    );
    expect(latestListed(post(two))).toBe('10.2.1');
    // The introduction's own words and the older list are not read.
    expect(latestListed(post(intro('9.0.0')))).toBe('9.0.0');
  });

  it('falls back to the Versions list, and knows nothing without either', () => {
    const noLatest = intro('10.2.0').replace('h4. Latest edits', 'Lately');
    expect(latestListed(post(noLatest))).toBe('98.0.0');
    // A Latest edits section without a version gives way to the list too.
    const empty = intro('10.2.0').replace('[b]Version 10.2.0[/b]', 'soon');
    expect(latestListed(post(empty))).toBe('98.0.0');
    expect(latestListed(post('Version 99.0.0 with no heading'))).toBeNull();
  });

  it("reads only the author's own post", () => {
    const body = intro('99.0.0');
    expect(latestListed(post(body, 123))).toBeNull();
    expect(latestListed(post(body, APP_AUTHOR_ID, 5))).toBeNull();
    expect(latestListed({id: APP_FORUM_POST_ID})).toBeNull();
    expect(latestListed({})).toBeNull();
  });
});

describe('checkForUpdate', () => {
  it("asks for the author's post, once", async () => {
    const {limiter, fetch} = limiterOf(() => ok(post(intro(NEWER))));
    const heard = vi.fn();
    const off = onUpdateChecked(heard);
    expect(updateCheckDue(1000)).toBe(true);

    await checkForUpdate(limiter, 1000);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updateCheckUrl()).toBe(
      '/forum_posts/417969.json?only=id,creator_id,body',
    );
    expect(fetch).toHaveBeenCalledWith(updateCheckUrl());
    expect(stored()).toEqual({at: 1000, version: NEWER});
    expect(availableUpdate()).toEqual({version: NEWER});
    expect(heard).toHaveBeenCalledTimes(1);
    expect(updateCheckDue(1000 + 5 * MINUTE - 1)).toBe(false);
    expect(updateCheckDue(1000 + 5 * MINUTE)).toBe(true);
    off();
  });

  it('knows no update when the running version is the listed one', async () => {
    const {limiter} = limiterOf(() => ok(post(intro(APP_VERSION))));
    expect(newestVersion()).toBeNull();
    await checkForUpdate(limiter, 1000);
    expect(availableUpdate()).toBeNull();
    expect(newestVersion()).toBe(APP_VERSION);
    // A release the post does not name yet is newer than the list.
    localStorage.setItem(KEY, JSON.stringify({at: 1, version: '1.0.0'}));
    expect(newestVersion()).toBe(APP_VERSION);
  });

  it('knows nothing, not "up to date", when the post lists no release', async () => {
    localStorage.setItem(KEY, JSON.stringify({at: 0, version: NEWER}));
    const heard = vi.fn();
    const off = onUpdateChecked(heard);
    const {limiter} = limiterOf(() => ok(post('Rewritten, no headings.')));
    await checkForUpdate(limiter, 5 * DAY);
    expect(stored()).toEqual({at: 5 * DAY});
    expect(availableUpdate()).toBeNull();
    expect(newestVersion()).toBeNull();
    // The ⚙ on screen loses its dot, and the next ask waits as ever.
    expect(heard).toHaveBeenCalledTimes(1);
    expect(updateCheckDue(5 * DAY + 4 * MINUTE)).toBe(false);
    off();
  });

  it('forgets the notice once the listed version is installed', () => {
    localStorage.setItem(KEY, JSON.stringify({at: 1, version: APP_VERSION}));
    expect(availableUpdate()).toBeNull();
    // A check kept by a build that also stored a post id is still read.
    localStorage.setItem(
      KEY,
      JSON.stringify({at: 1, version: NEWER, postId: 7}),
    );
    expect(availableUpdate()).toEqual({version: NEWER});
    // Garbage in the store is no update either.
    localStorage.setItem(KEY, '{"at":1,"version":"<b>","postId":7}');
    expect(availableUpdate()).toBeNull();
    localStorage.setItem(KEY, 'not json');
    expect(availableUpdate()).toBeNull();
    expect(updateCheckDue(5)).toBe(true);
  });

  it('keeps what it knew when the check fails, and tries again in five minutes', async () => {
    localStorage.setItem(KEY, JSON.stringify({at: 0, version: NEWER}));
    const now = 10 * DAY;
    for (const answer of [
      () => ({ok: false, status: 429, json: async () => ({})}),
      () => ok([post(intro('99.9.9'))]),
      () => ok(null),
      () => {
        throw new TypeError('network');
      },
    ]) {
      const {limiter} = limiterOf(answer);
      await checkForUpdate(limiter, now);
      expect(availableUpdate()).toEqual({version: NEWER});
      expect(updateCheckFailed()).toBe(true);
      expect(updateCheckDue(now + 4 * MINUTE)).toBe(false);
      expect(updateCheckDue(now + 5 * MINUTE)).toBe(true);
    }
  });

  it('takes a newer version as listed at the address for trying it', () => {
    const {limiter, fetch} = limiterOf(() => null);
    window.location.hash = '#di_update_test';
    try {
      scheduleUpdateCheck(limiter);
    } finally {
      window.location.hash = '';
    }
    expect(availableUpdate()).toEqual({version: '99.1.0'});
    expect(updateCheckDue()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is scheduled a few seconds in, and only when five minutes have passed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(5 * DAY);
    const {limiter, fetch} = limiterOf(() => ok(post(intro(NEWER))));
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

describe('checkOnOpen', () => {
  it('asks when the last answer is five minutes old, not before', async () => {
    const {limiter, fetch} = limiterOf(() => ok(post(intro(NEWER))));
    await checkOnOpen(limiter, DAY);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(checkOnOpen(limiter, DAY + 5 * MINUTE - 1)).toBeNull();
    await checkOnOpen(limiter, DAY + 5 * MINUTE);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('asks at once after a check of this page failed', async () => {
    await checkForUpdate(limiterOf(() => null).limiter, DAY);
    const {limiter, fetch} = limiterOf(() => ok(post(intro(NEWER))));
    await checkOnOpen(limiter, DAY + 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(checkOnOpen(limiter, DAY + 2)).toBeNull();
  });

  it('joins the check under way', async () => {
    const {limiter, fetch} = limiterOf(() => ok(post(intro(NEWER))));
    const first = checkForUpdate(limiter, DAY);
    expect(checkOnOpen(limiter, DAY)).toBe(first);
    expect(checkForUpdate(limiter, DAY)).toBe(first);
    await first;
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('releaseNotesUrl', () => {
  it("finds this release's section in the CHANGELOG by its version", () => {
    const anchor = releaseNotesUrl(APP_VERSION).split('#')[1];
    // The newest section, its anchor right above its heading: a copy of the
    // script released before it links there.
    const first = /^<a id="([^"]+)"><\/a>\n\n## (\S+)/m.exec(changelog);
    expect(first?.[1]).toBe(anchor);
    expect(first?.[2]).toBe(anchor);
    expect(/^## (\S+)/m.exec(changelog)?.[1]).toBe(anchor);
  });
});

describe('the update notice', () => {
  const announce = (version: string, at: number) =>
    localStorage.setItem(KEY, JSON.stringify({at, version}));

  /** The group's words, one string a part. */
  const read = (group: HTMLElement) => ({
    mine: group.querySelector('.di-update-current')!.textContent,
    newest: group.querySelector('.di-update-newest')!.textContent,
    state: group.querySelector('.di-update-state')!.textContent,
    links: [...group.querySelectorAll('a[href]')].map(a => a.textContent),
    install: group.querySelector('.di-update-install')!.textContent,
    hint: !group.querySelector<HTMLElement>('.di-setting-hint')!.hidden,
  });
  const again = (group: HTMLElement) =>
    group.querySelector<HTMLButtonElement>('button.di-update-again')!;
  const settled = () => new Promise(resolve => setTimeout(resolve, 0));

  it('asks as it opens, and writes both versions when the answer comes', async () => {
    const {limiter, fetch} = limiterOf(() => ok(post(intro(APP_VERSION))));
    const group = updateNoticeGroup(limiter);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(read(group)).toEqual({
      mine: APP_VERSION,
      newest: '…',
      state: 'Checking…',
      links: [],
      install: 'Install',
      hint: false,
    });
    expect(again(group).getAttribute('aria-disabled')).toBe('true');
    // A press meanwhile asks nothing more.
    again(group).click();
    await settled();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(read(group)).toEqual({
      mine: APP_VERSION,
      newest: APP_VERSION,
      state: 'You have the newest version.',
      links: [],
      install: 'Up to date',
      hint: false,
    });
    expect(again(group).getAttribute('aria-disabled')).toBe('false');

    // Opened again within five minutes: the same words, no request.
    expect(read(updateNoticeGroup(limiter)).newest).toBe(APP_VERSION);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks again by its button, whose focus stays', async () => {
    announce(APP_VERSION, Date.now());
    const {limiter, fetch} = limiterOf(() => ok(post(intro(NEWER))));
    const group = updateNoticeGroup(limiter);
    document.body.append(group);
    expect(fetch).not.toHaveBeenCalled();
    const button = again(group);
    button.focus();
    button.click();
    expect(fetch).toHaveBeenCalledTimes(1);
    await settled();
    expect(read(group)).toEqual({
      mine: APP_VERSION,
      newest: NEWER,
      state: `Version ${NEWER} is available.`,
      links: ["What's new", `Install ${NEWER}`],
      install: `Install ${NEWER}`,
      hint: true,
    });
    expect(document.activeElement).toBe(button);
  });

  it('keeps Install, disabled, once there is nothing newer', async () => {
    announce(NEWER, Date.now());
    const {limiter} = limiterOf(() => ok(post(intro(APP_VERSION))));
    const group = updateNoticeGroup(limiter);
    const install = group.querySelector('.di-update-install')!;
    expect(install.hasAttribute('aria-disabled')).toBe(false);
    // The button names the version: the words are read out, not drawn.
    const state = group.querySelector('.di-update-state')!;
    expect(state.classList).toContain('di-update-state--read');

    again(group).click();
    await settled();
    expect(group.querySelector('.di-update-install')).toBe(install);
    expect(install.getAttribute('aria-disabled')).toBe('true');
    expect(install.getAttribute('role')).toBe('link');
    expect(read(group)).toEqual({
      mine: APP_VERSION,
      newest: APP_VERSION,
      state: 'You have the newest version.',
      links: [],
      install: 'Up to date',
      hint: false,
    });
    expect(state.classList).toContain('di-update-state--read');
  });

  it('says a check failed, and keeps the version it knew', async () => {
    const {limiter} = limiterOf(() => ({ok: false, status: 500}));
    const group = updateNoticeGroup(limiter);
    await settled();
    expect(read(group).newest).toBe('Unknown');
    expect(read(group).install).toBe('Install');
    expect(group.querySelector('.di-update-state--read')).toBeNull();
    expect(read(group).state).toBe(
      'Could not check just now. Try again later.',
    );
    announce(NEWER, 1);
    const known = updateNoticeGroup(limiter);
    await settled();
    expect(read(known).newest).toBe(NEWER);
    expect(read(known).links).toHaveLength(2);
    // Said, though a newer version is known.
    expect(read(known).state).toBe(
      'Could not check just now. Try again later.',
    );
    expect(known.querySelector('.di-update-state--read')).toBeNull();
  });

  it('offers the newer version: install and what is new, in new tabs', () => {
    announce(NEWER, Date.now());
    const group = updateNoticeGroup(limiterOf(() => null).limiter);
    const install = group.querySelector<HTMLAnchorElement>(
      'a.di-update-install',
    )!;
    expect(install.getAttribute('href')).toBe(SCRIPT_INSTALL_URL);
    expect(SCRIPT_INSTALL_URL).toMatch(/\/danbooruinsights\.user\.js$/);
    expect(install.target).toBe('_blank');
    const notes = group.querySelector<HTMLAnchorElement>('a.di-update-notes')!;
    expect(notes.getAttribute('href')).toBe(
      `https://github.com/AkaringoP/Danbooru-Insights/blob/main/CHANGELOG.md#v${NEWER}`,
    );
    expect(notes.rel).toBe('noopener');
  });

  it('dots the ⚙ while a newer version is listed, and when a check says so', async () => {
    const gear = document.createElement('span');
    gear.title = 'Settings';
    document.body.append(gear);
    markUpdateOn(gear);
    expect(gear.querySelector('.di-update-dot')).toBeNull();
    expect(gear.getAttribute('aria-label')).toBe('Settings');

    const {limiter} = limiterOf(() => ok(post(intro(NEWER))));
    await checkForUpdate(limiter, 1000);
    expect(gear.querySelectorAll('.di-update-dot')).toHaveLength(1);
    expect(gear.title).toBe(`Settings (version ${NEWER} is available)`);
    expect(gear.getAttribute('aria-label')).toBe(gear.title);

    // Installed since: the next check takes the dot away.
    const same = limiterOf(() => ok(post(intro(APP_VERSION))));
    await checkForUpdate(same.limiter, 2000);
    expect(gear.querySelector('.di-update-dot')).toBeNull();
    expect(gear.title).toBe('Settings');
  });
});
