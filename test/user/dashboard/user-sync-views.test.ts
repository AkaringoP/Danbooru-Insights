/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

vi.mock('../../../src/ui/toast', () => ({showToast: vi.fn()}));

import {
  lastSyncDay,
  needsQuickSync,
  syncsBeforeOpening,
  needsResumeSync,
  performPartialSync,
  quickSyncOrSayWhy,
  renderResumeSyncView,
} from '../../../src/apps/user-sync-views';
import type {UserAnalyticsApp} from '../../../src/apps/user-analytics-app';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {showToast} from '../../../src/ui/toast';
import type {SyncOutcome, TargetUser} from '../../../src/types';
import {deferred} from '../../helpers/deferred';

type OnProgress = (current: number, total: number, msg?: string) => void;

const USER = {id: '42', name: 'some <user>'} as TargetUser;

function setUp({total = 5000} = {}) {
  /** What the running sync reports and how it ends. */
  const sync = {
    progress: (() => {}) as OnProgress,
    ...deferred<SyncOutcome>(),
  };
  const start = (_user: TargetUser, onProgress: OnProgress) => {
    sync.progress = onProgress;
    return sync.promise;
  };
  const app = {
    context: {targetUser: USER},
    rateLimiter: {backoffRemainingMs: vi.fn(() => 0)},
    dataManager: {
      getTotalPostCount: vi.fn(async () => total),
      getSyncStats: vi.fn(async () => ({count: total})),
      quickSyncAllPosts: vi.fn(start),
      syncAllPosts: vi.fn(start),
    },
    isFullySynced: false,
    syncJustRan: false,
    syncShort: null as 'failed' | 'elsewhere' | null,
    markSyncCompleted: vi.fn(),
    updateHeaderStatus: vi.fn(async () => {}),
    renderDashboard: vi.fn(async () => {}),
    toggleModal: vi.fn(),
  };
  const btn = document.createElement('button');
  btn.textContent = '📊';
  const settle = () => vi.advanceTimersByTimeAsync(0);
  /** What the status line was last told. */
  const status = () =>
    (app.updateHeaderStatus.mock.lastCall as unknown[])[0] as
      | {head: string; sub: string; color: string}
      | undefined;
  return {
    app,
    typed: app as unknown as UserAnalyticsApp,
    sync,
    btn,
    settle,
    status,
  };
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  AnalyticsDataManager.isGlobalSyncing = false;
  AnalyticsDataManager.onProgressCallback = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('whether a sync is needed', () => {
  it('a small account that is not whole is fetched in one go', () => {
    expect(needsQuickSync(49, 50)).toBe(true);
    expect(needsQuickSync(1199, 1200)).toBe(true);
    expect(needsQuickSync(50, 50)).toBe(false);
    expect(needsQuickSync(0, 1201)).toBe(false);
    expect(needsQuickSync(0, 0)).toBe(false);
  });

  it('a large one waits for a sync past the slack or the setting', () => {
    expect(needsResumeSync(4990, 5000, 5)).toBe(false);
    expect(needsResumeSync(4989, 5000, 5)).toBe(true);
    expect(needsResumeSync(4950, 5000, 50)).toBe(false);
    expect(needsResumeSync(0, 5, 50)).toBe(true);
    expect(needsResumeSync(0, 0, 50)).toBe(true);
    // The total could not be had: what is stored is shown.
    expect(needsResumeSync(10, 0, 5)).toBe(false);
  });

  it('gives the day of the last sync, or never', () => {
    expect(lastSyncDay('42')).toBe('never');
    localStorage.setItem(
      'danbooru_grass_last_sync_42',
      new Date(2026, 4, 6, 12).toISOString(),
    );
    expect(lastSyncDay('42')).toBe('2026-05-06');
  });
});

describe('whether the dashboard syncs before it opens', () => {
  it('for any missing upload of a small account', () => {
    expect(syncsBeforeOpening(735, 852, 5)).toBe(true);
    expect(syncsBeforeOpening(851, 852, 5)).toBe(true);
    expect(syncsBeforeOpening(852, 852, 5)).toBe(false);
  });

  it('for more than the slack of a large one', () => {
    expect(syncsBeforeOpening(4990, 5000, 5)).toBe(false);
    expect(syncsBeforeOpening(4989, 5000, 5)).toBe(true);
    expect(syncsBeforeOpening(4989, 5000, 20)).toBe(false);
  });
});

describe('the sync a 📊 click starts', () => {
  it('writes each of its stages on the status line', async () => {
    const {app, typed, sync, btn, settle, status} = setUp();
    const done = performPartialSync(typed, btn, true);
    expect(status()).toEqual({
      head: 'Syncing uploads',
      sub: 'Counting uploads…',
      color: expect.stringContaining('--di-status-busy'),
      running: true,
    });
    await settle();
    expect(btn.disabled).toBe(true);
    sync.progress(1000, 5000, 'Fetching posts');
    vi.advanceTimersByTime(500);
    expect(status()).toMatchObject({
      head: 'Syncing uploads · 1,000 / 5,000 (20%)',
      sub: 'Fetching posts…',
    });
    sync.progress(1200, 5000, 'A page did not come, trying again (2 of 5)');
    vi.advanceTimersByTime(500);
    expect(status()!.sub).toBe('A page did not come, trying again (2 of 5)…');
    // A pause for a 429 reports nothing: the timer writes it.
    app.rateLimiter.backoffRemainingMs.mockReturnValue(3000);
    vi.advanceTimersByTime(500);
    expect(status()).toMatchObject({
      head: 'Syncing uploads · 1,200 / 5,000 (24%)',
      sub: "Waiting for Danbooru's rate limit…",
      color: expect.stringContaining('--di-status-due'),
    });
    app.rateLimiter.backoffRemainingMs.mockReturnValue(0);
    sync.progress(5000, 5000, 'PREPARING');
    vi.advanceTimersByTime(500);
    expect(status()).toEqual({
      head: 'Preparing the dashboard',
      sub: 'Counting statuses and ratings…',
      color: expect.stringContaining('--di-status-busy'),
      running: true,
    });
    sync.progress(4000, 5000, 'PREPARING');
    vi.advanceTimersByTime(500);
    // Stopped short: no whole count over a part of the posts.
    expect(status()).toMatchObject({
      head: 'Sync stopped at 4,000 / 5,000',
      color: expect.stringContaining('--di-status-error'),
    });
    sync.resolve({complete: true, started: true});
    await done;
  });

  it('ends with the count, the button back and the report open', async () => {
    const {app, typed, sync, btn, settle, status} = setUp();
    const done = performPartialSync(typed, btn, true);
    await settle();
    sync.resolve({complete: true, started: true});
    await done;
    expect(status()).toEqual({
      head: 'Synced: 5,000 / 5,000',
      sub: '',
      color: expect.stringContaining('--di-status-ok'),
    });
    expect([btn.textContent, btn.disabled]).toEqual(['📊', false]);
    expect(app.toggleModal).toHaveBeenCalledWith(true);
    expect(app.syncJustRan).toBe(true);
    const calls = app.updateHeaderStatus.mock.calls.length;
    vi.advanceTimersByTime(2000);
    expect(app.updateHeaderStatus).toHaveBeenCalledTimes(calls);
  });

  it('one cut short is kept, the line counted again and no toast', async () => {
    const {app, typed, sync, settle} = setUp();
    const done = performPartialSync(typed, null, false);
    await settle();
    sync.resolve({complete: false, started: true});
    await done;
    expect(app.syncShort).toBe('failed');
    expect(app.updateHeaderStatus).toHaveBeenLastCalledWith();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('one refused because another tab runs it is kept as that', async () => {
    const {app, typed, sync, settle} = setUp();
    const done = performPartialSync(typed, null, false);
    await settle();
    sync.resolve({complete: false, started: false, elsewhere: true});
    await done;
    expect(app.syncShort).toBe('elsewhere');
    expect(app.syncJustRan).toBe(false);
    expect(app.toggleModal).not.toHaveBeenCalled();
  });

  it('a whole one forgets the one that stopped short', async () => {
    const {app, typed, sync, settle} = setUp();
    app.syncShort = 'failed';
    const done = performPartialSync(typed, null, false);
    await settle();
    sync.resolve({complete: true, started: true});
    await done;
    expect(app.syncShort).toBeNull();
  });

  it('takes the quick way for a small account', async () => {
    const {app, typed, sync, settle} = setUp({total: 1200});
    const done = performPartialSync(typed, null, false);
    await settle();
    expect(app.dataManager.quickSyncAllPosts).toHaveBeenCalledTimes(1);
    expect(app.dataManager.syncAllPosts).not.toHaveBeenCalled();
    sync.resolve({complete: true, started: true});
    await done;
  });

  it('fetches nothing for an account without uploads', async () => {
    const {app, typed, btn} = setUp({total: 0});
    await performPartialSync(typed, btn, true);
    expect(app.dataManager.syncAllPosts).not.toHaveBeenCalled();
    expect(app.isFullySynced).toBe(true);
    expect([btn.textContent, btn.disabled]).toEqual(['📊', false]);
    expect(app.toggleModal).toHaveBeenCalledWith(true);
  });

  it('starts none beside one that runs', async () => {
    const {app, typed} = setUp();
    AnalyticsDataManager.isGlobalSyncing = true;
    await performPartialSync(typed, null, true);
    expect(app.dataManager.getTotalPostCount).not.toHaveBeenCalled();
  });

  describe('that failed', () => {
    it('says so, the button showing it for two seconds', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const {app, typed, sync, btn, settle, status} = setUp();
      const done = performPartialSync(typed, btn, true);
      await settle();
      sync.reject(new Error('HTTP 500'));
      await done;
      expect(app.syncShort).toBe('failed');
      expect(status()).toEqual({
        head: 'Sync failed',
        sub: 'Click 📊 to try again',
        color: expect.stringContaining('--di-status-error'),
      });
      expect([btn.textContent, btn.disabled]).toEqual(['ERR', false]);
      vi.advanceTimersByTime(2000);
      expect(btn.textContent).toBe('📊');
    });

    it('leaves a button a new run has labelled alone', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const {typed, sync, btn, settle} = setUp();
      const done = performPartialSync(typed, btn, true);
      await settle();
      sync.reject(new Error('HTTP 500'));
      await done;
      btn.textContent = 'Fetching…';
      vi.advanceTimersByTime(2000);
      expect(btn.textContent).toBe('Fetching…');
    });
  });
});

describe('the view that asks for a sync', () => {
  const view = (count: number, total: number, app: UserAnalyticsApp) => {
    const content = document.createElement('div');
    document.body.replaceChildren(content);
    renderResumeSyncView(content, {count}, total, app);
    const $ = (id: string) => content.querySelector<HTMLElement>(id)!;
    return {
      content,
      title: () => $('.di-dash-view-title').textContent,
      words: () => $('.di-dash-resume-msg'),
      start: $('#analytics-start-sync') as HTMLButtonElement,
      progress: () => ({
        shown: !$('#analytics-main-progress').hidden,
        stage: $('#analytics-main-stage').textContent,
        percent: $('#analytics-main-percent').textContent,
        count: $('#analytics-main-count').textContent,
        width: $('#analytics-main-bar').style.width,
      }),
    };
  };

  it('says how far the stored posts reach', () => {
    const {typed} = setUp();
    const some = view(3000, 5000, typed);
    expect(some.content.textContent).toContain(
      'We have 3,000 uploads synced, but the user has 5,000.',
    );
    expect(some.start.textContent).toBe('Resume Sync');
    // Not the first time: nothing about a one-time process.
    expect(some.content.textContent).not.toContain('one-time');
    const none = view(0, 5000, typed);
    expect(none.content.textContent).toContain(
      'we need to fetch all post metadata for some <user>.',
    );
    expect(none.content.textContent).toContain('one-time');
    expect(none.start.textContent).toBe('Start Data Fetch');
    expect(view(7, 0, typed).content.textContent).toContain(
      'The total could not be loaded.',
    );
  });

  it('says that the last sync stopped short, and where', () => {
    const {app, typed} = setUp();
    app.syncShort = 'failed';
    const some = view(3000, 5000, typed);
    expect(some.title()).toBe('Sync stopped at 3,000 / 5,000');
    expect(some.words().textContent).toBe(
      'Some posts could not be fetched. What was fetched is kept.',
    );
    expect(some.start.textContent).toBe('Resume Sync');
    const none = view(0, 5000, typed);
    expect(none.title()).toBe('Sync failed');
    expect(none.start.textContent).toBe('Try again');
  });

  it('says that another tab is syncing, with a way to look again', () => {
    const {app, typed} = setUp();
    app.syncShort = 'elsewhere';
    const {title, words, start} = view(3000, 5000, typed);
    expect(title()).toBe('Another tab is syncing this user');
    expect(words().textContent).toBe(
      'The report opens here once that sync is done.',
    );
    expect(start.textContent).toBe('Check again');
  });

  it('becomes the progress of the sync a click starts, then opens the report', async () => {
    const {app, typed, sync, settle} = setUp();
    const {title, words, start, progress} = view(0, 5000, typed);
    expect(progress().shown).toBe(false);
    start.click();
    expect([start.hidden, words().hidden]).toEqual([true, true]);
    expect(title()).toBe('Syncing uploads');
    expect(progress()).toMatchObject({
      shown: true,
      stage: 'Counting uploads…',
      percent: '',
      count: '',
    });
    sync.progress(1234, 5000, 'Fetching posts');
    expect(progress()).toEqual({
      shown: true,
      stage: 'Fetching posts…',
      percent: '25%',
      count: '1,234 / 5,000',
      width: '25%',
    });
    expect(title()).toBe('Syncing uploads');
    sync.progress(5000, 5000, 'PREPARING');
    expect(title()).toBe('Preparing the dashboard');
    expect(progress().stage).toBe('Counting statuses and ratings…');
    sync.progress(4000, 5000, 'PREPARING');
    expect(title()).toBe('Sync stopped at 4,000 / 5,000');
    expect(app.renderDashboard).not.toHaveBeenCalled();
    sync.resolve({complete: false, started: true});
    await settle();
    expect(app.syncShort).toBe('failed');
    expect(app.markSyncCompleted).toHaveBeenCalledTimes(1);
    expect(app.renderDashboard).toHaveBeenCalledTimes(1);
  });

  it('hands the focus of its button to the window when it hides it', () => {
    const {typed} = setUp();
    const {start, content} = view(0, 5000, typed);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.tabIndex = -1;
    document.body.replaceChildren(dialog);
    dialog.appendChild(content);
    start.focus();
    start.click();
    expect(document.activeElement).toBe(dialog);
  });

  it('takes up a sync that already runs, with its numbers alone', () => {
    const {app, typed} = setUp();
    AnalyticsDataManager.isGlobalSyncing = true;
    AnalyticsDataManager.syncProgress = {
      current: 2500,
      total: 5000,
      message: 'Fetching posts',
    };
    const {title, words, start, progress} = view(2000, 5000, typed);
    // The stored count of before would disagree with the bar.
    expect([start.hidden, words().hidden]).toEqual([true, true]);
    expect(title()).toBe('Syncing uploads');
    expect(progress()).toMatchObject({
      shown: true,
      stage: 'Fetching posts…',
      percent: '50%',
      count: '2,500 / 5,000',
    });
    AnalyticsDataManager.onProgressCallback!(4000, 5000);
    expect(progress()).toMatchObject({percent: '80%', count: '4,000 / 5,000'});
    expect(app.dataManager.syncAllPosts).not.toHaveBeenCalled();
  });
});

describe('the quick sync in the window', () => {
  it('shows its stages and is true at the end', async () => {
    const {typed, sync} = setUp();
    const content = document.createElement('div');
    const done = quickSyncOrSayWhy(typed, content, vi.fn());
    const shown = () => [
      content.querySelector('#analytics-quick-sync-label')!.textContent,
      content.querySelector('#analytics-quick-sync-msg')!.textContent,
      content.querySelector<HTMLElement>('#analytics-quick-sync-bar')!.style
        .width,
    ];
    expect(shown()).toEqual(['Syncing uploads', 'Counting uploads…', '0%']);
    sync.progress(100, 400, 'Fetching posts');
    expect(shown()).toEqual([
      'Syncing uploads · 100 / 400 (25%)',
      'Fetching posts…',
      '25%',
    ]);
    sync.progress(400, 400, 'PREPARING');
    expect(shown()).toEqual([
      'Preparing the dashboard',
      'Counting statuses and ratings…',
      '100%',
    ]);
    sync.resolve({complete: true, started: true});
    expect(await done).toBe(true);
  });

  it('says it failed, with a retry, and is false', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const {typed, sync} = setUp();
    const content = document.createElement('div');
    const retry = vi.fn();
    const done = quickSyncOrSayWhy(typed, content, retry);
    sync.reject(new Error('HTTP 500'));
    expect(await done).toBe(false);
    expect(content.textContent).toContain("Could not fetch this user's posts");
    content.querySelector('button')!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
