// @vitest-environment jsdom
/**
 * The graph's auto-tune suggestions, through the real `updateView`: they are
 * asked under the graph, one at a time, and a "no" lasts.
 *
 * They were toasts that stayed until closed: they lay over an open
 * dashboard, and every change of year or metric stacked one more.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Mock} from 'vitest';

vi.mock('../../src/core/data-manager', () => ({DataManager: vi.fn()}));
vi.mock('../../src/ui/graph-renderer', () => ({GraphRenderer: vi.fn()}));
vi.mock('../../src/core/threshold-tuner', async original => ({
  ...(await original<typeof import('../../src/core/threshold-tuner')>()),
  fetchActiveDayCounts: vi.fn(),
}));

import {DataManager} from '../../src/core/data-manager';
import {GraphRenderer} from '../../src/ui/graph-renderer';
import {GrassApp} from '../../src/apps/grass-app';
import {SettingsManager} from '../../src/core/settings';
import {
  _resetDismissedForTests,
  fetchActiveDayCounts,
} from '../../src/core/threshold-tuner';
import type {Database} from '../../src/core/database';
import type {ProfileContext} from '../../src/core/profile-context';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';

/** 60 busy days: every one at the top level under the default thresholds. */
const BUSY = Array.from({length: 60}, (_, i) => 60 + (i % 30) * 7);
/** Too few active days to suggest anything. */
const QUIET = [1, 2, 3];

const SUGGESTION = /doesn't fit the current thresholds/;

let renderGraph: Mock;
let updateControls: Mock;

const notices = () => document.querySelectorAll('#danbooru-grass-notice');
const noticeText = () =>
  document.querySelector('.di-grass-notice-text')?.textContent ?? '';
const toasts = () => document.querySelectorAll('.di-toast');
const click = (label: string) =>
  Array.from(document.querySelectorAll('button'))
    .find(b => b.textContent === label)!
    .click();

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 0));
}

/** Opens the profile as a new page would. */
async function openProfile(settings = new SettingsManager()) {
  _resetDismissedForTests();
  document.body.innerHTML = '<div id="danbooru-grass-container"></div>';
  renderGraph.mockClear();
  updateControls.mockClear();
  const context = {
    targetUser: {id: '1', name: 'tester', joinDate: new Date('2020-01-15')},
  } as unknown as ProfileContext;
  await new GrassApp(
    {} as Database,
    settings,
    context,
    {} as RateLimitedFetch,
  ).run();
  await flush();
  return {
    settings,
    changeYear: async (year: number) => {
      (renderGraph.mock.calls[0][5] as (y: number) => void)(year);
      await flush();
    },
    changeMetric: (metric: string) =>
      (updateControls.mock.calls[0][1] as (m: string) => void)(metric),
  };
}

function scheduled(): SettingsManager {
  const settings = new SettingsManager();
  settings.setAutoTuneSchedule({enabled: true, interval: 'monthly'});
  return settings;
}

beforeEach(() => {
  localStorage.clear();
  renderGraph = vi.fn(async () => undefined);
  updateControls = vi.fn();
  (fetchActiveDayCounts as Mock).mockResolvedValue(BUSY);
  function dataManager() {
    return {
      getMetricData: vi.fn(async () => ({daily: {}})),
      fetchPromotionDate: vi.fn(async () => null),
      clearCache: vi.fn(async () => undefined),
      noteGrassVisit: vi.fn(async () => undefined),
      sweepGrassCache: vi.fn(async () => 0),
    };
  }
  function renderer() {
    return {
      injectSkeleton: vi.fn(async () => true),
      renderGraph,
      updateControls,
      setLoading: vi.fn(),
      renderError: vi.fn(),
    };
  }
  (DataManager as unknown as Mock).mockImplementation(dataManager);
  (GraphRenderer as unknown as Mock).mockImplementation(renderer);
});

describe('the suggestion to tune', () => {
  it('is asked in the graph, once however often the year changes', async () => {
    const {changeYear} = await openProfile();
    await changeYear(2025);
    await changeYear(2024);

    expect(notices()).toHaveLength(1);
    expect(notices()[0].parentElement?.id).toBe('danbooru-grass-container');
    expect(noticeText()).toMatch(SUGGESTION);
    expect(toasts()).toHaveLength(0);
  });

  it('stays away for a month after Dismiss, over a reload', async () => {
    const {settings} = await openProfile();
    click('Dismiss');
    expect(notices()).toHaveLength(0);
    expect(settings.isTuneSnoozed('1', 'uploads')).toBe(true);

    await openProfile();
    expect(notices()).toHaveLength(0);
  });

  it('tunes on Apply; Undo puts it back and counts as a no', async () => {
    const {settings} = await openProfile();
    click('Apply');
    await flush();
    expect(settings.hasProfileThresholds('1', 'uploads')).toBe(true);
    expect(notices()).toHaveLength(0);

    click('Undo');
    await flush();
    expect(settings.hasProfileThresholds('1', 'uploads')).toBe(false);
    expect(settings.isTuneSnoozed('1', 'uploads')).toBe(true);
    expect(notices()).toHaveLength(0);
  });

  it('goes with the metric it was about', async () => {
    const {changeMetric} = await openProfile();
    expect(notices()).toHaveLength(1);
    (fetchActiveDayCounts as Mock).mockResolvedValue(QUIET);
    changeMetric('notes');
    expect(notices()).toHaveLength(0);
    await flush();
    expect(notices()).toHaveLength(0);
  });

  it('is not asked by a run another selection overtook', async () => {
    let release: (v: number[]) => void = () => {};
    (fetchActiveDayCounts as Mock).mockReturnValueOnce(
      new Promise<number[]>(r => (release = r)),
    );
    const {changeMetric} = await openProfile();
    (fetchActiveDayCounts as Mock).mockResolvedValue(QUIET);
    changeMetric('notes');
    await flush();
    release(BUSY); // the uploads run's samples, late
    await flush();
    expect(notices()).toHaveLength(0);
  });
});

describe('the scheduled tuning', () => {
  it('is asked in the graph, once however often the year changes', async () => {
    const {changeYear} = await openProfile(scheduled());
    await changeYear(2025);

    expect(notices()).toHaveLength(1);
    expect(noticeText()).toMatch(/^Scheduled auto-tune ready: Uploads/);
    expect(toasts()).toHaveLength(0);
  });

  it('is over for the period after Dismiss, with no other question', async () => {
    const settings = scheduled();
    const {changeYear} = await openProfile(settings);
    click('Dismiss');
    expect(settings.getProfileTuneTime('1', 'uploads')).toBeGreaterThan(0);
    await changeYear(2025);
    expect(notices()).toHaveLength(0);
  });
});
