// @vitest-environment jsdom

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import type {Mock} from 'vitest';

// Stub heavy DOM-builders and chart renderers so renderDashboard never has
// to drag in D3, CalHeatmap or the per-widget DOM scaffolding. Other
// specs cover those; here we want the orchestration shell.
vi.mock('../../../src/apps/user-widgets/pie-render', () => ({
  renderPieWidget: vi.fn(),
}));
vi.mock('../../../src/apps/user-widgets/popular-render', () => ({
  renderTopPostsWidget: vi.fn(),
}));
vi.mock('../../../src/apps/user-widgets/milestones-render', () => ({
  renderMilestonesWidget: vi.fn(),
}));
vi.mock('../../../src/apps/user-widgets/monthly-render', () => ({
  renderHistoryChart: vi.fn(),
}));
vi.mock('../../../src/apps/user-widgets/scatter-render', () => ({
  renderScatterPlot: vi.fn(),
}));
vi.mock('../../../src/ui/tag-cloud-widget', () => ({
  renderTagCloudWidget: vi.fn(),
  computeFontSizes: vi.fn(() => []),
}));
vi.mock('../../../src/apps/user-widgets/created-tags-render', () => ({
  renderCreatedTagsWidget: vi.fn(),
}));
vi.mock('../../../src/ui/dashboard-footer', () => ({
  dashboardFooterHtml: vi.fn(() => '<div class="di-dashboard-footer"></div>'),
}));
vi.mock('../../../src/ui/toast', () => ({showToast: vi.fn()}));
// isTouchDevice is the only two-step-tap export user-analytics-app reaches
// (the hover wiring, buildMiniReportButton, the ⚙ popover's Preview group);
// the charts that use the rest are themselves mocked above. Controllable
// per-test, default desktop (false).
vi.mock('../../../src/ui/two-step-tap', async importOriginal => {
  const actual =
    await importOriginal<typeof import('../../../src/ui/two-step-tap')>();
  return {...actual, isTouchDevice: vi.fn(() => false)};
});

import {UserAnalyticsApp} from '../../../src/apps/user-analytics-app';
import {schedulePieRevalidate} from '../../../src/apps/user-dashboard-schedule';
import {wireSummaryCard} from '../../../src/apps/user-widgets/glance';
import {renderPieWidget} from '../../../src/apps/user-widgets/pie-render';
import {renderTopPostsWidget} from '../../../src/apps/user-widgets/popular-render';
import {renderMilestonesWidget} from '../../../src/apps/user-widgets/milestones-render';
import {renderHistoryChart} from '../../../src/apps/user-widgets/monthly-render';
import {renderCreatedTagsWidget} from '../../../src/apps/user-widgets/created-tags-render';
import {renderTagCloudWidget} from '../../../src/ui/tag-cloud-widget';
import {isTouchDevice} from '../../../src/ui/two-step-tap';
import {showToast} from '../../../src/ui/toast';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {USER_WIDGETS} from '../../../src/apps/user-widgets/registry';
import {SettingsManager} from '../../../src/core/settings';
import {RateLimitedFetch} from '../../../src/core/rate-limiter';
import {GrassLoadGate} from '../../../src/core/grass-load-gate';
import {
  createResourceStore,
  type ResourceDefs,
} from '../../../src/apps/dashboard-resources';
import type {UserResources} from '../../../src/apps/user-analytics-data';
import type {ProfileContext} from '../../../src/core/profile-context';
import type {
  ProfileSummaryInput,
  TargetUser,
  WindowPoint,
} from '../../../src/types';
import type {Database} from '../../../src/core/database';
import {deferred} from '../../helpers/deferred';

const TARGET_USER: TargetUser = {
  name: 'fixture_user',
  normalizedName: 'fixture_user',
  id: '42',
  created_at: '2020-01-01T00:00:00Z',
  joinDate: new Date('2020-01-01T00:00:00Z'),
  level_string: 'Member',
};

function makeApp(): {
  app: UserAnalyticsApp;
  content: HTMLElement;
  dataManager: AnalyticsDataManager;
} {
  // Real instances where cheap; tests stub the data-manager methods on
  // the instance after construction.
  const db = {} as Database;
  const settings = new SettingsManager();
  const ctx = {
    targetUser: TARGET_USER,
    isOwnProfile: false,
  } as unknown as ProfileContext;
  const rateLimiter = new RateLimitedFetch(1, [0, 0], 1);
  const app = new UserAnalyticsApp(db, settings, ctx, rateLimiter);

  // renderDashboard reads `${modalId}-content`. We bypass createModal()
  // by injecting the content host directly so the spec stays focused on
  // renderDashboard rather than modal scaffolding (which has its own
  // tests under test/common/main.test.ts).
  const content = document.createElement('div');
  content.id = `${app.modalId}-content`;
  document.body.appendChild(content);

  // toggleModal is normally on ModalHandle; the reset-button path calls
  // app.toggleModal(false) which delegates to modal.toggle. Stub it so
  // the path is callable without a real modal handle.
  app.toggleModal = vi.fn() as unknown as UserAnalyticsApp['toggleModal'];

  return {app, content, dataManager: app.dataManager};
}

function stubDataManager(
  dm: AnalyticsDataManager,
  overrides: Partial<{
    syncStats: {count: number; lastDate: string | null};
    totalCount: number;
    quickSync: Mock;
    clearUserData: Mock;
  }> = {},
): {quickSync: Mock; clearUserData: Mock} {
  const quickSync =
    overrides.quickSync ?? (vi.fn(async () => {}) as unknown as Mock);
  const clearUserData =
    overrides.clearUserData ?? (vi.fn(async () => {}) as unknown as Mock);

  dm.getSyncStats = vi.fn(
    async () => overrides.syncStats ?? {count: 0, lastDate: null},
  ) as unknown as AnalyticsDataManager['getSyncStats'];
  dm.getTotalPostCount = vi.fn(
    async () => overrides.totalCount ?? 0,
  ) as unknown as AnalyticsDataManager['getTotalPostCount'];
  dm.quickSyncAllPosts =
    quickSync as unknown as AnalyticsDataManager['quickSyncAllPosts'];
  dm.clearUserData =
    clearUserData as unknown as AnalyticsDataManager['clearUserData'];

  return {quickSync, clearUserData};
}

