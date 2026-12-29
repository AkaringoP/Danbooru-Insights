// @vitest-environment jsdom
/**
 * The user dashboard's Uploads and User History cards and the dashboard's
 * backfill handle.
 */
import {describe, it, expect, vi} from 'vitest';
import {
  collectTimelineEvents,
  renderHistoryCard,
} from '../../../src/apps/user-widgets/history';
import {uploadsWidget} from '../../../src/apps/user-widgets/uploads';
import {
  createDashboardBackfill,
  type UserWidgetContext,
} from '../../../src/apps/user-widgets/shared/context';
import type {TargetUser} from '../../../src/types';

const TODAY = new Date('2026-06-15T12:00:00Z');

const user: TargetUser = {
  name: 'fixture user',
  normalizedName: 'fixture_user',
  id: '42',
  created_at: '2022-01-01T00:00:00Z',
  joinDate: new Date('2022-01-01T00:00:00Z'),
  level_string: 'Builder',
};

/** The history card's input, plus the uploads card's `stats`. */
type Fixture = Parameters<typeof collectTimelineEvents>[0] & {
  stats: {count: number};
};

function data(over: Partial<Fixture> = {}): Fixture {
  return {
    stats: {count: 2000},
    total: 2000,
    summaryStats: {
      maxUploads: 9,
      maxDate: '2024-01-02',
      firstUploadDate: new Date('2022-03-03T00:00:00Z'),
      lastUploadDate: new Date('2026-06-14T00:00:00Z'),
      count1Year: 500,
      maxUploads1Year: 7,
      maxDate1Year: '2026-02-01',
      maxStreak: 12,
      maxStreakStart: '2023-01-01',
      maxStreakEnd: '2023-01-12',
      activeDays: 800,
    },
    timelineMilestones: [{index: 100, date: new Date('2022-05-13T00:00:00Z')}],
    levelChanges: [
      {
        date: new Date('2022-09-12T00:00:00Z'),
        fromLevel: 'Member',
        toLevel: 'Gold',
        isPromotion: true,
      },
    ],
    ...over,
  } as unknown as Fixture;
}

describe('collectTimelineEvents', () => {
  it('lists join, first post, round posts, level changes and the latest post, oldest first', () => {
    const lines = collectTimelineEvents(data(), user, TODAY).map(e => e.html);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('<strong>Joined:</strong> 1,626 days ago');
    expect(lines[1]).toContain('<strong>1st upload:</strong>');
    expect(lines[2]).toContain('<strong>100th upload:</strong>');
    expect(lines[3]).toMatch(
      /<strong>Promoted:<\/strong> <strong class="[^"]*">Member<\/strong> → /,
    );
    expect(lines[4]).toContain('<strong>2,000th upload:</strong> 1 day ago');
  });

  it('calls the latest post just that when the total is unknown', () => {
    const lines = collectTimelineEvents(data({total: 0}), user, TODAY);
    expect(lines.at(-1)?.html).toContain('<strong>Latest upload:</strong>');
  });
});

describe('renderHistoryCard', () => {
  it('makes its host the card, one row per event', () => {
    const host = document.createElement('div');
    renderHistoryCard(host, data(), user, TODAY);
    expect(host.classList.contains('di-widget-card')).toBe(true);
    expect(host.textContent).toContain('User History');
    expect(host.querySelectorAll('.di-timeline-row')).toHaveLength(5);
    expect(host.textContent).not.toContain('could not be loaded');
  });

  it('says so when the level changes could not be loaded', () => {
    const host = document.createElement('div');
    renderHistoryCard(
      host,
      data({levelChanges: [], levelChangesFailed: true}),
      user,
      TODAY,
    );
    const rows = [...host.querySelectorAll('.di-timeline-row')];
    expect(rows).toHaveLength(5);
    expect(rows[4].textContent).toBe('Level changes could not be loaded.');
  });
});

