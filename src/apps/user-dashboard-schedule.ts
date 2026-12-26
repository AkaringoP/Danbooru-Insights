/**
 * What a dashboard open asks for and when: the resources of the widgets shown,
 * and after the paint the revalidates, the catch-up of changed posts and the
 * cleanup.
 */
import {AnalyticsDataManager} from '../core/analytics-data-manager';
import type {UserDashboardOpen, UserResources} from './user-analytics-data';
import {ResourceLoadError, type ResourceStore} from './dashboard-resources';
import {isWidgetLocked} from './dashboard-widget';
import type {UserWidgetDef} from './user-widgets/shared/context';
import {createLogger} from '../core/logger';
import type {TargetUser} from '../types';

const log = createLogger('UserAnalytics');

/**
 * Fire SWR-revalidate starters as detached microtasks so they don't block
 * the visible render. setTimeout(0) yields to the browser once — enough
 * for paint to commit before the API requests go out. Failures are
 * logged at WARN since the cached value is still on screen.
 */
function scheduleRevalidateAll(
  starters: Array<[string, (() => Promise<unknown>) | undefined]>,
): void {
  for (const [name, starter] of starters) {
    if (!starter) continue;
    setTimeout(() => {
      starter().catch((e: unknown) => {
        log.warn(`SWR revalidate failed for ${name}`, {error: e});
      });
    }, 0);
  }
}

/**
 * After paint: brings the local rows up to date with the posts changed on
 * Danbooru (T-407), then recounts the pies counted from them and live-patches
 * the open dashboard (`DanbooruInsights:DataUpdated`, as the SWR revalidates
 * do). Within the count TTL, or before the rows hold fields version 2, it
 * sends nothing. The recount only runs while the pies are counted locally —
 * otherwise a forced refresh would mean dozens of counts.
 */
function scheduleChangeCatchUp(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  resources: ResourceStore<UserResources>,
): void {
  setTimeout(() => {
    void (async () => {
      try {
        const {changed} = await dataManager.catchUpChanges(user);
        if (changed === 0) return;
        const uploaderId = parseInt(user.id || '0');
        if (!(await dataManager.getLocalDistributions(uploaderId))) return;
        // Only what this open built: a pie or a card that is not drawn has
        // nothing to patch, and its next open counts afresh.
        const recount: Array<
          [UserResourceKeyOf, string, () => Promise<unknown>]
        > = [
          [
            'status',
            'status_dist',
            () => dataManager.getStatusDistribution(user, null, true),
          ],
          [
            'rating',
            'rating_dist',
            () => dataManager.getRatingDistribution(user, null, true),
          ],
          [
            'character',
            'character_dist',
            () => dataManager.getCharacterDistribution(user, true),
          ],
          [
            'copyright',
            'copyright_dist',
            () => dataManager.getCopyrightDistribution(user, true),
          ],
        ];
        const patch = (contentType: string, data: unknown) =>
          window.dispatchEvent(
            new CustomEvent('DanbooruInsights:DataUpdated', {
              detail: {contentType, data},
            }),
          );
        for (const [key, contentType, run] of recount) {
          if (resources.peek(key) === undefined) continue;
          patch(contentType, await run());
        }
        if (resources.peek('pieTabs') === undefined) return;
        const tabs = await dataManager.prepareLocalPieTabs(user);
        if (!tabs) return;
        patch('artist_dist', tabs.artist);
        patch('source_dist', tabs.source);
      } catch (e: unknown) {
        log.warn('Change catch-up failed', {error: e});
      }
    })();
  }, 0);
}

type UserResourceKeyOf = keyof UserResources & string;

/**
 * Asks for what the dashboard and every widget it will draw need — a locked
 * widget is not drawn and needs nothing — and waits for it.
 * False when some failed: each failure is logged where it happened, the
 * load as a whole with its trace (`dashboard-resources.ts`).
 */
export async function loadDashboardResources(
  resources: ResourceStore<UserResources>,
  widgets: readonly UserWidgetDef[],
  totalUploads: number,
): Promise<boolean> {
  const requests: Array<[string, readonly UserResourceKeyOf[]]> = [
    ['dashboard', ['syncStats', 'total', 'needsBackfill']],
    ...widgets
      .filter(w => !isWidgetLocked(w, totalUploads))
      .map((w): [string, readonly UserResourceKeyOf[]] => [w.id, w.needs]),
  ];
  try {
    await resources.load(requests);
    return true;
  } catch (e: unknown) {
    if (e instanceof ResourceLoadError) return false;
    throw e;
  }
}