/** Ends `renderDashboard` where the dashboard's resources would load. */
function stopAtDashboardLoad(app: UserAnalyticsApp): Mock {
  return vi.spyOn(app.dataService, 'open').mockImplementation(() => {
    throw new Error('stop at the dashboard load');
  }) as unknown as Mock;
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('UserAnalyticsApp.renderDashboard - early-exit guards', () => {
  it('returns without touching content when isRendering is already true', async () => {
    const {app, content} = makeApp();
    stubDataManager(app.dataManager);
    content.innerHTML = '<div id="sentinel"></div>';

    app.isRendering = true;
    await app.renderDashboard();

    // Re-entry guard short-circuits *before* the loading spinner overwrite.
    expect(content.querySelector('#sentinel')).not.toBeNull();
    // And it does not flip the flag (the in-flight render owns it).
    expect(app.isRendering).toBe(true);
  });

  it('returns gracefully when the modal content host is missing', async () => {
    const {app, content} = makeApp();
    stubDataManager(app.dataManager);
    content.remove();

    await expect(app.renderDashboard()).resolves.toBeUndefined();
    // finally{} must still reset the flag so a later retry works.
    expect(app.isRendering).toBe(false);
  });

  it('resets isRendering in finally{} even when the pre-check throws', async () => {
    const {app} = makeApp();
    app.dataManager.getSyncStats = vi.fn(async () => {
      throw new Error('boom');
    }) as unknown as AnalyticsDataManager['getSyncStats'];
    app.dataManager.getTotalPostCount = vi.fn(
      async () => 0,
    ) as unknown as AnalyticsDataManager['getTotalPostCount'];

    await expect(app.renderDashboard()).rejects.toThrow('boom');
    expect(app.isRendering).toBe(false);
  });
});

describe('UserAnalyticsApp.renderDashboard - loading state', () => {
  it('paints a spinner before any data fetch starts', async () => {
    const {app, content} = makeApp();
    // Make the pre-check await forever so we can observe the loading state.
    let releasePrecheck = () => {};
    const blocked = new Promise<number>(resolve => {
      releasePrecheck = () => resolve(0);
    });
    app.dataManager.getSyncStats = vi.fn(async () => ({
      count: 0,
      lastDate: null,
    })) as unknown as AnalyticsDataManager['getSyncStats'];
    app.dataManager.getTotalPostCount = vi.fn(
      () => blocked,
    ) as unknown as AnalyticsDataManager['getTotalPostCount'];

    const renderPromise = app.renderDashboard();

    // Yield so the synchronous spinner write inside renderDashboard runs.
    await Promise.resolve();
    expect(content.querySelector('#analytics-loading-report')).not.toBeNull();
    expect(content.querySelector('.di-spinner')).not.toBeNull();

    releasePrecheck();
    await renderPromise;
  });
});

describe('UserAnalyticsApp.renderDashboard - zero-uploads branch', () => {
  it('renders the empty-state header + message + footer', async () => {
    const {app, content} = makeApp();
    stubDataManager(app.dataManager, {
      syncStats: {count: 0, lastDate: null},
      totalCount: 0,
    });

    await app.renderDashboard();

    // Header survives the second innerHTML clear by being appended last.
    const h2 = content.querySelector('h2');
    expect(h2?.textContent).toContain('Analytics Dashboard');
    expect(content.textContent).toContain(TARGET_USER.name);

    expect(content.textContent).toContain('No uploads to analyze');
    expect(content.textContent).toContain('No uploads to analyze');

    // Footer is appended for parity with the full dashboard.
    expect(content.querySelector('.di-dashboard-footer')).not.toBeNull();

    expect(app.isFullySynced).toBe(true);
    expect(app.isRendering).toBe(false);
  });

  it('skips quickSyncAllPosts on the zero-uploads path', async () => {
    const {app} = makeApp();
    const {quickSync} = stubDataManager(app.dataManager, {
      syncStats: {count: 0, lastDate: null},
      totalCount: 0,
    });

    await app.renderDashboard();
    expect(quickSync).not.toHaveBeenCalled();
  });
});

describe('UserAnalyticsApp.renderDashboard - quick-sync branch', () => {
  it('invokes quickSyncAllPosts with a progress callback when local DB is behind', async () => {
    const {app} = makeApp();
    // Trigger the quick-sync branch: total>0, total<=MAX, count<total.
    // MAX_OPTIMIZED_POSTS is 1200 per CONFIG; 50 well-within bound.
    let progressCallback:
      | ((c: number, t: number, msg?: string) => void)
      | null = null;
    const quickSync = vi.fn(
      async (
        _user: TargetUser,
        cb: (c: number, t: number, msg?: string) => void,
      ) => {
        progressCallback = cb;
        cb(25, 50, 'Fetching page 1');
        cb(50, 50, 'Done');
      },
    );
    stubDataManager(app.dataManager, {
      syncStats: {count: 0, lastDate: null},
      totalCount: 50,
      quickSync: quickSync as unknown as Mock,
    });

    // The dashboard load runs after quickSync, so let it throw and assert on
    // the quickSync side effects before the throw.
    stopAtDashboardLoad(app);
    const renderPromise = app.renderDashboard().catch(() => {});

    await renderPromise;

    expect(quickSync).toHaveBeenCalledTimes(1);
    expect(quickSync.mock.calls[0][0]).toBe(TARGET_USER);
    expect(typeof progressCallback).toBe('function');
    expect(app.isFullySynced).toBe(true);
  });

  it('does NOT invoke quickSyncAllPosts when total exceeds MAX_OPTIMIZED_POSTS', async () => {
    const {app} = makeApp();
    const {quickSync} = stubDataManager(app.dataManager, {
      // Local cache mostly empty but total is > the quick-sync threshold,
      // path falls through to syncSkipped and the dashboard load.
      syncStats: {count: 0, lastDate: null},
      totalCount: 5000,
    });
    stopAtDashboardLoad(app);

    await app.renderDashboard().catch(() => {});

    expect(quickSync).not.toHaveBeenCalled();
  });

  it('does NOT invoke quickSyncAllPosts when local cache is already complete', async () => {
    const {app} = makeApp();
    const {quickSync} = stubDataManager(app.dataManager, {
      syncStats: {count: 50, lastDate: '2026-05-01'},
      totalCount: 50,
    });
    stopAtDashboardLoad(app);

    await app.renderDashboard().catch(() => {});

    expect(quickSync).not.toHaveBeenCalled();
  });
});

describe('UserAnalyticsApp.renderDashboard - resume-sync gate', () => {
  // "Open without syncing" above the least slack (10) has to count here too,
  // or the header calls the rows synced and the click meets this view.
  it.each([
    {threshold: 50, missing: 50, gate: false},
    {threshold: 50, missing: 51, gate: true},
    {threshold: 5, missing: 10, gate: false},
    {threshold: 5, missing: 11, gate: true},
    {threshold: 9999, missing: 5000, gate: true},
  ])(
    'threshold $threshold, $missing of 5000 missing: gate $gate',
    async ({threshold, missing, gate}) => {
      const {app, content} = makeApp();
      app.settings.setSyncThreshold(threshold);
      stubDataManager(app.dataManager, {
        syncStats: {count: 5000 - missing, lastDate: '2026-10-28'},
        totalCount: 5000,
      });
      stopAtDashboardLoad(app);

      await app.renderDashboard().catch(() => {});

      expect(
        content.textContent!.includes('Data Synchronization Required'),
      ).toBe(gate);
    },
  );

  it('shows the resume view from the pre-check, before any dashboard fetch', async () => {
    // A large account left short by a failed sync must not sit through the
    // whole 14-step count load before this view replaces the spinner.
    const {app, content} = makeApp();
    stubDataManager(app.dataManager, {
      syncStats: {count: 41_800, lastDate: '2026-10-28'},
      totalCount: 46_894,
    });
    const fetchData = vi
      .spyOn(app.dataService, 'open')
      .mockImplementation(() => {
        throw new Error('must not be called');
      });

    await app.renderDashboard();

    expect(fetchData).not.toHaveBeenCalled();
    expect(content.textContent).toContain('Data Synchronization Required');
    expect(content.querySelector('#analytics-start-sync')?.textContent).toBe(
      'Resume Sync',
    );
  });

  it('shows how far the sync it started has come', async () => {
    const {app, content} = makeApp();
    stubDataManager(app.dataManager, {
      syncStats: {count: 41_800, lastDate: '2026-10-28'},
      totalCount: 46_894,
    });
    await app.renderDashboard();
    let report: (c: number, t: number) => void = () => {};
    app.dataManager.syncAllPosts = vi.fn((_user, onProgress) => {
      report = onProgress;
      return new Promise(() => {});
    }) as unknown as AnalyticsDataManager['syncAllPosts'];

    (content.querySelector('#analytics-start-sync') as HTMLElement).click();
    report(43_000, 46_894);

    const text = (id: string) => content.querySelector(id)?.textContent;
    expect(text('#analytics-main-percent')).toBe('92%');
    expect(text('#analytics-main-count')).toBe('43,000 / 46,894');
  });

  it('tints the Resume Sync bar amber while a 429 has requests paused', async () => {
    const {app, content} = makeApp();
    stubDataManager(app.dataManager, {
      syncStats: {count: 41_800, lastDate: '2026-10-28'},
      totalCount: 46_894,
    });
    await app.renderDashboard();
    // A sync that takes the global lock and stays running for the test.
    app.dataManager.syncAllPosts = vi.fn(() => {
      AnalyticsDataManager.isGlobalSyncing = true;
      return new Promise(() => {});
    }) as unknown as AnalyticsDataManager['syncAllPosts'];
    let remaining = 3000;
    app.rateLimiter.backoffRemainingMs = vi.fn(() => remaining);
    vi.useFakeTimers();
    try {
      (content.querySelector('#analytics-start-sync') as HTMLElement).click();
      const bar = content.querySelector('#analytics-main-bar') as HTMLElement;

      const stage = content.querySelector('#analytics-main-stage')!;
      const waiting = () => bar.classList.contains('di-dash-main-bar--waiting');

      vi.advanceTimersByTime(500);
      expect(waiting()).toBe(true);

      remaining = 0;
      vi.advanceTimersByTime(500);
      expect(waiting()).toBe(false);
      expect(stage.textContent).toBe('Counting uploads…');
    } finally {
      AnalyticsDataManager.isGlobalSyncing = false;
      vi.advanceTimersByTime(500); // loop sees the sync ended and stops
      vi.useRealTimers();
    }
  });

  it('goes on to the dashboard fetch when the local DB is within tolerance', async () => {
    const {app} = makeApp();
    stubDataManager(app.dataManager, {
      syncStats: {count: 46_890, lastDate: '2026-10-28'},
      totalCount: 46_894,
    });
    const fetchData = vi
      .spyOn(app.dataService, 'open')
      .mockImplementation(() => {
        throw new Error('stop here');
      });

    await app.renderDashboard().catch(() => {});

    expect(fetchData).toHaveBeenCalledTimes(1);
  });
});

describe('UserAnalyticsApp.buildMiniReportButton', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.mocked(isTouchDevice).mockReturnValue(false);
  });

  type PrivateApp = {
    previewPopover: {show: Mock} | null;
    buildMiniReportButton(): HTMLSpanElement | null;
  };

  function expectMiniReport(btn: HTMLSpanElement | null, show: Mock) {
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toBe('📋');
    expect(btn!.className).toBe('di-status-btn');
    expect(btn!.getAttribute('role')).toBe('button');
    expect(btn!.getAttribute('aria-label')).toBe('Open quick mini-report');
    expect(btn!.tabIndex).toBe(0);

    btn!.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(show).toHaveBeenCalledWith({pinned: true});
    btn!.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(show).toHaveBeenCalledTimes(2);
  }

  it('a desktop has none by default: a hover opens the preview', () => {
    const {app} = makeApp();
    const priv = app as unknown as PrivateApp;
    priv.previewPopover = {show: vi.fn()};
    expect(priv.buildMiniReportButton()).toBeNull();
  });

  it('a desktop set to the button gets a 📋 wired to the pinned preview', () => {
    const {app} = makeApp();
    app.settings.setPreviewOpen('button');
    const priv = app as unknown as PrivateApp;
    const show = vi.fn();
    priv.previewPopover = {show};
    expectMiniReport(priv.buildMiniReportButton(), show);
  });

  it('a touch screen has the 📋 whatever the setting says', () => {
    vi.mocked(isTouchDevice).mockReturnValue(true);
    const {app} = makeApp();
    app.settings.setPreviewOpen('hover');
    const priv = app as unknown as PrivateApp;
    const show = vi.fn();
    priv.previewPopover = {show};
    expectMiniReport(priv.buildMiniReportButton(), show);
  });

  it('returns null when the preview popover is not ready', () => {
    vi.mocked(isTouchDevice).mockReturnValue(true);
    const {app} = makeApp();
    const priv = app as unknown as PrivateApp;
    priv.previewPopover = null;
    expect(priv.buildMiniReportButton()).toBeNull();
  });
});

