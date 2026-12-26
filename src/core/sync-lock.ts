/**
 * One sync of a user's posts at a time, across the browser's tabs (Web
 * Locks, `navigator.locks`). A page's own flag says nothing about the other
 * tabs: two of them syncing one account write each other's numbering over,
 * and a Quick Sync clears the rows another tab is filling. The lock goes
 * with its tab, so it also tells a sync under way from one that was cut off
 * (`sync_meta.syncStartedAt` still set, nobody holding the lock).
 *
 * Where the browser has no Web Locks, a job runs without one, as before. So
 * it does in Firefox's sandbox (page-context.ts), whose Web Locks refuse
 * every callback of a script's: 'Permission denied to access property "then"'
 * (Firefox 162).
 */
import {isSandboxed} from '../page-context';
import {createLogger} from './logger';

const log = createLogger('SyncLock');

/** What a lock guards: a sync, or the update of the stored rows' fields. */
type SyncJob = 'sync' | 'backfill';

function lockName(job: SyncJob, uploaderId: number): string {
  return `di-${job}-${uploaderId}`;
}

function lockManager(): LockManager | null {
  if (typeof navigator === 'undefined' || isSandboxed()) return null;
  return navigator.locks ?? null;
}

/**
 * Runs `job` holding the user's lock. `held: false` when another tab has it
 * and `wait` is not set: nothing ran. With `wait`, it runs once the other
 * tab is done.
 */
export async function withSyncLock<T>(
  job: SyncJob,
  uploaderId: number,
  run: () => Promise<T>,
  {wait = false}: {wait?: boolean} = {},
): Promise<{held: true; value: T} | {held: false}> {
  const locks = lockManager();
  if (!locks) return {held: true, value: await run()};
  return locks.request(
    lockName(job, uploaderId),
    {ifAvailable: !wait},
    async lock => {
      if (!lock) return {held: false as const};
      return {held: true as const, value: await run()};
    },
  );
}

/** Whether some tab, this one included, is syncing the user now. */
export async function syncLockHeld(uploaderId: number): Promise<boolean> {
  const locks = lockManager();
  if (!locks) return false;
  try {
    const {held} = await locks.query();
    const name = lockName('sync', uploaderId);
    return (held ?? []).some(l => l.name === name);
  } catch (e) {
    log.debug('Could not ask for the sync lock', {error: e});
    return false;
  }
}
