/**
 * What a user dashboard widget is given, and what it declares it reads
 * (`needs`, the open's resources it reads with `ctx.resource`).
 */
import type {AnalyticsDataManager} from '../../../core/analytics-data-manager';
import type {TargetUser} from '../../../types';
import type {TagColors} from './tag-colors';
import type {WidgetContextBase, WidgetDef} from '../../dashboard-widget';
import type {UserResourceKey, UserResources} from '../../user-analytics-data';

/**
 * The fields backfill of one dashboard open. The first `run` starts
 * it; later calls join the same run, and each `onProgress` hears every
 * progress report from then on. The scatter plot shows the progress when it
 * is drawn; the dashboard runs it either way.
 */
export interface DashboardBackfill {
  run(onProgress?: (current: number, total: number) => void): Promise<void>;
  /** True once `run` has been called. */
  readonly started: boolean;
  /**
   * Hears the run without starting it: `onProgress` each progress report,
   * `onDone` once it has ended well, `onFailed` once it has stopped short
   * (when it had already ended, the one that applies at once). Stops listening when `signal`
   * aborts.
   */
  watch(
    onProgress: (current: number, total: number) => void,
    onDone: () => void,
    signal?: AbortSignal,
    onFailed?: () => void,
  ): void;
}

export function createDashboardBackfill(
  start: (
    onProgress: (current: number, total: number) => void,
  ) => Promise<void>,
): DashboardBackfill {
  let running: Promise<void> | null = null;
  let ended = false;
  let failed = false;
  const listeners = new Set<(current: number, total: number) => void>();
  const doneListeners = new Set<() => void>();
  const failedListeners = new Set<() => void>();
  return {
    run(onProgress) {
      if (onProgress) listeners.add(onProgress);
      if (!running) {
        running = start((current, total) => {
          for (const fn of listeners) fn(current, total);
        });
        running.then(
          () => {
            ended = true;
            for (const fn of doneListeners) fn();
          },
          () => {
            ended = true;
            failed = true;
            for (const fn of failedListeners) fn();
          },
        );
      }
      return running;
    },
    get started() {
      return running !== null;
    },
    watch(onProgress, onDone, signal, onFailed) {
      if (signal?.aborted) return;
      if (ended) {
        // A widget shown after the run ended (switched on in the layout
        // editor meanwhile) still hears how: the open's resources were
        // loaded before the run, so what it read may be the old state.
        if (failed) onFailed?.();
        else onDone();
        return;
      }
      listeners.add(onProgress);
      doneListeners.add(onDone);
      if (onFailed) failedListeners.add(onFailed);
      signal?.addEventListener('abort', () => {
        listeners.delete(onProgress);
        doneListeners.delete(onDone);
        if (onFailed) failedListeners.delete(onFailed);
      });
    },
  };
}

export interface UserWidgetContext extends WidgetContextBase {
  /** The account the dashboard shows. */
  readonly user: TargetUser;
  /**
   * One of this open's resources. A widget reads only those it names in
   * `needs`: the dashboard loads them before it mounts the widget, and a
   * resource it did not name throws here.
   */
  resource<K extends UserResourceKey>(key: K): UserResources[K];
  /**
   * This open's manager: it holds the one scan of the rows, which
   * the catch-up and a backfill drop when they change them.
   */
  readonly dataManager: AnalyticsDataManager;
  /** Whether NSFW content is shown, now. */
  nsfwEnabled(): boolean;
  /** This open's tag colours: a chart of tags asks here for its own. */
  readonly tagColors: TagColors;
  /** Null when the rows need no backfill. */
  readonly backfill: DashboardBackfill | null;
}

export interface UserWidgetDef extends WidgetDef<UserWidgetContext> {
  /** The resources `mount` reads, loaded before the dashboard draws. */
  readonly needs: readonly UserResourceKey[];
  /** What the widget shows, in a sentence or two (the layout editor's card). */
  readonly description: string;
  /**
   * An example of the widget, per dashboard theme: a WebP data URL inlined
   * at build time (Danbooru's CSP allows `data:` images, not other hosts).
   * Made by `npm run previews:update` from the populated e2e harness.
   */
  readonly preview: {readonly light: string; readonly dark: string};
}