// ============================================================
// 📊 waits for the contribution graph
// ============================================================

describe('UserAnalyticsApp report button: Grass first', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Mounts the 📊 button under an h1 with the target user's name. */
  function mount(gate: GrassLoadGate) {
    const h1 = document.createElement('h1');
    h1.textContent = TARGET_USER.name;
    document.body.appendChild(h1);
    vi.spyOn(
      UserAnalyticsApp.prototype,
      'updateHeaderStatus',
    ).mockResolvedValue(undefined);
    const app = new UserAnalyticsApp(
      {} as Database,
      new SettingsManager(),
      {
        targetUser: TARGET_USER,
        isOwnProfile: false,
      } as unknown as ProfileContext,
      new RateLimitedFetch(1, [0, 0], 1),
      gate,
    );
    app.toggleModal = vi.fn() as unknown as UserAnalyticsApp['toggleModal'];
    const sync = vi.spyOn(app, 'performPartialSync').mockResolvedValue();
    app.injectButton();
    const btn = document.querySelector<HTMLElement>('.di-analytics-entry-btn')!;
    return {app, btn, sync};
  }

  async function click(btn: HTMLElement) {
    btn.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    for (let i = 0; i < 3; i++) await Promise.resolve();
  }

  it('a click while Grass loads starts no sync and opens nothing', async () => {
    const gate = new GrassLoadGate();
    const {app, btn, sync} = mount(gate);
    gate.set(true);

    await click(btn);

    expect(sync).not.toHaveBeenCalled();
    expect(app.toggleModal).not.toHaveBeenCalled();
    // Keyed, so clicking again keeps one toast up instead of stacking more.
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({type: 'info', key: 'grass-lock'}),
    );
  });

  it('once Grass is done, the click syncs and opens the report', async () => {
    const gate = new GrassLoadGate();
    const {app, btn, sync} = mount(gate);
    gate.set(true);
    gate.set(false);

    await click(btn);

    expect(sync).toHaveBeenCalled();
    expect(app.toggleModal).toHaveBeenCalledWith(true);
  });

  it('shows as waiting only after 400 ms of loading, and clears when done', () => {
    vi.useFakeTimers();
    const gate = new GrassLoadGate();
    const {btn} = mount(gate);

    gate.set(true);
    vi.advanceTimersByTime(399);
    expect(btn.classList.contains('di-grass-locked')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(btn.classList.contains('di-grass-locked')).toBe(true);
    expect(btn.getAttribute('aria-disabled')).toBe('true');

    gate.set(false);
    expect(btn.classList.contains('di-grass-locked')).toBe(false);
    expect(btn.hasAttribute('aria-disabled')).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe('Open user analytics report');
  });

  it('a short load never shows the lock', () => {
    vi.useFakeTimers();
    const gate = new GrassLoadGate();
    const {btn} = mount(gate);

    gate.set(true);
    vi.advanceTimersByTime(300);
    gate.set(false);
    vi.advanceTimersByTime(1000);

    expect(btn.classList.contains('di-grass-locked')).toBe(false);
  });

  it('never locks when Grass never starts loading', async () => {
    const {btn, sync} = mount(new GrassLoadGate());
    await click(btn);
    expect(btn.classList.contains('di-grass-locked')).toBe(false);
    expect(sync).toHaveBeenCalled();
  });

  // A desktop's default: the preview opens once the pointer rests on 📊.
  describe('hover preview', () => {
    beforeEach(() => {
      localStorage.clear();
    });
    afterEach(() => {
      vi.mocked(isTouchDevice).mockReturnValue(false);
    });

    function mountHover() {
      vi.useFakeTimers();
      const {app, btn} = mount(new GrassLoadGate());
      const popover = (
        app as unknown as {
          previewPopover: {
            show: (o?: unknown) => void;
            scheduleHide: () => void;
          };
        }
      ).previewPopover;
      const show = vi.spyOn(popover, 'show').mockImplementation(() => {});
      const scheduleHide = vi
        .spyOn(popover, 'scheduleHide')
        .mockImplementation(() => {});
      const fire = (type: string) =>
        btn.dispatchEvent(new MouseEvent(type, {bubbles: true}));
      return {app, btn, show, scheduleHide, fire};
    }

    it('opens 400 ms after the pointer stops, not on entering', () => {
      const {btn, show, fire} = mountHover();
      // The popover stands where a tooltip would.
      expect(btn.title).toBe('');

      fire('mouseenter');
      vi.advanceTimersByTime(300);
      fire('mousemove');
      vi.advanceTimersByTime(300);
      fire('mousemove');
      vi.advanceTimersByTime(399);
      expect(show).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(show).toHaveBeenCalledTimes(1);
      // Not pinned: it goes when the pointer leaves.
      expect(show).toHaveBeenCalledWith();
    });

    it('a pointer crossing the icon opens nothing', () => {
      const {show, scheduleHide, fire} = mountHover();

      fire('mouseenter');
      vi.advanceTimersByTime(150);
      fire('mouseleave');
      vi.advanceTimersByTime(1000);

      expect(show).not.toHaveBeenCalled();
      // A popover still loading is given up with it.
      expect(scheduleHide).toHaveBeenCalledTimes(1);
    });

    it('moves after it opened do not open it again', () => {
      const {show, fire} = mountHover();

      fire('mouseenter');
      vi.advanceTimersByTime(400);
      fire('mousemove');
      vi.advanceTimersByTime(1000);

      expect(show).toHaveBeenCalledTimes(1);
    });

    it('set to the button, a mouse resting on 📊 opens nothing', () => {
      const {app, show, scheduleHide, fire} = mountHover();
      app.settings.setPreviewOpen('button');

      fire('mouseenter');
      fire('mousemove');
      vi.advanceTimersByTime(2000);
      fire('mouseleave');

      expect(show).not.toHaveBeenCalled();
      // Nor does leaving close the popover its 📋 pinned.
      expect(scheduleHide).not.toHaveBeenCalled();
    });

    it('a setting changed while the pointer rests is the one followed', () => {
      const {app, show, fire} = mountHover();

      fire('mouseenter');
      vi.advanceTimersByTime(200);
      app.settings.setPreviewOpen('button');
      vi.advanceTimersByTime(1000);

      expect(show).not.toHaveBeenCalled();
    });

    it('a touch screen is not wired to a hover', () => {
      vi.mocked(isTouchDevice).mockReturnValue(true);
      const {btn, show, fire} = mountHover();

      fire('mouseenter');
      vi.advanceTimersByTime(2000);

      expect(show).not.toHaveBeenCalled();
      expect(btn.title).toBe('Open Analytics Report');
    });
  });
});

