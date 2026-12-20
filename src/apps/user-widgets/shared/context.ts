/**
 * What a user dashboard widget is given (v10 stage 1).
 *
 * Stage 2 replaces `data`, the one block `fetchDashboardData` returns, with
 * named resources a widget asks for; until then every widget reads its part
 * of it.
 */
import type {AnalyticsDataManager} from '../../../core/analytics-data-manager';
import type {Database} from '../../../core/database';
import type {TargetUser} from '../../../types';
import type {WidgetContextBase, WidgetDef} from '../../dashboard-widget';
import type {DashboardData} from '../../user-analytics-data';

/**
 * The fields backfill (T-403) of one dashboard open. The first `run` starts
 * it; later calls join the same run, and each `onProgress` hears every
 * progress report from then on. The scatter plot shows the progress when it
 * is drawn; the dashboard runs it either way.
 */
export interface DashboardBackfill {
  run(onProgress?: (current: number, total: number) => void): Promise<void>;
  /** True once `run` has been called. */
  readonly started: boolean;
}

export function createDashboardBackfill(
  start: (
    onProgress: (current: number, total: number) => void,
  ) => Promise<void>,
): DashboardBackfill {
  let running: Promise<void> | null = null;
  const listeners = new Set<(current: number, total: number) => void>();
  return {
    run(onProgress) {
      if (onProgress) listeners.add(onProgress);
      if (!running) {
        running = start((current, total) => {
          for (const fn of listeners) fn(current, total);
        });
      }
      return running;
    },
    get started() {
      return running !== null;
    },
  };
}

export interface UserWidgetContext extends WidgetContextBase {
  /** The account the dashboard shows. */
  readonly user: TargetUser;
  /** This open's data (stage 2: resources). */
  readonly data: DashboardData;
  /**
   * This open's manager: it holds the one scan of the rows (T-501), which
   * the catch-up and a backfill drop when they change them.
   */
  readonly dataManager: AnalyticsDataManager;
  readonly db: Database;
  /** Whether NSFW content is shown, now. */
  nsfwEnabled(): boolean;
  /** Null when the rows need no backfill. */
  readonly backfill: DashboardBackfill | null;
}

export type UserWidgetDef = WidgetDef<UserWidgetContext>;
