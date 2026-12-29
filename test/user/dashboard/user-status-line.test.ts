/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

vi.mock('../../../src/ui/toast', () => ({showToast: vi.fn()}));
vi.mock('../../../src/ui/dashboard-preview-popover', async importOriginal => ({
  ...(await importOriginal<object>()),
  createDashboardPreviewPopover: vi.fn(() => popover),
}));

import {UserAnalyticsApp} from '../../../src/apps/user-analytics-app';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {RateLimitedFetch} from '../../../src/core/rate-limiter';
import {SettingsManager, getCountCacheTtlMin} from '../../../src/core/settings';
import {createDashboardPreviewPopover} from '../../../src/ui/dashboard-preview-popover';
import type {Database} from '../../../src/core/database';
import type {ProfileContext} from '../../../src/core/profile-context';
import type {ActivityDistribution, TargetUser} from '../../../src/types';

const popover = {
  show: vi.fn(),
  hide: vi.fn(),
  keepOpen: vi.fn(),
  scheduleHide: vi.fn(),
};
type PopoverOptions = Parameters<typeof createDashboardPreviewPopover>[0];

const USER = {
  id: '42',
  name: 'some user',
  normalizedName: 'some_user',
  created_at: '2020-01-01',
  level_string: 'Member',
} as TargetUser;

async function setUp({
  page = '<h1>Danbooru</h1><h1>some user</h1>',
  count = 100,
  total = 100,
  repair = false,
} = {}) {
  document.body.innerHTML = page;
  const app = new UserAnalyticsApp(
    {} as Database,
    new SettingsManager(),
    {targetUser: USER} as unknown as ProfileContext,
    new RateLimitedFetch(1, [0, 0], 1),
  );
  const dm = app.dataManager;
  const stats = {count, lastSync: '2026-05-06'};
  vi.spyOn(dm, 'getSyncStats').mockImplementation(async () => stats as never);
  vi.spyOn(dm, 'getTotalPostCount').mockImplementation(async () => total);
  vi.spyOn(dm, 'needsRepairSync').mockImplementation(async () => repair);
  app.toggleModal = vi.fn();
  const sync = vi.spyOn(app, 'performPartialSync').mockResolvedValue();
  app.injectButton();
  await app.initialStatusCheck;
  const line = document.querySelector<HTMLElement>('.di-profile-status')!;
  const button = (name: string) =>
    [...(line?.querySelectorAll<HTMLElement>('[role="button"]') ?? [])].find(
      b => b.textContent!.includes(name),
    )!;
  const options = vi.mocked(createDashboardPreviewPopover).mock
    .lastCall?.[0] as PopoverOptions;
  const status = () =>
    document.getElementById('danbooru-grass-modal-header-status')!;
  return {app, sync, line, button, options, status};
}

const settle = () => new Promise(resolve => setTimeout(resolve));