// ============================================================
// schedulePieRevalidate: eager visible tab / lazy deferred tabs
// ============================================================

describe('schedulePieRevalidate', () => {
  /** One dashboard open's lifetime; the next open aborts it. */
  let open: AbortController;
  beforeEach(() => {
    open = new AbortController();
  });
  afterEach(() => open.abort());

  /** Lets the setTimeout(0) starter and its first .then run. */
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  const activate = (contentType: string) =>
    window.dispatchEvent(
      new CustomEvent('DanbooruInsights:PieTabActivated', {
        detail: {contentType},
      }),
    );

  it('revalidates the visible tab on open and no others', async () => {
    const copyright = vi.fn().mockResolvedValue(null);
    const character = vi.fn().mockResolvedValue(null);
    const status = vi.fn().mockResolvedValue(null);

    schedulePieRevalidate(
      [
        ['status_dist', status],
        ['copyright_dist', copyright],
        ['character_dist', character],
      ],
      'copyright_dist',
      open.signal,
    );
    await flush();

    // The tab the user is looking at converges immediately...
    expect(copyright).toHaveBeenCalledTimes(1);
    // ...the other eight stay unfetched (no ~250-call background flood).
    expect(character).not.toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });

  it('announces refresh start/end for the visible tab so the badge shows', async () => {
    const seen: Array<{contentType: string; active: boolean}> = [];
    const onRefreshing = (e: Event) =>
      seen.push((e as CustomEvent).detail as never);
    window.addEventListener('DanbooruInsights:PieTabRefreshing', onRefreshing);

    schedulePieRevalidate(
      [['copyright_dist', vi.fn().mockResolvedValue(null)]],
      'copyright_dist',
      open.signal,
    );
    await flush();
    await flush();

    window.removeEventListener(
      'DanbooruInsights:PieTabRefreshing',
      onRefreshing,
    );
    expect(seen).toEqual([
      {contentType: 'copyright_dist', active: true},
      {contentType: 'copyright_dist', active: false},
    ]);
  });

  it('live-patches the pie when the visible tab came back changed', async () => {
    const fresh = [{name: 'idolmaster', count: 26856}];
    const seen: Array<{contentType: string; data: unknown}> = [];
    const onUpdate = (e: Event) =>
      seen.push((e as CustomEvent).detail as never);
    window.addEventListener('DanbooruInsights:DataUpdated', onUpdate);

    schedulePieRevalidate(
      [['copyright_dist', vi.fn().mockResolvedValue(fresh)]],
      'copyright_dist',
      open.signal,
    );
    await flush();
    await flush();

    window.removeEventListener('DanbooruInsights:DataUpdated', onUpdate);
    expect(seen).toEqual([{contentType: 'copyright_dist', data: fresh}]);
  });

  it('revalidates a deferred tab once, when it is activated', async () => {
    const character = vi.fn().mockResolvedValue(null);
    schedulePieRevalidate(
      [
        ['copyright_dist', vi.fn().mockResolvedValue(null)],
        ['character_dist', character],
      ],
      'copyright_dist',
      open.signal,
    );
    await flush();
    expect(character).not.toHaveBeenCalled();

    activate('character_dist');
    await flush();
    expect(character).toHaveBeenCalledTimes(1);

    // Switching back to an already-revalidated tab must not refetch.
    activate('character_dist');
    await flush();
    expect(character).toHaveBeenCalledTimes(1);
  });

  it('ignores activation of a tab whose cache was within TTL', async () => {
    schedulePieRevalidate(
      [
        ['copyright_dist', vi.fn().mockResolvedValue(null)],
        ['character_dist', undefined],
      ],
      'copyright_dist',
      open.signal,
    );
    await flush();

    // No starter → nothing to fire, and no PieTabRefreshing (no phantom badge).
    const seen: Event[] = [];
    const onRefreshing = (e: Event) => seen.push(e);
    window.addEventListener('DanbooruInsights:PieTabRefreshing', onRefreshing);
    activate('character_dist');
    await flush();
    window.removeEventListener(
      'DanbooruInsights:PieTabRefreshing',
      onRefreshing,
    );
    expect(seen).toEqual([]);
  });

  it('does not stack lazy listeners across dashboard re-opens', async () => {
    const firstOpen = vi.fn().mockResolvedValue(null);
    schedulePieRevalidate(
      [
        ['copyright_dist', vi.fn().mockResolvedValue(null)],
        ['character_dist', firstOpen],
      ],
      'copyright_dist',
      open.signal,
    );
    await flush();
    // The next open destroys this dashboard.
    open.abort();
    open = new AbortController();

    const secondOpen = vi.fn().mockResolvedValue(null);
    schedulePieRevalidate(
      [
        ['copyright_dist', vi.fn().mockResolvedValue(null)],
        ['character_dist', secondOpen],
      ],
      'copyright_dist',
      open.signal,
    );
    await flush();

    activate('character_dist');
    await flush();

    // Only the current open's starter runs; the previous open's listener
    // went with its dashboard, so its stale closure never refires.
    expect(secondOpen).toHaveBeenCalledTimes(1);
    expect(firstOpen).not.toHaveBeenCalled();
  });
});

