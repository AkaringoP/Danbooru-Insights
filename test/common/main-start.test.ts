/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

/** What `main()` built and started, newest last. */
const seen = vi.hoisted(() => ({
  grass: [] as unknown[][],
  user: [] as unknown[][],
  tag: [] as unknown[][],
  runs: [] as string[],
  coordinators: [] as {
    onTabCountChange: (count: number) => void;
    onBackoffReceived: (until: number) => void;
    broadcastBackoff: ReturnType<typeof vi.fn>;
    setBusy: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
  }[],
  limiters: [] as {
    limits: unknown[];
    updateLimits: ReturnType<typeof vi.fn>;
    setBackoff: ReturnType<typeof vi.fn>;
    onBackoff: (until: number) => void;
    onBusyChange: (busy: boolean) => void;
  }[],
  updateChecks: 0,
  diagnostic: false,
  shown: 0,
  captured: 0,
  themed: 0,
  marked: 0,
}));

const app = (name: 'grass' | 'user' | 'tag') =>
  class {
    constructor(...args: unknown[]) {
      seen[name].push(args);
    }
    async run() {
      seen.runs.push(name);
    }
  };
vi.mock('../../src/core/database', () => ({Database: class {}}));
vi.mock('../../src/apps/grass-app', () => ({GrassApp: app('grass')}));
vi.mock('../../src/apps/user-analytics-app', () => ({
  UserAnalyticsApp: app('user'),
}));
vi.mock('../../src/apps/tag-analytics-app', () => ({
  TagAnalyticsApp: app('tag'),
}));
vi.mock('../../src/core/update-check', () => ({
  scheduleUpdateCheck: () => seen.updateChecks++,
}));
vi.mock('../../src/dev/diagnostic', () => ({
  shouldRunDiagnostic: () => seen.diagnostic,
  showDiagnostic: async () => seen.shown++,
}));
vi.mock('../../src/dev/log-capture', () => ({
  installLogCapture: () => seen.captured++,
}));
vi.mock('../../src/ui/theme-palette', () => ({
  applyDashboardTheme: () => seen.themed++,
  markPageTheme: () => seen.marked++,
}));
vi.mock('../../src/core/tab-coordinator', () => ({
  TabCoordinator: class {
    broadcastBackoff = vi.fn();
    setBusy = vi.fn();
    start = vi.fn();
    constructor() {
      seen.coordinators.push(this as never);
    }
  },
}));
vi.mock('../../src/core/rate-limiter', () => ({
  RateLimitedFetch: class {
    limits: unknown[];
    updateLimits = vi.fn();
    setBackoff = vi.fn();
    constructor(...limits: unknown[]) {
      this.limits = limits;
      seen.limiters.push(this as never);
    }
  },
}));

const {CONFIG} = await import('../../src/config');

/** Opens a page and starts the script on it, as the manager would. */
async function start(
  path: string,
  {title = 'User: me | Danbooru', bodyClass = 'c-users a-show'} = {},
): Promise<void> {
  window.history.replaceState(null, '', path);
  document.title = title;
  document.body.className = bodyClass;
  vi.resetModules();
  await import('../../src/main');
}

// Each start watches the page for good: a test ends its own.
const watchers: MutationObserver[] = [];
const RealObserver = window.MutationObserver;
vi.stubGlobal(
  'MutationObserver',
  class extends RealObserver {
    constructor(callback: MutationCallback) {
      super(callback);
      watchers.push(this);
    }
  },
);

