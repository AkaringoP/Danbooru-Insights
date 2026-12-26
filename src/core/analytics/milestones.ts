import {createLogger} from '../logger';
import {ordinal} from '../../utils';
import type {TargetUser, PostRecord, DanbooruPost} from '../../types';
import type {MilestoneEntry} from './types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The upload milestones: which ones there are, the posts at them, and the next.
 */

const log = createLogger('Analytics');

/**
 * Builds the milestone target sequence (numeric values only) for a given
 * total post count and step mode. Used by both `getMilestones` (to look up
 * cached posts at those target positions) and `getNextMilestone` (to find
 * the smallest target above the current total). Pure / no DB access.
 */
// T-26 baseline: complexity 24. Step modes auto/repdigit/N + spacing
// tables + total-magnitude branches. Stable, well-tested.
// eslint-disable-next-line complexity
export function buildMilestoneTargets(
  total: number,
  customStep: 'auto' | 'repdigit' | number,
): number[] {
  const targets: number[] = [];

  if (customStep === 'repdigit') {
    // Repdigit milestones: 111, 222, ..., 999, 1111, ..., 9999, 11111, ...
    targets.push(1);
    if (total >= 11) targets.push(11);
    for (let digits = 3; digits <= 6; digits++) {
      for (let d = 1; d <= 9; d++) {
        const num = parseInt(String(d).repeat(digits));
        if (num <= total) targets.push(num);
      }
    }
  } else if (customStep !== 'auto' && typeof customStep === 'number') {
    const step = customStep as number;
    targets.push(1);
    for (let i = step; i <= total; i += step) {
      targets.push(i);
    }
  } else {
    // Case 1: Small (< 1,500) -> 1, 100, 200...
    if (total < 1500) {
      targets.push(1);
      for (let i = 100; i <= total; i += 100) {
        targets.push(i);
      }
    }
    // Case 2: Medium (1,500 ~ 10,000) -> 1, 100, 500, 1000, 1500, 2000...
    else if (total <= 10000) {
      targets.push(1);
      if (total >= 100) targets.push(100);
      for (let i = 500; i <= total; i += 500) {
        targets.push(i);
      }
    }
    // Case 4: Huge (> 100,000) -> 1, 100, 1000, 5000, 10000, ... (Step 5000)
    else if (total > 100000) {
      targets.push(1);
      if (total >= 100) targets.push(100);
      if (total >= 1000) targets.push(1000);
      for (let i = 5000; i <= total; i += 5000) {
        targets.push(i);
      }
    }
    // Case 3: Very Large (> 50,000) -> 1, 100, 1000, 2500, 5000, ... (Step 2500)
    else if (total > 50000) {
      targets.push(1);
      if (total >= 100) targets.push(100);
      if (total >= 1000) targets.push(1000);
      for (let i = 2500; i <= total; i += 2500) {
        targets.push(i);
      }
    }
    // Case 2: Large (> 10,000) -> 1, 100, 1000, 2000...
    else {
      targets.push(1);
      if (total >= 100) targets.push(100);
      for (let i = 1000; i <= total; i += 1000) {
        targets.push(i);
      }
    }
  }

  return [...new Set(targets)].sort((a, b) => a - b);
}

/**
 * Computes the next (un-reached) milestone target above `total`. Used by
 * the placeholder card at the end of the milestones grid. Returns null if
 * the mode genuinely has no next value (it shouldn't, but kept defensive).
 */
// T-26 baseline: complexity 16. Mirrors buildMilestoneTargets' branching
// for the "what comes after `total`" question.
// eslint-disable-next-line complexity
export function getNextMilestone(
  total: number,
  customStep: 'auto' | 'repdigit' | number,
): number | null {
  if (customStep === 'repdigit') {
    // Repdigits below 11: 1 → 11 → 111 → 222 → ... → 999 → 1111 → ...
    if (total < 1) return 1;
    if (total < 11) return 11;
    for (let digits = 3; digits <= 7; digits++) {
      for (let d = 1; d <= 9; d++) {
        const num = parseInt(String(d).repeat(digits));
        if (num > total) return num;
      }
    }
    return null;
  }

  if (customStep !== 'auto' && typeof customStep === 'number') {
    const step = customStep;
    if (total < 1) return 1;
    // Next multiple of step strictly greater than total
    return Math.floor(total / step) * step + step;
  }

  // Auto mode — pick the step the same way buildMilestoneTargets would
  // for the *next* count and find the smallest milestone > total.
  if (total < 1) return 1;
  if (total < 100) return 100;
  let step: number;
  if (total < 1500) step = 100;
  else if (total <= 10000) step = 500;
  else if (total <= 50000) step = 1000;
  else if (total <= 100000) step = 2500;
  else step = 5000;
  return Math.floor(total / step) * step + step;
}

/**
 * Fetches milestone rows' thumbnails (`media_asset[variants]` and the
 * preview), 100 ids a request, and stores them on the rows — `variants`
 * an empty list for an id Danbooru answered without them or not at all,
 * so the row is not asked again (T-506). A failed request stores nothing.
 */
