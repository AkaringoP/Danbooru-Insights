import {createLogger} from '../logger';
import type {TargetUser} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * How many posts a user has on Danbooru.
 */

const log = createLogger('Analytics');

/**
 * How long `getTotalPostCount` reuses an in-flight/just-resolved lookup.
 * Sized to span one report click's fan-out (pre-check → sync → header →
 * distributions), not to act as a cache — see getTotalPostCount.
 */
const TOTAL_COUNT_MEMO_MS = 30_000;

/**
 * helper to get robust total count.
 *
 * One report click fans this out several times — the pre-check, the sync's
 * own total, the header status, and the three distributions that size their
 * candidate pool by it — and `fetchRemoteCount` has no cache, so each was a
 * fresh 400-900ms count query (audit L-3). The in-flight promise is memoised
 * per user for a short window so a single click's cascade collapses onto one
 * request. The window is deliberately much shorter than the count-cache TTL:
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
  // A failed lookup must not be remembered — the next caller should retry
  // rather than inherit a 0 that means "unknown".
  void pending.then(
    value => {
      if (!value) manager.totalCountMemo.delete(memoKey);
    },
    () => manager.totalCountMemo.delete(memoKey),
  );
  return pending;
}

/** Uncached body of {@link getTotalPostCount} — three fallbacks in order. */
async function fetchTotalPostCount(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<number> {
  try {
    // Method A: Exact Search Count (API)
    const normalizedName = userInfo.name.replace(/ /g, '_');
    return await manager.fetchRemoteCount(`user:${normalizedName}`);
  } catch (e: unknown) {
    log.warn('Counts API failed', {error: e});
  }

  // Method B: Profile API Fallback
  try {
    const profileUrl = `/users/${userInfo.id}.json`;
    const profile = await manager.rateLimiter
      .fetch(profileUrl)
      .then(r => r.json());
    if (profile && typeof profile.post_upload_count === 'number') {
      return profile.post_upload_count;
    }
  } catch (_e2: unknown) {
    log.debug('Failed to fetch user profile', {error: _e2});
  }

  // Method C: DOM Fallback
  try {
    const parsed = manager.parseUploadCountFromDom();
    // A malformed/absent count parses to NaN; every comparison against
    // NaN is false, which would put callers in a re-sync-on-every-click
    // loop. Fall through to the "could not determine" return instead.
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  } catch (_e3: unknown) {
    log.debug('Failed to parse DOM stats', {error: _e3});
  }

  return 0; // Failed
}

/**
 * Reads the "Uploads" count out of the profile page's statistics table
 * (rendered inside our `#danbooru-grass-wrapper`). Matches on the row's
 * label text rather than a fixed row index — a positional selector
 * silently reads a different row (e.g. "Deleted Uploads") if Danbooru
 * reorders the table — and falls back to the previous positional selector
 * if no labeled row is found, so currently-working pages don't regress.
 * @return {number} Parsed count, or NaN if none could be determined.
 */
export function parseUploadCountFromDom(): number {
  const rows = document.querySelectorAll('#danbooru-grass-wrapper table tr');
  for (const row of rows) {
    const labelCell = row.querySelector('th') ?? row.querySelector('td');
    const label = (labelCell?.textContent ?? '').trim().toLowerCase();
    // Exact match only: the same table carries "Upload Limit" and
    // "Deleted Uploads" rows, and a substring test would happily read the
    // account's upload allowance as its total post count. No match at all
    // → the positional fallback below.
    if (label !== 'uploads') continue;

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
