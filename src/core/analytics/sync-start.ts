import {readSyncMeta} from '../sync-meta';
import type {ApiItem} from '../data-manager';
import {perfLogger} from '../perf-logger';
import {createLogger} from '../logger';
import type {TargetUser} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * Where a sync starts: the user's first post, or where the last sync ended.
 */

const log = createLogger('Analytics');

/**
 * `YYYY-MM-DD` of the day before `joinDate` (UTC), or null without a valid
 * date: the lower bound of the first-post lookup (T-508). A day's margin
 * covers the viewer's time zone, in which Danbooru reads a bare date.
 */
function dayBeforeJoin(joinDate: Date | undefined): string | null {
  const t = joinDate?.getTime();
  if (t === undefined || Number.isNaN(t)) return null;
  return new Date(t - 86_400_000).toISOString().slice(0, 10);
}

/** The id the sync's search starts after: the resume's, or {@link findFirstPostAnchor}'s. */
export function syncAnchor(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  startId: number,
): Promise<number> {
  return startId === 0
    ? manager.findFirstPostAnchor(userInfo)
    : Promise.resolve(startId);
}

/**
 * Where a sync from the start begins: one below the user's first post,
 * or 0 (T-508). `user:X order:id id:>0` makes Danbooru walk the primary
 * key from id 0 until the user's posts begin; for an account whose
 * uploads start millions of ids in, its first pages took 7–8 s logged in
 * and failed the 3 s logged-out limit with a 500 (browser check,
 * 2026-11-16: 3.4 s and a 500 against 0.35–0.66 s for the same posts
 * found by date or by `id:>` the first one). The first post is found with
 * `date:>=` the day before the join date, and trusted only when a count
 * finds none of the user's posts below it: a join date scraped wrong
 * (the profile scrape falls back to "now") would otherwise skip the older
 * posts. Any doubt or failure gives 0, the old search.
 */
export async function findFirstPostAnchor(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<number> {
  const since = dayBeforeJoin(userInfo.joinDate);
  if (!since || !userInfo.name) return 0;
  const name = userInfo.name.replace(/ /g, '_');
  try {
    const params = new URLSearchParams({
      tags: `user:${name} order:id date:>=${since}`,
      limit: '1',
      only: 'id',
    });
    const resp = await manager.rateLimiter.fetch(
      `/posts.json?${params.toString()}`,
    );
    if (!resp.ok) return 0;
    const body: unknown = await resp.json();
    const firstId = Array.isArray(body)
      ? (body[0] as {id?: unknown} | undefined)?.id
      : undefined;
    if (typeof firstId !== 'number' || firstId < 1) return 0;
    const below = await manager.fetchRemoteCount(`user:${name} id:<${firstId}`);
    if (below !== 0) {
      log.warn('Posts before the first one found; syncing from id 0', {
        firstId,
        below,
      });
      return 0;
    }
    return firstId - 1;
  } catch (e: unknown) {
    log.debug('First post lookup failed; syncing from id 0', {error: e});
    return 0;
  }
}

/**
 * Find the resume cutoff for this user's posts and seed `currentNo` so
 * the worker's `no: ++currentNo` assignment continues from where the
 * last sync left off.
 *
 * Strategy: 1-month overlap. Walk backwards from the newest post until
 * we cross the `newest - 30 days` cutoff; that post's id is `startId`.
 * Re-syncing the trailing month catches metadata updates (score/tags)
 * without re-fetching everything.
 *
 * Fresh sync (no history): startId = 0, currentNo = 0, full pull.
 * Resume sync (startId > 0): currentNo = "count of this user's posts
 * with id ≤ startId", which keeps the sequential post numbers monotonic.
 *
 * Rows whose numbering has a gap ({@link rowNumberingIntact} false) sync
 * from the start instead (T-404): a resume re-fetches only the last
 * month and can never fill an older hole, so "Data Synchronization
 * Required" came back after every resume.
 *
 * Note: the original code had an unreachable `if (startId === 0 &&
 * total > 0 && currentNo >= total) return` early-return guard —
 * currentNo only becomes positive when startId > 0, so the guard
 * literally never fires. T-25 dropped it.
 */
export async function calculateResumeStartId(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<{startId: number; currentNo: number; fresh: boolean}> {
  perfLogger.start('dbi:db:sync:full:resumeCheck');
  const newestArr = await manager.db.posts
    .where('uploader_id')
    .equals(uploaderId)
    .reverse()
    .limit(1)
    .toArray();
  let startId = 0;
  // A catch-up that ran past the page limit (T-407) left changes the rows
  // cannot get any other way: start over too.
  const meta =
    newestArr.length > 0
      ? await readSyncMeta(manager.db, uploaderId)
      : undefined;
  const overflowed = meta?.needsFullSync === true;
  const intact =
    newestArr.length === 0 ||
    (!overflowed &&
      !meta?.renumbering &&
      (await manager.rowNumberingIntact(uploaderId)));
  if (!intact) {
    log.warn('Syncing from the start', {
      uploaderId,
      reason: overflowed ? 'catch-up overflow' : 'numbering gap',
    });
  }

  if (newestArr.length > 0 && intact) {
    const newest = newestArr[0];
    const newestDate = new Date(newest.created_at);
    const cutOffDate = new Date(newestDate);
    cutOffDate.setMonth(cutOffDate.getMonth() - 1);

    // Find the first post that is OLDER than cutOffDate. .until() stops
    // iteration immediately after the first match.
    let cutOffFound = false;
    await manager.db.posts
      .where('uploader_id')
      .equals(uploaderId)
      .reverse()
      .until(() => cutOffFound)
      .each((p: ApiItem) => {
        if (new Date(p['created_at']) < cutOffDate) {
          startId = p['id'];
          cutOffFound = true;
        }
      });

    // Fallback: if history is shorter than 1 month, startId stays 0
    // (Full Sync).
  }

  let currentNo = 0;
  if (startId > 0) {
    // This user's posts at or below startId, counted from the index's
    // primary keys (T-502): a `.filter()` here read every row of the
    // user only to look at its id (about 1 s for 50k rows).
    const ids = await manager.db.posts
      .where('uploader_id')
      .equals(uploaderId)
      .primaryKeys();
    for (const id of ids) if (id <= startId) currentNo++;
  }
  perfLogger.end('dbi:db:sync:full:resumeCheck', {
    startId,
    initialCurrentNo: currentNo,
    hasHistory: newestArr.length > 0,
    intact,
  });
  return {startId, currentNo, fresh: newestArr.length === 0};
}