describe('UserAnalyticsApp.performPartialSync: sync outcome reporting', () => {
  /** Force the worker-pool branch: quickSync handles <= 1200 posts. */
  const BIG_USER_TOTAL = 5000;

  function stubForFullSync(
    app: UserAnalyticsApp,
    outcome: {complete: boolean; started: boolean},
  ): Mock {
    const syncAllPosts = vi.fn(async () => outcome);
    app.dataManager.getTotalPostCount = vi.fn(
      async () => BIG_USER_TOTAL,
    ) as unknown as AnalyticsDataManager['getTotalPostCount'];
    app.dataManager.getSyncStats = vi.fn(async () => ({
      count: BIG_USER_TOTAL,
      lastDate: null,
    })) as unknown as AnalyticsDataManager['getSyncStats'];
    app.dataManager.syncAllPosts =
      syncAllPosts as unknown as AnalyticsDataManager['syncAllPosts'];
    return syncAllPosts as unknown as Mock;
  }

  beforeEach(() => {
    AnalyticsDataManager.isGlobalSyncing = false;
  });

  it('keeps that a run committed only part of its pages', async () => {
    const {app} = makeApp();
    stubForFullSync(app, {complete: false, started: true});

    await app.performPartialSync(null, false);

    expect(app.syncShort).toBe('failed');
    // The line and the view say it: no toast beside them.
    expect(showToast).not.toHaveBeenCalled();
  });

  it('keeps nothing when the run never started', async () => {
    // Blocked by the global lock: nothing was fetched, so "some posts could
    // not be fetched" would be plainly untrue. Both cases report
    // complete:false: only `started` tells them apart.
    const {app} = makeApp();
    stubForFullSync(app, {complete: false, started: false});

    await app.performPartialSync(null, false);

    expect(app.syncShort).toBeNull();
  });

  it('forgets a run that stopped short after a clean one', async () => {
    const {app} = makeApp();
    app.syncShort = 'failed';
    stubForFullSync(app, {complete: true, started: true});

    await app.performPartialSync(null, false);

    expect(app.syncShort).toBeNull();
  });

  it('shows the sync status in the waiting orange while a 429 has requests paused', async () => {
    const {app} = makeApp();
    stubForFullSync(app, {complete: true, started: true});
    app.rateLimiter.backoffRemainingMs = vi.fn(() => 3000);
    const status = vi.spyOn(app, 'updateHeaderStatus');

    await app.performPartialSync(null, false);

    expect(status).toHaveBeenCalledWith(
      expect.objectContaining({
        head: 'Syncing uploads',
        color: 'var(--di-status-due, #8d4f00)',
      }),
    );
  });

  it('keeps the sync status in the running colour while fetching normally', async () => {
    const {app} = makeApp();
    stubForFullSync(app, {complete: true, started: true});
    app.rateLimiter.backoffRemainingMs = vi.fn(() => 0);
    const status = vi.spyOn(app, 'updateHeaderStatus');

    await app.performPartialSync(null, false);

    expect(status).toHaveBeenCalledWith(
      expect.objectContaining({
        head: 'Syncing uploads',
        color: 'var(--di-status-busy, #005ac3)',
      }),
    );
    expect(status).not.toHaveBeenCalledWith(
      expect.objectContaining({color: 'var(--di-status-due, #8d4f00)'}),
    );
  });
});