describe('the start of the script', () => {
  beforeEach(() => {
    for (const list of [
      seen.grass,
      seen.user,
      seen.tag,
      seen.runs,
      seen.coordinators,
      seen.limiters,
    ]) {
      list.length = 0;
    }
    Object.assign(seen, {
      updateChecks: 0,
      diagnostic: false,
      shown: 0,
      captured: 0,
      themed: 0,
      marked: 0,
    });
    localStorage.clear();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    document.body.removeAttribute('data-current-user-theme');
  });
  afterEach(() => {
    watchers.splice(0).forEach(w => w.disconnect());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('runs the graph and the report on a profile, on one limiter', async () => {
    await start('/users/42');
    expect(seen.runs).toEqual(['grass', 'user']);
    expect(seen.tag).toHaveLength(0);
    expect(seen.limiters).toHaveLength(1);
    const {concurrency, jitter, rps, burst} = CONFIG.RATE_LIMITER;
    expect(seen.limiters[0].limits).toEqual([concurrency, jitter, rps, burst]);
    // Both apps: the database, the settings, the page, the limiter, the gate.
    expect(seen.user[0]).toEqual(seen.grass[0]);
    seen.user[0].forEach((arg, i) => expect(arg).toBe(seen.grass[0][i]));
    expect(seen.user[0][3]).toBe(seen.limiters[0]);
    expect(seen.updateChecks).toBe(1);
    expect(document.head.querySelector('style')).not.toBeNull();
  });

  it('runs the tag report alone on a wiki page', async () => {
    await start('/wiki_pages/long_hair');
    expect(seen.runs).toEqual(['tag']);
    expect(seen.tag[0][2]).toBe('long_hair');
    expect(seen.tag[0][3]).toBe(seen.limiters[0]);
    expect(seen.updateChecks).toBe(1);
  });

  it('runs nothing on a page that is neither', async () => {
    await start('/users/42/edit');
    expect(seen.runs).toEqual([]);
    expect(seen.updateChecks).toBe(0);
  });

  it('leaves an error page alone (a body without classes)', async () => {
    await start('/users/42', {bodyClass: ''});
    expect(seen.runs).toEqual([]);
    expect(seen.limiters).toHaveLength(0);
    expect(document.head.querySelector('style')).toBeNull();
  });

  it('waits for the page to be read', async () => {
    const state = vi
      .spyOn(document, 'readyState', 'get')
      .mockReturnValue('loading');
    await start('/users/42');
    expect(seen.runs).toEqual([]);
    state.mockRestore();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(seen.runs).toEqual(['grass', 'user']);
  });

  describe('beside other tabs', () => {
    it('takes its share of the rate, never under one of each', async () => {
      await start('/users/42');
      const [coordinator] = seen.coordinators;
      const [limiter] = seen.limiters;
      expect(coordinator.start).toHaveBeenCalledOnce();
      const {rps, concurrency} = CONFIG.RATE_LIMITER;
      coordinator.onTabCountChange(2);
      expect(limiter.updateLimits).toHaveBeenLastCalledWith(
        rps / 2,
        Math.floor(concurrency / 2),
        2,
      );
      coordinator.onTabCountChange(100);
      expect(limiter.updateLimits).toHaveBeenLastCalledWith(1, 1, 100);
    });

    it('passes a pause on, both ways, and whether it is sending', async () => {
      await start('/users/42');
      const [coordinator] = seen.coordinators;
      const [limiter] = seen.limiters;
      coordinator.onBackoffReceived(123);
      expect(limiter.setBackoff).toHaveBeenCalledWith(123);
      limiter.onBackoff(456);
      expect(coordinator.broadcastBackoff).toHaveBeenCalledWith(456);
      limiter.onBusyChange(true);
      expect(coordinator.setBusy).toHaveBeenCalledWith(true);
    });
  });

  describe('the dashboard theme', () => {
    const key = `${CONFIG.STORAGE_PREFIX}settings`;
    const settle = () => new Promise(resolve => setTimeout(resolve));

    it("follows Danbooru's while it is on Auto", async () => {
      await start('/users/42');
      document.body.setAttribute('data-current-user-theme', 'dark');
      await settle();
      expect(seen.themed).toBeGreaterThan(0);
    });

    it("leaves a theme the viewer chose at Danbooru's change", async () => {
      localStorage.setItem(key, JSON.stringify({darkMode: 'light'}));
      await start('/users/42');
      expect(seen.marked).toBe(1);
      document.body.setAttribute('data-current-user-theme', 'dark');
      await settle();
      expect(seen.themed).toBe(0);
      // The status line stands on the page and follows it all the same.
      expect(seen.marked).toBe(2);
    });

    it('follows a change of the settings in another tab', async () => {
      await start('/users/42');
      const settings = seen.user[0][1] as {getDarkMode(): string};
      expect(settings.getDarkMode()).toBe('auto');
      localStorage.setItem(key, JSON.stringify({darkMode: 'dark'}));
      window.dispatchEvent(new StorageEvent('storage', {key: 'other'}));
      expect(settings.getDarkMode()).toBe('auto');
      window.dispatchEvent(new StorageEvent('storage', {key}));
      expect(settings.getDarkMode()).toBe('dark');
      expect(seen.themed).toBeGreaterThan(0);
    });
  });

  describe('the diagnostic panel', () => {
    it('opens once, after the first sync', async () => {
      seen.diagnostic = true;
      vi.useFakeTimers();
      await start('/users/42');
      expect(seen.captured).toBe(1);
      expect(seen.shown).toBe(0);
      window.dispatchEvent(new Event('di:sync-complete'));
      expect(seen.shown).toBe(1);
      vi.advanceTimersByTime(10_000);
      expect(seen.shown).toBe(1);
    });

    it('opens by itself where no sync runs', async () => {
      seen.diagnostic = true;
      vi.useFakeTimers();
      await start('/posts', {bodyClass: ''});
      vi.advanceTimersByTime(5_999);
      expect(seen.shown).toBe(0);
      vi.advanceTimersByTime(1);
      expect(seen.shown).toBe(1);
    });

    it('stays away when nobody asked for it', async () => {
      await start('/users/42');
      window.dispatchEvent(new Event('di:sync-complete'));
      expect(seen.shown).toBe(0);
      expect(seen.captured).toBe(0);
    });
  });
});