type Starter = (() => Promise<unknown>) | undefined;

/**
 * The post-paint revalidates of the resources this open built: the pie's
 * (status, rating and the heavy distributions, by piestats key) and the rest.
 * A resource that was not built has none, so a widget that is not drawn
 * costs nothing after paint either.
 */
function builtRevalidators(resources: ResourceStore<UserResources>): {
  pie: Array<[string, Starter]>;
  other: Array<[string, Starter]>;
} {
  return {
    pie: [
      ['status_dist', resources.peek('status')?.startRevalidate],
      ['rating_dist', resources.peek('rating')?.startRevalidate],
      ['copyright_dist', resources.peek('copyright')?.startRevalidate],
      ['character_dist', resources.peek('character')?.startRevalidate],
      ...(resources.peek('pieTabs')?.revalidators ?? []),
    ],
    other: [
      ['topPosts', resources.peek('topPosts')?.startRevalidate],
      ['recentPopular', resources.peek('recentPopular')?.startRevalidate],
      ['milestones1k', resources.peek('milestones1k')?.startRevalidate],
      ['levelChanges', resources.peek('levelChanges')?.startRevalidate],
      ['tagCloudGeneral', resources.peek('tagCloud')?.startRevalidate],
    ],
  };
}

/** Names of the revalidates `resources` can start now. */
function startableRevalidates(
  resources: ResourceStore<UserResources>,
): Set<string> {
  const {pie, other} = builtRevalidators(resources);
  return new Set(
    [...pie, ...other].filter(([, start]) => start).map(([name]) => name),
  );
}

/**
 * Loads what a widget shown on the open dashboard needs (the layout editor
 * turned it on), then schedules the revalidates of the resources that load
 * built, as the first paint does for the rest: the pie's visible tab now and
 * its other tabs when opened, the others at once.
 */
export async function prepareShownWidget(
  resources: ResourceStore<UserResources>,
  def: UserWidgetDef,
  signal: AbortSignal,
): Promise<void> {
  const before = startableRevalidates(resources);
  await resources.load([[def.id, def.needs]]);
  const isNew = ([name, start]: [string, Starter]) =>
    start !== undefined && !before.has(name);
  const {pie, other} = builtRevalidators(resources);
  const newPie = pie.filter(isNew);
  if (newPie.length > 0) {
    schedulePieRevalidate(newPie, 'copyright_dist', signal);
  }
  scheduleRevalidateAll(other.filter(isNew));
}

/**
 * What runs once the dashboard is painted: the SWR revalidates of the
 * resources this open built, the change catch-up and, after a sync, the
 * other users' stale rows.
 */
export function schedulePostPaint(
  open: UserDashboardOpen,
  user: TargetUser,
  signal: AbortSignal,
  syncJustRan: boolean,
): void {
  // Fire SWR revalidations only now that the dashboard is painted — the
  // cached values are already on screen, so this no longer blocks
  // render.total. Starters are undefined when the cache was within TTL
  // (nothing to do) or the resource was not built, so a fresh open costs
  // nothing here.
  //
  // Pie-relevant distributions go through schedulePieRevalidate: only the
  // visible (copyright) tab revalidates on open; the rest revalidate lazily
  // when the user switches to them. When a revalidate returns changed data
  // it dispatches DataUpdated and the open pie live-patches that tab's
  // proportions/counts/thumbs in place (no reopen needed — audit R2).
  const revalidators = builtRevalidators(open.resources);
  schedulePieRevalidate(
    revalidators.pie,
    // The pie opens on the copyright tab (renderPieWidget's default), so
    // it is the only tab converged eagerly.
    'copyright_dist',
    signal,
  );
  // The rest only warm piestats for the next open (top/recent posts,
  // milestones, level history render from their own widgets; the tag cloud
  // widget refreshes on tab switch).
  scheduleRevalidateAll(revalidators.other);
  // Changed posts since the last catch-up, then the local pies (T-407).
  // On this open's manager: the rows it changes must drop that
  // manager's scan of them (T-501), which the pies here read.
  scheduleChangeCatchUp(open.dataManager, user, open.resources);
  // After a sync: other users' stale rows, now that this is painted.
  if (syncJustRan) {
    scheduleStaleCleanup(open.dataManager, user);
  }
}