async function lookUpMilestoneThumbnails(
  manager: AnalyticsDataManager,
  ids: number[],
  rows: PostRecord[],
): Promise<void> {
  const chunkSize = 100;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const url = `${manager.baseUrl}/posts.json?tags=id:${chunk.join(',')}&limit=${chunkSize}&only=id,media_asset[variants],rating,preview_file_url`;
    const res = await manager.rateLimiter.fetch(url);
    if (!res.ok) continue;
    const fetched: DanbooruPost[] = await res.json();
    const byId = new Map(fetched.map(p => [p.id, p]));
    for (const id of chunk) {
      const local = rows.find(r => r.id === id);
      if (!local) continue;
      const item = byId.get(id);
      const patch: Partial<PostRecord> = {
        variants: item?.media_asset?.variants ?? [],
        preview_file_url: item?.preview_file_url,
        rating: item?.rating ?? local.rating,
      };
      Object.assign(local, patch);
      manager.db.posts
        .update(id, patch)
        .catch((e: unknown) =>
          log.error('Failed to update post in DB', {postId: id, error: e}),
        );
    }
  }
}

/**
 * Retrieves milestone posts (e.g., 1st, 100th, 1000th) based on local sequence.
 * Automatically adjusts step size based on total post count if 'auto' is selected.
 * @param {!Object} userInfo The user's information object.
 * @param {boolean=} isNsfwEnabled Whether to fetch thumbnails for all posts regardless of rating.
 * @param {(string|number)=} customStep Step interval ('auto', 'repdigit' or a number).
 * @param {boolean=} forceRefresh Whether to bypass the milestone cache.
 * @return {Promise<!Array<MilestoneEntry>>} List of milestone posts.
 */
export async function getMilestones(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  isNsfwEnabled: boolean,
  customStep: 'auto' | 'repdigit' | number,
  forceRefresh: boolean,
): Promise<MilestoneEntry[]> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return [];

  const total = await manager.rowCount(uploaderId);
  if (total === 0) return [];

  // Cache key includes step and nsfw flag — thumbnails for NSFW posts are
  // only fetched when the flag is on, so results differ per combination.
  //
  // Count-stamped: the milestone list is a pure function of (post count,
  // step, nsfw), so a changed post count invalidates it. A sidecar
  // `__count` key records the count the entries were computed for; on read
  // a mismatch (or a missing/legacy stamp) forces a recompute. This is
  // required because the widget's default 'auto' step is never warmed by a
  // sync (refreshCriticalStats/SWR only warm step=1000) and getStats has no TTL —
  // without the stamp the 'auto' list froze at the first-render count while
  // the widget's live totalPosts/nextTarget kept advancing, corrupting the
  // progress bar. The entries payload stays a plain MilestoneEntry[] so the
  // milestones_1000 SWR direct-read (history-chart stars) is unaffected.
  //
  // Known edge (intentional): the stamp is the count alone, so a re-sync that
  // deletes one older post and adds one (count unchanged, `no` positions
  // shifted) reads as a hit and serves a slightly stale milestone post. It
  // is rare and self-heals on the next count change; a {count, maxId} stamp
  // would close it but adds a query to every cache-hit path — not worth it.
  const cacheKey = `milestones_${customStep}_${isNsfwEnabled ? '1' : '0'}`;
  const stampKey = `${cacheKey}__count`;
  if (!forceRefresh) {
    const [cached, stamp] = await Promise.all([
      manager.getStats(cacheKey, uploaderId),
      manager.getStats(stampKey, uploaderId) as Promise<number | null>,
    ]);
    if (cached && stamp === total) return cached as MilestoneEntry[];
  }

  const targets = manager.buildMilestoneTargets(total, customStep);

  // Use compound index [uploader_id+no] to fetch only this user's posts at the target positions
  const matches: PostRecord[] = await manager.db.posts
    .where('[uploader_id+no]')
    .anyOf(targets.map((no: number) => [uploaderId, no]))
    .toArray();

  // Thumbnails are shown for Safe(s) / General(g) posts, or all when NSFW is
  // on, in the larger sizes (G-3) only a lookup brings: the sync stores no
  // thumbnail (T-506). A row is looked up once — its `variants` keeps the
  // answer, an empty list when Danbooru gave none (a banned post for a
  // viewer below Approver) — until a sync or a catch-up rewrites it.
  // Before, the test was "no thumbnail URL", and earlier still "no
  // `variants`" read from a field Danbooru never sends, which sent a
  // lookup on every recompute (one drew an edge 429 after a full sync).
  const missingIds = matches
    .filter(p => isNsfwEnabled || p.rating === 's' || p.rating === 'g')
    .filter(p => p.variants === undefined)
    .map(p => p.id);
  if (missingIds.length > 0) {
    try {
      await lookUpMilestoneThumbnails(manager, missingIds, matches);
    } catch (e: unknown) {
      log.warn('Failed to fetch missing milestone thumbnails', {error: e});
    }
  }

  // Map back to result structure
  // Create lookup
  const map = new Map(matches.map(p => [p.no, p]));

  const results: MilestoneEntry[] = [];

  targets.forEach(t => {
    // Just push specific targets
    const p = map.get(t);
    if (p) {
      results.push({type: ordinal(t), post: p, milestone: t});
    }
  });

  // Let's sort strictly by milestone ASC.
  results.sort((a, b) => a.milestone - b.milestone);

  // Persist entries + the count they were computed for (sidecar stamp).
  await Promise.all([
    manager.saveStats(cacheKey, uploaderId, results),
    manager.saveStats(stampKey, uploaderId, total),
  ]);
  return results;
}