describe("the profile's status line", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("goes in the heading with the user's name, else in the first", async () => {
    const {line} = await setUp();
    expect(line.parentElement!.firstChild!.textContent).toBe('some user');
    const other = await setUp({page: '<h1>One</h1><h1>Two</h1>'});
    expect(other.line.parentElement!.firstChild!.textContent).toBe('One');
  });

  it('is left out of a page without a heading', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const {app} = await setUp({page: '<p></p>'});
    expect(document.querySelector('.di-profile-status')).toBeNull();
    expect(app.initialStatusCheck).toBeNull();
    expect(warn).toHaveBeenCalled();
    await expect(app.updateHeaderStatus()).resolves.toBeUndefined();
  });

  describe('says how the stored posts stand', () => {
    it.each([
      {
        name: 'all there',
        given: {},
        text: 'Synced: 100 / 100',
        note: 'Last sync: never',
        synced: true,
      },
      {
        name: 'some missing',
        given: {count: 1200, total: 1500},
        text: 'Synced: 1,200 / 1,500',
        note: 'Not fully synced · click 📊',
        synced: false,
      },
      {
        name: 'none stored',
        given: {count: 0, total: 1500},
        text: 'Synced: 0 / 1,500',
        note: 'Not synced yet · click 📊',
        synced: false,
      },
      {
        name: 'all there, no finished sync behind them',
        given: {repair: true},
        text: 'Synced: 100 / 100',
        note: 'Not fully synced · click 📊',
        synced: false,
      },
      {
        name: 'nothing uploaded',
        given: {count: 0, total: 0},
        text: 'No uploads',
        note: 'Last sync: never',
        synced: true,
      },
    ])('$name', async ({given, text, note, synced}) => {
      const {app, status} = await setUp(given);
      expect(status().textContent).toContain(text);
      expect(status().lastElementChild!.textContent).toBe(note);
      expect(status().style.color).toContain(
        synced ? '--di-status-ok' : '--di-status-due',
      );
      expect(app.isFullySynced).toBe(synced);
    });
  });

  describe('after a sync of this page that ended short', () => {
    it('says where it stopped, until the posts are whole', async () => {
      const {app, status} = await setUp({count: 1200, total: 1500});
      app.syncShort = 'failed';
      await app.updateHeaderStatus();
      expect(status().textContent).toContain('Sync stopped at 1,200 / 1,500');
      expect(status().lastElementChild!.textContent).toBe('Click 📊 to resume');
      expect(status().style.color).toContain('--di-status-error');
      const whole = await setUp();
      whole.app.syncShort = 'failed';
      await whole.app.updateHeaderStatus();
      expect(whole.status().textContent).toContain('Synced: 100 / 100');
    });

    it('says it failed when nothing is stored', async () => {
      const {app, status} = await setUp({count: 0, total: 1500});
      app.syncShort = 'failed';
      await app.updateHeaderStatus();
      expect(status().textContent).toContain('Sync failed');
      expect(status().lastElementChild!.textContent).toBe(
        'Click 📊 to try again',
      );
    });
  });

  describe('while a sync writes on it', () => {
    const progress = {
      head: 'Syncing uploads · 50 / 100 (50%)',
      sub: 'Fetching posts…',
      color: 'var(--di-status-busy, #005ac3)',
      running: true,
    };

    it('is the progress alone, its buttons back at the end', async () => {
      const {app, status} = await setUp();
      const running = () => status().classList.contains('di-status-running');
      expect(running()).toBe(false);
      await app.updateHeaderStatus(progress);
      expect(running()).toBe(true);
      expect(status().textContent).toContain(progress.head);
      expect(status().lastElementChild!.textContent).toBe(progress.sub);
      expect(status().style.color).toContain('--di-status-busy');
      expect(status().title).toBe('The sync stops if this page is closed.');
      await app.updateHeaderStatus({...progress, running: false});
      expect(running()).toBe(false);
      expect(status().title).toBe('');
      await app.updateHeaderStatus(progress);
      await app.updateHeaderStatus();
      expect(running()).toBe(false);
    });

    it('keeps the height of its second row when that is empty', async () => {
      const {app, status} = await setUp();
      await app.updateHeaderStatus({...progress, sub: ''});
      expect(status().lastElementChild!.textContent).toBe('\u00a0');
    });

    it('takes the line back from a note that held it', async () => {
      const {app, button, status} = await setUp();
      status().replaceChildren('Loading preview');
      await app.updateHeaderStatus(progress);
      expect(status().textContent).toContain(progress.head);
      expect(button('⚙')).toBeDefined();
    });
  });

  it('keeps the focus on a button when it is written again', async () => {
    const {app, button} = await setUp();
    const gear = button('⚙');
    gear.focus();
    await app.updateHeaderStatus();
    expect(gear.isConnected).toBe(false);
    expect(document.activeElement).toBe(button('⚙'));
  });

  describe('a press on 📊', () => {
    it('of an account of few uploads opens the preview, pinned', async () => {
      const {app, button, sync} = await setUp({count: 0, total: 3});
      button('📊').click();
      await settle();
      expect(popover.show).toHaveBeenCalledWith({pinned: true});
      expect(app.toggleModal).not.toHaveBeenCalled();
      expect(sync).not.toHaveBeenCalled();
    });

    it('opens the report, after a sync when posts are missing', async () => {
      const whole = await setUp();
      whole.button('📊').click();
      await settle();
      expect(whole.sync).not.toHaveBeenCalled();
      expect(whole.app.toggleModal).toHaveBeenCalledWith(true);
      const short = await setUp({count: 1200, total: 1500});
      short.button('📊').click();
      await settle();
      expect(short.sync).toHaveBeenCalledTimes(1);
      expect(short.app.toggleModal).toHaveBeenCalledWith(true);
      expect(popover.hide).toHaveBeenLastCalledWith({keepEntry: true});
    });

    it('opens the report even when the sync before it failed', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const {app, button, sync} = await setUp({count: 1200, total: 1500});
      sync.mockRejectedValue(new Error('HTTP 500'));
      button('📊').click();
      await settle();
      expect(app.toggleModal).toHaveBeenCalledWith(true);
    });
  });

  it('⚙ opens the settings and closes them again', async () => {
    const {button} = await setUp();
    const open = () => document.getElementById('danbooru-grass-sync-settings');
    button('⚙').click();
    expect(open()).not.toBeNull();
    button('⚙').click();
    expect(open()).toBeNull();
  });

  it('🧩 opens the layout editor, its red dot gone for good', async () => {
    localStorage.setItem(
      'di.dashboard.layout',
      JSON.stringify({v: 1, order: ['pie'], hidden: [], seen: ['pie']}),
    );
    const {app, button, status} = await setUp();
    const dot = () => status().querySelector('.di-status-layout-dot');
    expect(dot()).not.toBeNull();
    button('🧩').click();
    expect(document.getElementById('di-layout-editor')).not.toBeNull();
    expect(dot()).toBeNull();
    await app.updateHeaderStatus();
    expect(dot()).toBeNull();
    expect(document.getElementById('di-layout-editor')).toBeNull();
  });

  describe('what the preview popover is given', () => {
    it('its loading written on the line, then the line as it was', async () => {
      const {options, status} = await setUp();
      const before = status().textContent;
      options.onLoading!({done: 1, total: 4, waiting: 'the profile card'});
      expect(status().textContent).toContain('Loading preview · 1 / 4');
      expect(status().textContent).toContain('Waiting for the profile card…');
      options.onLoading!({done: 4, total: 4, waiting: null} as never);
      expect(status().textContent).not.toContain('Waiting');
      options.onLoading!(null);
      expect(status().textContent).toBe(before);
    });

    it("the page's facts for the card's head", async () => {
      const {app, options} = await setUp({total: 1234});
      expect(options.profileCard!.header()).toMatchObject({
        name: 'some user',
        searchName: 'some_user',
        total: 1234,
        nextMilestone: app.dataManager.getNextMilestone(1234, 'auto'),
      });
      app.totalPostCount = null;
      expect(options.profileCard!.header().nextMilestone).toBeNull();
    });

    it('its sections, each asked of the manager', async () => {
      const {options} = await setUp({total: 1234});
      const P = AnalyticsDataManager.prototype;
      const card = vi
        .spyOn(P, 'getProfileCard')
        .mockResolvedValue(null as never);
      const posts = vi
        .spyOn(P, 'getRecentPostsPreview')
        .mockResolvedValue([] as never);
      const activity = vi
        .spyOn(P, 'getActivityDistribution')
        .mockResolvedValue({} as never);
      const abandoned = vi
        .spyOn(P, 'getAbandonedPostIds')
        .mockResolvedValue(new Set() as never);
      const rank = vi.spyOn(P, 'getTagRankCard').mockResolvedValue({} as never);
      await options.profileCard!.load();
      expect(card).toHaveBeenCalledWith(USER, 1234, expect.any(Function));
      // The card counts new uploads in when a click on 📊 would sync.
      const syncsFirst = card.mock.lastCall![2]!;
      expect(syncsFirst(1200, 1234)).toBe(true);
      expect(syncsFirst(1230, 1234)).toBe(false);
      await options.fetchPosts();
      expect(posts.mock.lastCall![0]).toBe(USER);
      await options.fetchActivity!();
      expect(activity.mock.lastCall![0]).toBe(USER);
      await options.fetchAbandoned!([1, 2]);
      expect(abandoned).toHaveBeenCalledWith([1, 2]);
      await options.loadTagRank!('touhou');
      expect(rank).toHaveBeenCalledWith('some user', 'touhou');
    });

    it("a number that changes with the user's rows", async () => {
      const {app, options} = await setUp();
      const before = options.rowsVersion!();
      expect(options.rowsVersion!()).toBe(before);
      app.dataManager.forgetLocalRows(parseInt(USER.id!));
      expect(options.rowsVersion!()).not.toBe(before);
    });

    it('links to the exact posts and rows of its activity', async () => {
      const {options} = await setUp();
      const activity = (ids: number[]) =>
        ({
          suspiciousPostIds: ids,
          oldestAnchorByType: {upload: 77},
        }) as unknown as ActivityDistribution;
      const href = (
        ...args: Parameters<NonNullable<typeof options.activityHref>>
      ) => options.activityHref!(...args) ?? '';
      expect(
        decodeURIComponent(href('suspicious', activity([5, 6]))),
      ).toContain('id:5,6');
      expect(decodeURIComponent(href('suspicious', activity([])))).toContain(
        'status:deleted',
      );
      expect(href('upload', activity([]))).toMatch(/#post_77$/);
    });
  });
});

