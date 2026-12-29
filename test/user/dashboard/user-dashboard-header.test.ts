/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

vi.mock('../../../src/ui/toast', () => ({showToast: vi.fn()}));

import {
  buildDashboardHeader,
  paintLoadingSpinner,
  renderFailedView,
  type NsfwBus,
} from '../../../src/apps/user-dashboard-header';
import type {UserAnalyticsApp} from '../../../src/apps/user-analytics-app';
import {getNsfwEnabled} from '../../../src/core/settings';
import {showToast} from '../../../src/ui/toast';
import type {TargetUser} from '../../../src/types';

const USER = {
  id: '42',
  name: '<b>odd</b>',
  level_string: 'Builder',
} as TargetUser;
const DAY = 86_400_000;

function setUp({enabled = false, cleared = true} = {}) {
  const app = {
    context: {targetUser: USER},
    dataManager: {clearUserData: vi.fn(async () => cleared)},
    toggleModal: vi.fn(),
  };
  const nsfw: NsfwBus = {enabled, apply: null};
  const header = buildDashboardHeader(
    USER,
    app as unknown as UserAnalyticsApp,
    nsfw,
  );
  document.body.replaceChildren(header);
  vi.advanceTimersByTime(0);
  const reset = header.querySelector<HTMLElement>('#analytics-reset-btn')!;
  const toggle = header.querySelector<HTMLInputElement>('input')!;
  return {app, nsfw, header, reset, toggle};
}

describe("the user dashboard's header", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('names the user as text, in the colour of their level', () => {
    const {header} = setUp();
    const name = header.querySelector('.di-dash-subtitle span')!;
    expect(name.textContent).toBe('<b>odd</b>');
    expect(name.className).toContain('builder');
  });

  it('saves the NSFW switch and passes it on to the widgets', () => {
    const {nsfw, toggle} = setUp();
    expect(toggle.checked).toBe(false);
    // Before the widgets are mounted there is nobody to tell.
    toggle.click();
    expect([nsfw.enabled, getNsfwEnabled()]).toEqual([true, true]);
    nsfw.apply = vi.fn(async () => {});
    toggle.click();
    expect([nsfw.enabled, getNsfwEnabled()]).toEqual([false, false]);
    expect(nsfw.apply).toHaveBeenCalledTimes(1);
    expect(setUp({enabled: true}).toggle.checked).toBe(true);
  });

  describe('Full Reset', () => {
    const answer = (yes: boolean) => vi.stubGlobal('confirm', () => yes);

    it('deletes nothing without a yes', async () => {
      answer(false);
      const {app, reset} = setUp();
      reset.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(app.dataManager.clearUserData).not.toHaveBeenCalled();
    });

    it("deletes the user's data and closes the dashboard", async () => {
      answer(true);
      const {app, reset} = setUp();
      reset.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(app.dataManager.clearUserData).toHaveBeenCalledWith(USER);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({type: 'success'}),
      );
      expect(app.toggleModal).toHaveBeenCalledWith(false);
    });

    it('says so when a sync is writing the posts, and stays open', async () => {
      answer(true);
      const {app, reset} = setUp({cleared: false});
      reset.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'warn',
          message: expect.stringContaining('being fetched right now'),
        }),
      );
      expect(reset.textContent).toBe('🗑️');
      expect(app.toggleModal).not.toHaveBeenCalled();
    });
  });

  describe('the hint to refresh everything', () => {
    const KEY = 'danbooru_grass_last_sync_42';
    const hint = (header: HTMLElement) =>
      header.querySelector('.di-dash-stale-bubble');

    it('shows for ten seconds when the last sync is over a month old', () => {
      localStorage.setItem(KEY, new Date(Date.now() - 31 * DAY).toISOString());
      const {header} = setUp();
      expect(hint(header)!.textContent).toBe('Full data refresh recommended');
      vi.advanceTimersByTime(9_999);
      expect(hint(header)).not.toBeNull();
      vi.advanceTimersByTime(1);
      expect(hint(header)).toBeNull();
    });

    it('stays away after a recent sync, or none', () => {
      expect(hint(setUp().header)).toBeNull();
      localStorage.setItem(KEY, new Date(Date.now() - 29 * DAY).toISOString());
      expect(hint(setUp().header)).toBeNull();
    });
  });
});

describe('the window without a report', () => {
  it('names what the spinner waits for, until it is gone', () => {
    const content = document.createElement('div');
    document.body.replaceChildren(content);
    const report = paintLoadingSpinner(content);
    report({label: 'Preparing the dashboard · 3 / 23', detail: 'Scores'});
    const text = (id: string) => document.getElementById(id)!.textContent;
    expect(text('analytics-loading-label')).toBe(
      'Preparing the dashboard · 3 / 23',
    );
    expect(text('analytics-loading-detail')).toBe('Scores');
    report({label: 'Almost'});
    expect(text('analytics-loading-detail')).toBe('');
    content.innerHTML = '<p>the dashboard</p>';
    report({label: 'late'});
    expect(content.innerHTML).toBe('<p>the dashboard</p>');
  });

  it('says what failed and tries again when asked', () => {
    const content = document.createElement('div');
    const retry = vi.fn();
    renderFailedView(content, 'Could not load the dashboard', retry, ' Kept.');
    expect(content.querySelector('[role="alert"]')!.textContent).toContain(
      'Could not load the dashboard',
    );
    expect(content.textContent).toContain('refused a request. Kept.');
    content.querySelector('button')!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