/**
 * Other users' stale rows (`cleanupStaleData`) after a sync, once its
 * dashboard is painted (T-503). Inside the sync it held the dashboard back
 * while it deleted, seconds for a large user.
 */
function scheduleStaleCleanup(
  dataManager: AnalyticsDataManager,
  user: TargetUser,
): void {
  if (!user.id) return;
  const currentId = user.id;
  setTimeout(() => {
    void dataManager.cleanupStaleData(currentId);
  }, 0);
}

/**
 * Like scheduleRevalidateAll but for pie-relevant distributions. Each entry is
 * `[cacheKey, starter]`; when a starter resolves with data that differs from
 * what was painted (non-null), it dispatches DanbooruInsights:DataUpdated so
 * the open pie live-patches that tab's proportions/counts/thumbs — no reopen
 * needed (audit R2 follow-up). `null` (unchanged) or an absent starter (cache
 * within TTL) dispatch nothing, so a fresh open costs no repaint.
 *
 * Only the visible tab (`priorityCacheKey`) revalidates on open. Most of the
 * eleven heavy distributions fetch N per-tag counts each on the shared
 * limiter, so firing them all on every post-sync open floods the queue (~250
 * calls for a 46k-post user) to converge tabs the user may never open.
 * Instead each non-priority starter is registered *lazily*: the pie dispatches
 * `PieTabActivated` on a tab switch and we revalidate that tab then — once,
 * with its "Updating…" badge. A tab that is never viewed never revalidates.
 * The lazy listener lives as long as the dashboard (`signal`).
 *
 * Exported for the eager/lazy split's regression tests.
 */
export function schedulePieRevalidate(
  entries: Array<[string, (() => Promise<unknown>) | undefined]>,
  priorityCacheKey: string,
  signal: AbortSignal,
): void {
  const fire = (cacheKey: string, starter: () => Promise<unknown>) => {
    // Announce refresh start/end so the pie can show an "Updating…" badge on
    // the current tab (a briefly-stale cached count then reads as pending, not
    // final). Fires regardless of whether the data actually changed.
    const setRefreshing = (active: boolean) =>
      window.dispatchEvent(
        new CustomEvent('DanbooruInsights:PieTabRefreshing', {
          detail: {contentType: cacheKey, active},
        }),
      );
    setRefreshing(true);
    return starter()
      .then(fresh => {
        // Starter resolves with fresh data only when it differs from what
        // was painted; null means unchanged → nothing to repaint.
        if (fresh === null) return;
        window.dispatchEvent(
          new CustomEvent('DanbooruInsights:DataUpdated', {
            detail: {contentType: cacheKey, data: fresh},
          }),
        );
      })
      .catch((e: unknown) => {
        log.warn(`Pie revalidate failed for ${cacheKey}`, {error: e});
      })
      .finally(() => setRefreshing(false));
  };

  // Register the non-priority starters as lazy: fired once, when the pie
  // reports the user switched to that tab. `undefined` starters (cache within
  // TTL, nothing to do) are skipped so switching to an already-fresh tab is a
  // no-op.
  const pending = new Map<string, () => Promise<unknown>>();
  for (const [cacheKey, starter] of entries) {
    if (!starter || cacheKey === priorityCacheKey) continue;
    pending.set(cacheKey, starter);
  }
  const listener = (e: Event) => {
    const detail = (e as CustomEvent).detail as
      | {contentType?: string}
      | undefined;
    const cacheKey = detail?.contentType;
    if (!cacheKey) return;
    const starter = pending.get(cacheKey);
    if (!starter) return; // already fired, or was within TTL — nothing to do
    pending.delete(cacheKey);
    void fire(cacheKey, starter);
  };
  // Goes with the dashboard: the next open's pie has its own starters.
  window.addEventListener('DanbooruInsights:PieTabActivated', listener, {
    signal,
  });

  // Fire only the *visible* tab's revalidate on open. The pie shows one tab at
  // a time; converging just the tab the user is looking at (default: copyright)
  // keeps the post-paint burst to that one distribution instead of all of them.
  setTimeout(() => {
    const priority = entries.find(
      ([k, s]) => k === priorityCacheKey && s !== undefined,
    );
    if (priority && priority[1]) void fire(priority[0], priority[1]);
  }, 0);
}