describe('uploadsWidget', () => {
  const fixture = data();
  const values: Record<string, unknown> = {
    syncStats: fixture.stats,
    summaryStats: fixture.summaryStats,
  };
  const ctx = {
    resource: (key: string) => values[key],
  } as unknown as UserWidgetContext;

  it('makes its host the animated card with three panes', () => {
    const host = document.createElement('div');
    void uploadsWidget.mount(host, ctx);
    expect(host.id).toBe('danbooru-insights-upload-card');
    expect(host.querySelectorAll('.di-upload-card-pane')).toHaveLength(3);
    expect(host.textContent).toContain('2,000');
    expect(host.textContent).toContain('LAST 12 MONTHS');
  });

  it('pauses and plays the panes', () => {
    const host = document.createElement('div');
    void uploadsWidget.mount(host, ctx);
    const button = host.querySelector<HTMLElement>(
      '#analytics-upload-btn-play-pause',
    )!;
    button.click();
    expect(host.classList.contains('paused')).toBe(true);
    expect(button.title).toBe('Play Animation');
    button.click();
    expect(host.classList.contains('paused')).toBe(false);
    expect(button.title).toBe('Pause Animation');
  });
});

describe('createDashboardBackfill', () => {
  it('starts once, and every caller hears the progress', async () => {
    let report: (c: number, t: number) => void = () => {};
    let finish: () => void = () => {};
    const start = vi.fn(
      (onProgress: (c: number, t: number) => void) =>
        new Promise<void>(resolve => {
          report = onProgress;
          finish = resolve;
        }),
    );
    const backfill = createDashboardBackfill(start);
    expect(backfill.started).toBe(false);

    const first = vi.fn();
    const second = vi.fn();
    const a = backfill.run(first);
    const b = backfill.run(second);
    expect(start).toHaveBeenCalledTimes(1);
    expect(backfill.started).toBe(true);
    expect(a).toBe(b);

    report(1, 4);
    expect(first).toHaveBeenCalledWith(1, 4);
    expect(second).toHaveBeenCalledWith(1, 4);
    finish();
    await a;
  });

  it('watch hears a run without starting it, and its end', async () => {
    let report: (c: number, t: number) => void = () => {};
    let finish: () => void = () => {};
    const backfill = createDashboardBackfill(
      onProgress =>
        new Promise<void>(resolve => {
          report = onProgress;
          finish = resolve;
        }),
    );
    const progress = vi.fn();
    const done = vi.fn();
    backfill.watch(progress, done);
    expect(backfill.started).toBe(false);

    const run = backfill.run();
    report(2, 4);
    expect(progress).toHaveBeenCalledWith(2, 4);
    finish();
    await run;
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);

    // A watcher that comes after the end hears it at once: what it read
    // before may be from before the run.
    const late = vi.fn();
    const lateFailed = vi.fn();
    backfill.watch(vi.fn(), late, undefined, lateFailed);
    expect(late).toHaveBeenCalledTimes(1);
    expect(lateFailed).not.toHaveBeenCalled();
  });

  it('watch stops with its signal and hears no failed end', async () => {
    let fail: (e: Error) => void = () => {};
    const backfill = createDashboardBackfill(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    const done = vi.fn();
    const stopped = vi.fn();
    const aborter = new AbortController();
    backfill.watch(vi.fn(), stopped, aborter.signal);
    backfill.watch(vi.fn(), done);
    aborter.abort();
    const run = backfill.run();
    fail(new Error('429'));
    await expect(run).rejects.toThrow('429');
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(stopped).not.toHaveBeenCalled();
  });

  it('watch hears a run that stopped short as failed, not as done', async () => {
    let fail: (e: Error) => void = () => {};
    const backfill = createDashboardBackfill(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    const done = vi.fn();
    const failed = vi.fn();
    backfill.watch(vi.fn(), done, undefined, failed);
    const run = backfill.run();
    fail(new Error('stopped'));
    await expect(run).rejects.toThrow('stopped');
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledTimes(1);

    // A widget switched on afterwards is told at once, and not that the
    // update is done.
    const late = vi.fn();
    const lateDone = vi.fn();
    backfill.watch(vi.fn(), lateDone, undefined, late);
    expect(late).toHaveBeenCalledTimes(1);
    expect(lateDone).not.toHaveBeenCalled();
  });
});
