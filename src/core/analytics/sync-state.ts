import type {SyncProgress} from '../../types';

/**
 * The one sync a tab runs at a time: whether one is under way, how far it
 * has come, and who is told of it. `AnalyticsDataManager.isGlobalSyncing`
 * and its neighbours read and write this.
 */
export const syncState: {
  running: boolean;
  progress: SyncProgress;
  onProgress:
    | ((current: number, total: number, message?: string) => void)
    | null;
} = {
  running: false,
  progress: {current: 0, total: 0, message: ''},
  onProgress: null,
};
