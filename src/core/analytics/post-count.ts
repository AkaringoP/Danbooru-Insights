/**
 * How many posts a user has on Danbooru.
 */
import {createLogger} from '../logger';
import {patchSyncMeta, readSyncMeta} from '../sync-meta';
import type {TargetUser} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/**
 * How long `getTotalPostCount` reuses an in-flight/just-resolved lookup.
 * Sized to span one report click's fan-out (pre-check → sync → header →
 * distributions), not to act as a cache: see getTotalPostCount.
 */
const TOTAL_COUNT_MEMO_MS = 30_000;

/**
 * helper to get robust total count.
 *
 * One report click fans this out several times (the pre-check, the sync's
 * own total, the header status, and the three distributions that size
 * their candidate pool by it) and `fetchRemoteCount` has no cache, so
 * each would be a fresh 400-900ms count query. The in-flight promise is
 * memoised per user for a short window so a single click's cascade
 * collapses onto one request. The window is deliberately much shorter than
 * the count-cache TTL:
 * this is a de-duplicator for one interaction, not a cache, so a post
 * uploaded a minute ago still shows up.
 *
 * @param {Object} userInfo The user's info object.
 * @return {Promise<number>}
 */
export async function getTotalPostCount(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<number> {
  if (!userInfo.name) return 0;

  // `||`, not `??`: an absent id is sometimes '' rather than undefined (the
  // grass renderer synthesises that for its legacy string user form), and
  // '' would key every such user onto the same memo entry.
  const memoKey = userInfo.id || userInfo.name;
  const memo = manager.totalCountMemo.get(memoKey);
  if (memo && Date.now() - memo.at < TOTAL_COUNT_MEMO_MS) {
    return memo.promise;
  }

  const pending = fetchTotalPostCount(manager, userInfo);
  manager.totalCountMemo.set(memoKey, {at: Date.now(), promise: pending});
  // A failed lookup must not be remembered: the next caller should retry
  // rather than inherit a 0 that means "unknown".
  void pending.then(
    value => {
      if (!value) manager.totalCountMemo.delete(memoKey);
    },
    () => manager.totalCountMemo.delete(memoKey),
  );
  return pending;
}

/**
 * Uncached body of {@link getTotalPostCount}: the larger of the search's
 * count and the profile's counter.
 *
 * Danbooru keeps the count of `user:X` for five minutes
 * (`PostQuery#cached_count`), so for that long after an upload it is the
 * number from before; the profile's "Posts" is the account's own counter
 * (`post_upload_count`, moved with every post) and has the upload at once.
 * From the count alone, the status line would say "Synced: N / N" with
 * the old N under a profile showing the new one, and a sync would end on
 * the old number.
 *
 * The counter is trusted for what it adds, not for where it stands: what
 * it said above the rows of a sync that completed is taken off
 * ({@link noteProfileCount}), since an account whose counter runs ahead of
 * its posts would otherwise be asked to sync at every click. A count nearer
 * to the counter than that says the error is smaller, and it is kept so:
 * what was taken for one by mistake lasts no longer than the count's five
 * minutes.
 */
async function fetchTotalPostCount(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<number> {
  const [counted, profile] = await Promise.all([
    countedPosts(manager, userInfo),
    profilePosts(manager, userInfo),
  ]);
  if (profile === null) return counted ?? 0;
  const uploaderId = parseInt(userInfo.id ?? '0');
  const meta = uploaderId
    ? await readSyncMeta(manager.db, uploaderId)
    : undefined;
  const over = meta?.profileCountOver ?? 0;
  if (counted === null) return Math.max(0, profile.count - over);
  const seen = Math.max(0, profile.count - counted);
  if (profile.current && seen < over) {
    await keepProfileCountOver(manager, uploaderId, seen);
  }
  return Math.max(counted, profile.count - over);
}

/** Keeps how far the counter stands above the posts; whether that is new. */
function keepProfileCountOver(
  manager: AnalyticsDataManager,
  uploaderId: number,
  over: number,
): Promise<boolean> {
  return patchSyncMeta(manager.db, uploaderId, current =>
    (current?.profileCountOver ?? 0) === over
      ? null
      : {profileCountOver: over || undefined},
  );
}

/** The search's count of the user's posts, null when it cannot be had. */
async function countedPosts(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<number | null> {
  try {
    const normalizedName = userInfo.name.replace(/ /g, '_');
    return await manager.fetchRemoteCount(`user:${normalizedName}`);
  } catch (e: unknown) {
    log.warn('Counts API failed', {error: e});
    return null;
  }
}

/** The account's own counter, as Danbooru gives it now; null when not. */
async function profileCounter(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<number | null> {
  if (!userInfo.id) return null;
  try {
    const profile = await manager.rateLimiter
      .fetch(`/users/${userInfo.id}.json?only=post_upload_count`)
      .then(r => (r.ok ? r.json() : null));
    const count: unknown = profile?.post_upload_count;
    return typeof count === 'number' ? count : null;
  } catch (e: unknown) {
    log.debug('Failed to fetch user profile', {error: e});
    return null;
  }
}

/**
 * The counter, or the number the profile page was drawn with when Danbooru
 * does not answer (as old as the page, which is why it comes second).
 */
async function profilePosts(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<{count: number; current: boolean} | null> {
  const counter = await profileCounter(manager, userInfo);
  if (counter !== null) return {count: counter, current: true};
  try {
    // A malformed/absent count parses to NaN; every comparison against
    // NaN is false, which would put callers in a re-sync-on-every-click
    // loop.
    const parsed = manager.parseUploadCountFromDom();
    return Number.isFinite(parsed) ? {count: parsed, current: false} : null;
  } catch (e: unknown) {
    log.debug('Failed to parse DOM stats', {error: e});
    return null;
  }
}

/** The most uploads after the newest row that one request lists. */
const NEWER_UPLOADS_LIMIT = 200;

/**
 * How many posts the user has after the newest row, asked of the posts
 * themselves (no cache stands before them); null when it cannot be told.
 */
async function uploadsAfterRows(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  uploaderId: number,
): Promise<number | null> {
  const last = await manager.db.posts
    .where('[uploader_id+no]')
    .between([uploaderId, -Infinity], [uploaderId, Infinity])
    .last();
  if (!last) return 0;
  const params = new URLSearchParams({
    tags: `user:${userInfo.name.replace(/ /g, '_')} id:>${last.id}`,
    limit: String(NEWER_UPLOADS_LIMIT),
    only: 'id',
  });
  try {
    const resp = await manager.rateLimiter.fetch(`/posts.json?${params}`);
    const page: unknown = resp.ok ? await resp.json() : null;
    if (!Array.isArray(page) || page.length >= NEWER_UPLOADS_LIMIT) return null;
    return page.length;
  } catch (e: unknown) {
    log.debug('Could not list the uploads after the rows', {error: e});
    return null;
  }
}

/**
 * After a sync that completed: the rows are the user's posts as Danbooru
 * lists them, so what the profile's counter says above them is the
 * counter's own error (Danbooru has a page to recount an account's
 * counters, which is how such an error is known to happen), but for the
 * posts uploaded since the sync read its last page: those are asked for
 * and left out. The error is kept in `sync_meta` and taken off the counter
 * from then on; when the new posts cannot be told, nothing is learnt.
 */
export async function noteProfileCount(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  uploaderId: number,
): Promise<void> {
  const counter = await profileCounter(manager, userInfo);
  if (counter === null) return;
  const ahead = counter - (await manager.rowCount(uploaderId));
  const newer =
    ahead > 0 ? await uploadsAfterRows(manager, userInfo, uploaderId) : 0;
  if (newer === null) return;
  const over = Math.max(0, ahead - newer);
  const changed = await keepProfileCountOver(manager, uploaderId, over);
  // Behind a new upload too, the total read before the sync is not the last.
  if (changed || newer > 0) {
    manager.totalCountMemo.delete(userInfo.id || userInfo.name);
  }
  if (changed && over) {
    log.info('Profile counter above the synced posts', {over});
  }
}

/**
 * Reads the upload count out of the profile page's statistics table
 * (rendered inside our `#danbooru-grass-wrapper`): the row "Posts", which
 * Danbooru called "Uploads" before. Matches on the row's
 * label text rather than a fixed row index (a positional selector
 * silently reads a different row, e.g. "Deleted Uploads", if Danbooru
 * reorders the table) and falls back to the positional selector
 * if no labeled row is found, so currently-working pages don't regress.
 * @return {number} Parsed count, or NaN if none could be determined.
 */
export function parseUploadCountFromDom(): number {
  const rows = document.querySelectorAll('#danbooru-grass-wrapper table tr');
  for (const row of rows) {
    const labelCell = row.querySelector('th') ?? row.querySelector('td');
    const label = (labelCell?.textContent ?? '').trim().toLowerCase();
    // Exact match only: the same table carries "Post Limit" and "Deleted
    // Posts" rows ("Upload Limit", "Deleted Uploads" before), and a
    // substring test would happily read the account's upload allowance as
    // its total post count. No match at all → the positional fallback
    // below, which is right only on the viewer's own profile (the Email
    // row makes "Posts" the sixth).
    if (label !== 'posts' && label !== 'uploads') continue;

    const cells = row.querySelectorAll('td');
    const valueCell = cells[cells.length - 1] ?? row.querySelector('td');
    // The count is normally a link (to /posts?tags=user:<name>), but a
    // plain-text cell is still worth parsing before giving up.
    const valueText = (valueCell?.querySelector('a') ?? valueCell)?.textContent;
    return parseInt((valueText ?? '').replace(/,/g, ''), 10);
  }

  const statsLink = document.querySelector(
    '#danbooru-grass-wrapper > div:nth-child(1) > table > tbody > tr:nth-child(6) > td > a:nth-child(1)',
  );
  return statsLink
    ? parseInt((statsLink.textContent ?? '').replace(/,/g, ''), 10)
    : NaN;
}