describe('wireSummaryCard: dashboard At a glance (lifetime)', () => {
  /** One dashboard open's lifetime; the next open aborts it. */
  let open: AbortController;
  const listen = (
    target: EventTarget,
    type: string,
    handler: (e: Event) => void,
  ) => target.addEventListener(type, handler, {signal: open.signal});
  beforeEach(() => {
    open = new AbortController();
  });
  afterEach(() => open.abort());

  const NOW = Date.now();
  const point = (i: number, over: Partial<WindowPoint> = {}): WindowPoint => ({
    id: 1000 - i,
    ts: NOW - (i + 1) * 6 * 3_600_000,
    del: false,
    ban: false,
    score: 5,
    gentags: 20,
    rating: 's',
    ...over,
  });
  const points = (n: number) => Array.from({length: n}, (_, i) => point(i));
  const input = (
    over: Partial<ProfileSummaryInput> = {},
  ): ProfileSummaryInput => {
    const all = points(300);
    return {
      userName: 'fixture_user',
      firstUploadDate: new Date(Date.UTC(2021, 2, 1)),
      total: 1000,
      lifetimeDeleted: 2,
      lifetimeStatus: {pending: 0, flagged: 0, banned: 0},
      copyrightTop: [],
      characterTop: [],
      lifetimePoints: all,
      window: all.slice(0, 200),
      ...over,
    };
  };
  function dashboard(): HTMLElement {
    const root = document.createElement('div');
    root.innerHTML = '<div class="di-summary-grid"></div>';
    document.body.appendChild(root);
    return root;
  }
  const cardText = (root: HTMLElement) =>
    root.querySelector('.di-ps-card .di-ps-text')?.textContent ?? '';
  const dataUpdated = (contentType: string, data: unknown) =>
    window.dispatchEvent(
      new CustomEvent('DanbooruInsights:DataUpdated', {
        detail: {contentType, data},
      }),
    );

  it('mounts the lifetime card above the summary grid', () => {
    const root = dashboard();
    wireSummaryCard(root, input(), listen);
    expect(root.firstElementChild?.className).toBe('di-ps-card');
    expect(cardText(root)).toContain(
      'Uploading since 2021-03. All 1,000 uploads are clean: 2 deleted (0.2%)',
    );
  });

  it('drops only the card when the builder throws', () => {
    const root = dashboard();
    const broken = input({lifetimePoints: null as unknown as WindowPoint[]});
    expect(() => wireSummaryCard(root, broken, listen)).not.toThrow();
    expect(root.querySelector('.di-ps-card')).toBeNull();
  });

  it('re-renders when the status pie revalidates', () => {
    const root = dashboard();
    wireSummaryCard(root, input(), listen);
    dataUpdated('status_dist', [
      {name: 'deleted', count: 150},
      {name: 'pending', count: 2},
    ]);
    expect(cardText(root)).toContain(
      'Across all 1,000 uploads: 150 deleted (15%)',
    );
    expect(cardText(root)).toContain('2 pending (0.2%)');
  });

  it('ignores other distributions', () => {
    const root = dashboard();
    wireSummaryCard(root, input(), listen);
    const before = cardText(root);
    dataUpdated('copyright_dist', []);
    expect(cardText(root)).toBe(before);
  });

  it('does not stack listeners across dashboard re-opens', () => {
    const first = dashboard();
    wireSummaryCard(first, input(), listen);
    // The next open destroys this dashboard.
    open.abort();
    open = new AbortController();
    const second = dashboard();
    wireSummaryCard(second, input(), listen);
    dataUpdated('status_dist', [{name: 'deleted', count: 150}]);
    expect(cardText(first)).toContain('2 deleted (0.2%)');
    expect(cardText(second)).toContain('150 deleted (15%)');
  });
});