describe("the ⚙ popover's numbers", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  async function open() {
    const {app, button} = await setUp();
    button('⚙').click();
    const $ = <T extends HTMLElement>(selector: string) =>
      document.querySelector<T>(`#danbooru-grass-sync-settings ${selector}`)!;
    const type = (id: string, value: string) => {
      $<HTMLInputElement>(id).value = value;
      $(id).dispatchEvent(new Event('input'));
    };
    return {
      app,
      button,
      type,
      save: $<HTMLButtonElement>('#popover-save-btn'),
      cancel: $('#popover-cancel-btn'),
    };
  }
  const isOpen = () =>
    !!document.getElementById('danbooru-grass-sync-settings');

  it('are saved, and the status counted by the new slack', async () => {
    const {app, type, save} = await open();
    const update = vi.spyOn(app, 'updateHeaderStatus').mockResolvedValue();
    expect(save.disabled).toBe(true);
    type('#sync-thresh-input', '25');
    type('#count-ttl-input', '30');
    expect(save.disabled).toBe(false);
    save.click();
    expect(app.settings.getSyncThreshold()).toBe(25);
    expect(getCountCacheTtlMin()).toBe(30);
    expect(update).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
  });

  it.each([
    ['#sync-thresh-input', '-1', 'Must be 0 or more.'],
    ['#sync-thresh-input', '', 'Must be 0 or more.'],
    ['#count-ttl-input', '0', 'Must be 1 or more.'],
  ])('out of range (%s: "%s") are not', async (id, value, message) => {
    const {app, type, save} = await open();
    const before = [app.settings.getSyncThreshold(), getCountCacheTtlMin()];
    type(id, value);
    save.click();
    const field = document.querySelector<HTMLInputElement>(id)!;
    const note = document.querySelector('.di-field-error')!;
    expect(note.textContent).toBe(message);
    expect(note.previousElementSibling!.contains(field)).toBe(true);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field);
    expect(isOpen()).toBe(true);
    expect([app.settings.getSyncThreshold(), getCountCacheTtlMin()]).toEqual(
      before,
    );
    // Typed in again: the message goes.
    type(id, '5');
    expect(document.querySelector('.di-field-error')).toBeNull();
    expect(field.hasAttribute('aria-invalid')).toBe(false);
  });

  it('are left as they were by Cancel, Escape or a press outside', async () => {
    const ways: ((o: Awaited<ReturnType<typeof open>>) => void)[] = [
      o => o.cancel.click(),
      () =>
        document
          .getElementById('danbooru-grass-sync-settings')!
          .dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'})),
      () => document.body.click(),
    ];
    for (const close of ways) {
      const opened = await open();
      await settle();
      const before = opened.app.settings.getSyncThreshold();
      opened.type('#sync-thresh-input', '99');
      close(opened);
      expect(isOpen()).toBe(false);
      expect(opened.app.settings.getSyncThreshold()).toBe(before);
    }
  });
});