describe('renderDashboard: one data manager per open', () => {
  /**
   * The manager the open's resources read the rows with keeps their one
   * scan and drops it when the catch-up or a backfill changes them. A
   * widget handed the app's long-lived manager instead reads the rows a
   * second time and can count from a scan made before those changes.
   */
  function openResources(
    openManager: AnalyticsDataManager,
    over: Record<string, unknown> = {},
    failing = '',
  ) {
    const none = {data: []};
    const values = {
      syncStats: {count: 500, lastSync: '2026-11-01'},
      total: 500,
      summaryStats: {
        maxUploads: 3,
        maxDate: '2024-01-02',
        firstUploadDate: new Date('2021-03-01T00:00:00Z'),
        lastUploadDate: new Date('2026-11-01T00:00:00Z'),
        count1Year: 10,
        maxUploads1Year: 2,
        maxDate1Year: '2026-05-05',
        maxStreak: 2,
        maxStreakStart: '2024-01-01',
        maxStreakEnd: '2024-01-02',
        activeDays: 100,
      },
      status: none,
      rating: none,
      copyright: none,
      character: none,
      copyrightThumbs: true,
      characterThumbs: true,
      artistThumbs: true,
      pieTabs: {distributions: {}, revalidators: []},
      topPosts: {data: {g: null, s: null, q: null, e: null}},
      recentPopular: {data: {g: null, s: null, q: null, e: null}},
      randomPosts: {
        promise: Promise.resolve({g: null, s: null, q: null, e: null}),
      },
      milestones1k: none,
      scatter: [{id: 1, d: 0, s: 1, t: 10, r: 'g'}],
      levelChanges: none,
      timeline: [],
      tagCloud: none,
      userStats: null,
      needsBackfill: false,
      glance: {
        userName: 'fixture_user',
        firstUploadDate: new Date('2021-03-01T00:00:00Z'),
        total: 500,
        lifetimeDeleted: 0,
        lifetimeStatus: {pending: 0, flagged: 0, banned: 0},
        copyrightTop: [],
        characterTop: [],
        lifetimePoints: [],
        window: [],
      },
      tasteTimeline: null,
      ...over,
    };
    const defs = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        {
          label: key,
          load: async () => {
            if (key === failing) throw new Error('HTTP 500');
            return value;
          },
        },
      ]),
    ) as unknown as ResourceDefs<UserResources>;
    return {resources: createResourceStore(defs), dataManager: openManager};
  }

  it('hands every widget the manager the open read its rows with', async () => {
    const {app} = makeApp();
    stubDataManager(app.dataManager, {
      syncStats: {count: 500, lastDate: '2026-11-01'},
      totalCount: 500,
    });
    const getTagCloudData = vi.fn(async () => []);
    const openManager = {
      catchUpChanges: vi.fn(async () => ({changed: 0})),
      loadFailed: () => false,
      getTagCloudData,
    } as unknown as AnalyticsDataManager;
    vi.spyOn(app.dataService, 'open').mockReturnValue(
      openResources(openManager),
    );
    vi.spyOn(app, 'updateHeaderStatus').mockResolvedValue(undefined);

    await app.renderDashboard();

    expect(openManager).not.toBe(app.dataManager);
    const managerArg = (fn: unknown, index: number) =>
      vi.mocked(fn as Mock).mock.calls[0][index];
    expect(managerArg(renderPieWidget, 3)).toBe(openManager);
    expect(managerArg(renderTopPostsWidget, 5)).toBe(openManager);
    expect(managerArg(renderMilestonesWidget, 1)).toBe(openManager);
    expect(managerArg(renderHistoryChart, 1)).toBe(openManager);
    expect(managerArg(renderCreatedTagsWidget, 1)).toBe(openManager);
    const cloud = managerArg(renderTagCloudWidget, 1) as {
      fetchData: (categoryId: number) => Promise<unknown>;
    };
    await cloud.fetchData(4);
    expect(getTagCloudData).toHaveBeenCalledWith(TARGET_USER, 4);
  });

  /** An app whose next open loads the resources above. */
  function openable(
    over: Record<string, unknown> = {},
    managerOver: Record<string, unknown> = {},
  ) {
    const made = makeApp();
    stubDataManager(made.app.dataManager, {
      syncStats: {count: 500, lastDate: '2026-11-01'},
      totalCount: 500,
    });
    const openManager = {
      catchUpChanges: vi.fn(async () => ({changed: 0})),
      loadFailed: () => false,
      ...managerOver,
    } as unknown as AnalyticsDataManager;
    const open = vi
      .spyOn(made.app.dataService, 'open')
      .mockImplementation(() => openResources(openManager, over));
    vi.spyOn(made.app, 'updateHeaderStatus').mockResolvedValue(undefined);
    const shown = () =>
      [...made.content.querySelectorAll<HTMLElement>('[data-widget]')].map(
        w => w.dataset.widget,
      );
    return {...made, open, openManager, shown};
  }
  const saveLayout = (order: string[], hidden: string[]) =>
    localStorage.setItem(
      'di.dashboard.layout',
      JSON.stringify({v: 1, order, hidden, seen: [...order, ...hidden]}),
    );
  /** Everything but `ids` hidden. */
  const showOnly = (...ids: string[]) =>
    saveLayout(
      ids,
      USER_WIDGETS.map(w => w.id).filter(id => !ids.includes(id)),
    );

  it('says a resource did not load, and draws the report on a retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    showOnly('monthly');
    const {app, content, open, openManager, shown} = openable();
    open.mockImplementationOnce(() =>
      openResources(openManager, {}, 'syncStats'),
    );
    await app.renderDashboard();
    expect(content.textContent).toContain('Could not load the report');
    expect(content.textContent).toContain('What was already synced is kept.');
    content.querySelector<HTMLElement>('.di-dash-retry')!.click();
    await vi.waitFor(() => expect(shown()).toEqual(['monthly']));
    expect(content.textContent).not.toContain('Could not load the report');
  });

  it("follows another tab's layout while it is on screen", async () => {
    showOnly('monthly');
    const {app, shown} = openable();
    app.run();
    // The report draws in the harness's content, not in the modal's own.
    document.querySelectorAll(`#${app.modalId}-content`)[1].remove();
    await app.renderDashboard();
    expect(shown()).toEqual(['monthly']);
    const changedElsewhere = () =>
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'di.dashboard.layout',
          storageArea: localStorage,
        }),
      );
    showOnly('createdTags', 'monthly');
    // Closed: left for the next open.
    app.modal!.overlay.style.display = 'none';
    changedElsewhere();
    expect(shown()).toEqual(['monthly']);
    app.modal!.overlay.style.display = 'flex';
    changedElsewhere();
    await vi.waitFor(() => expect(shown()).toEqual(['createdTags', 'monthly']));
  });

  describe('the update of the stored posts', () => {
    const line = (content: HTMLElement) =>
      content.querySelector<HTMLElement>('.di-dash-backfill')!;

    it('shows in the header when no widget starts it', async () => {
      showOnly('monthly');
      const update = deferred<void>();
      const backfillPostMetadata = vi.fn(
        (_user: unknown, onProgress: (c: number, t: number) => void) => {
          onProgress(1, 4);
          return update.promise;
        },
      );
      const {app, content} = openable(
        {needsBackfill: true},
        {backfillPostMetadata},
      );
      await app.renderDashboard();
      expect(backfillPostMetadata).toHaveBeenCalledTimes(1);
      expect(line(content).hidden).toBe(false);
      expect(line(content).textContent).toContain('25%');
      update.resolve();
      await vi.waitFor(() => expect(line(content).hidden).toBe(true));
    });

    it('says so when it stopped short', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      showOnly('monthly');
      const {app, content} = openable(
        {needsBackfill: true},
        {
          backfillPostMetadata: vi.fn(async () => {
            throw new Error('stopped');
          }),
        },
      );
      await app.renderDashboard();
      await vi.waitFor(() =>
        expect(line(content).textContent).toContain('could not be updated'),
      );
    });
  });

  it('asks for a sync when a Quick Sync still left posts missing', async () => {
    const {app, content, shown} = openable({total: 900});
    app.dataManager.getSyncStats = vi.fn(async () => ({
      count: 0,
    })) as unknown as AnalyticsDataManager['getSyncStats'];
    await app.renderDashboard();
    expect(content.textContent).toContain('Data Synchronization Required');
    expect(shown()).toEqual([]);
  });
});

describe('showSyncSettingsPopover: saves through the page settings', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('a saved theme and backdrop choice are what the app reads next', () => {
    const {app} = makeApp();
    const target = document.createElement('span');
    document.body.appendChild(target);
    app.showSyncSettingsPopover(target);
    const popover = document.getElementById('danbooru-grass-sync-settings')!;
    const theme =
      popover.querySelector<HTMLSelectElement>('#dark-mode-select')!;
    theme.value = 'dark';
    theme.dispatchEvent(new Event('change', {bubbles: true}));
    const season = popover.querySelector<HTMLInputElement>(
      '#seasonal-backdrop-toggle',
    )!;
    season.checked = false;
    season.dispatchEvent(new Event('change', {bubbles: true}));
    const save = [...popover.querySelectorAll('button')].find(
      b => b.textContent === 'Save',
    )!;
    save.click();

    // The app's own copy, which the dashboard applies when it opens.
    expect(app.settings.getDarkMode()).toBe('dark');
    expect(app.settings.getSeasonalBackdrop()).toBe(false);
    // A later save through that copy (Grass does one on a metric change)
    // keeps the choice.
    app.settings.setLastMode('42', 'uploads');
    const reloaded = new SettingsManager();
    expect(reloaded.getDarkMode()).toBe('dark');
    expect(reloaded.getSeasonalBackdrop()).toBe(false);
  });

  it('a desktop chooses how the preview opens, and the 📋 follows', () => {
    const {app} = makeApp();
    const refresh = vi
      .spyOn(app, 'updateHeaderStatus')
      .mockResolvedValue(undefined);
    const hide = vi.fn();
    const report = document.createElement('div');
    const priv = app as unknown as {
      previewPopover: {hide: Mock; show: Mock} | null;
      reportBtn: HTMLElement | null;
      buildMiniReportButton(): HTMLSpanElement | null;
    };
    priv.previewPopover = {hide, show: vi.fn()};
    priv.reportBtn = report;
    const target = document.createElement('span');
    document.body.appendChild(target);

    app.showSyncSettingsPopover(target);
    const popover = document.getElementById('danbooru-grass-sync-settings')!;
    const select = popover.querySelector<HTMLSelectElement>(
      '#preview-open-select',
    )!;
    expect(select.value).toBe('hover');
    expect(select.labels![0].textContent).toBe('Open the preview');
    expect([...select.options].map(o => o.textContent)).toEqual([
      'By resting the mouse on 📊',
      'By a 📋 button',
    ]);
    const save = [...popover.querySelectorAll('button')].find(
      b => b.textContent === 'Save',
    )!;
    expect(save.disabled).toBe(true);
    expect(priv.buildMiniReportButton()).toBeNull();

    select.value = 'button';
    select.dispatchEvent(new Event('change', {bubbles: true}));
    expect(save.disabled).toBe(false);
    save.click();

    expect(new SettingsManager().getPreviewOpen()).toBe('button');
    // An open hover popover goes, the line is drawn again with its 📋, and
    // 📊 says what it opens.
    expect(hide).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(priv.buildMiniReportButton()).not.toBeNull();
    expect(report.title).toBe('Open Analytics Report');
  });

  it('a touch screen is not asked how the preview opens', () => {
    vi.mocked(isTouchDevice).mockReturnValue(true);
    try {
      const {app} = makeApp();
      const target = document.createElement('span');
      document.body.appendChild(target);
      app.showSyncSettingsPopover(target);
      const popover = document.getElementById('danbooru-grass-sync-settings')!;
      expect(popover.querySelector('#preview-open-select')).toBeNull();
      expect(
        [...popover.querySelectorAll('[role="group"]')].map(g =>
          g.getAttribute('aria-label'),
        ),
      ).toEqual(['Sync', 'Display', 'Version']);
    } finally {
      vi.mocked(isTouchDevice).mockReturnValue(false);
    }
  });

  it('names each setting, its unit and what it does', () => {
    const {app} = makeApp();
    const target = document.createElement('span');
    document.body.appendChild(target);
    app.showSyncSettingsPopover(target);
    const popover = document.getElementById('danbooru-grass-sync-settings')!;
    const groups = [...popover.querySelectorAll('[role="group"]')].map(g =>
      g.getAttribute('aria-label'),
    );
    expect(groups).toEqual(['Sync', 'Preview', 'Display', 'Version']);
    const inputs = [
      ...popover.querySelectorAll<HTMLInputElement>('input[type="number"]'),
    ];
    expect(
      inputs.map(i => [
        i.labels![0].textContent,
        i.parentElement!.textContent!.trim(),
      ]),
    ).toEqual([
      ['Open without syncing', 'uploads'],
      ['Refresh counts after', 'minutes'],
    ]);
    for (const control of popover.querySelectorAll('[aria-describedby]')) {
      const hint = popover.querySelector(
        `#${control.getAttribute('aria-describedby')}`,
      );
      expect(hint?.textContent).toBeTruthy();
    }
  });

  it('gives the focus back to the ⚙ of a status line rebuilt meanwhile', async () => {
    const {app, dataManager} = makeApp();
    stubDataManager(dataManager);
    const line = document.createElement('div');
    line.id = `${app.modalId}-header-status`;
    document.body.appendChild(line);
    const gear = () =>
      line.querySelector<HTMLElement>('[aria-label="Settings"]')!;

    await app.updateHeaderStatus();
    const first = gear();
    first.focus();
    // A rebuild keeps the focus on the button it was on.
    await app.updateHeaderStatus();
    expect(first.isConnected).toBe(false);
    expect(document.activeElement).toBe(gear());

    // A rebuild while the popover is open: Escape goes to the new ⚙.
    const opener = gear();
    app.showSyncSettingsPopover(opener, true);
    await app.updateHeaderStatus();
    expect(opener.isConnected).toBe(false);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}),
    );
    expect(document.getElementById('danbooru-grass-sync-settings')).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('gives way to the layout editor, as the editor gives way to it', () => {
    const {app} = makeApp();
    const gear = document.createElement('span');
    const puzzle = document.createElement('span');
    document.body.append(gear, puzzle);
    const toggleEditor = (anchor: HTMLElement) =>
      (
        app as unknown as {toggleLayoutEditor(a: HTMLElement): void}
      ).toggleLayoutEditor(anchor);
    const settings = () =>
      document.getElementById('danbooru-grass-sync-settings');
    const editor = () => document.getElementById('di-layout-editor');

    app.showSyncSettingsPopover(gear);
    expect(settings()).not.toBeNull();
    toggleEditor(puzzle);
    expect(editor()).not.toBeNull();
    expect(settings()).toBeNull();

    app.showSyncSettingsPopover(gear);
    expect(settings()).not.toBeNull();
    expect(editor()).toBeNull();
    settings()?.remove();
  });
});
