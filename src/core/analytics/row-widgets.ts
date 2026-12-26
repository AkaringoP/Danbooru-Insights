import {tallySources} from '../source-sites';
import {artistBreadth} from '../glance-habits';
import {getTopLevelFlags} from '../top-level-tags';
import {
  bestPostByYear,
  buildTasteKind,
  tasteCandidates,
  type TasteTimeline,
} from '../taste-timeline';
import type {
  TargetUser,
  ProfileSummaryInput,
  ScatterDataPoint,
  SourceTally,
} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The widgets that read the row scan alone: the scatter plot, At a glance's
 * habits and the Taste Timeline.
 */

/**
 * Fetches data for Scatter Plot.
 * Returns minimal object array to save memory/time.
 * @param {Object} userInfo The user's info object.
 * @return {Promise<Array<{id: number, d: number, s: number, t: number, r: string}>>}
 */
export async function getScatterData(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<ScatterDataPoint[]> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return [];
  // A copy of the open's one scan (T-501): the scatter replaces its own
  // array in place after a backfill (replaceArrayContents).
  return (await manager.getRowSnapshot(uploaderId)).points.slice();
}

/**
 * At a glance's lifetime habits (v10), from the open's one scan of the
 * rows: each upload's day as stored (the weekday and season lean), and
 * how many copyright and character tags the rows carry — null when the
 * rows cannot stand for the pies (the local pies' conditions).
 */
export async function getGlanceHabits(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<{
  days: string[];
  breadth: ProfileSummaryInput['breadth'] | null;
  sources: {life: SourceTally; lately: SourceTally} | null;
}> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return {days: [], breadth: null, sources: null};
  const [{days, recentSourceHosts}, local, sourced] = await Promise.all([
    manager.getRowSnapshot(uploaderId),
    manager.getLocalDistributions(uploaderId),
    manager.getLocalSourceCounts(uploaderId),
  ]);
  return {
    days,
    breadth: local
      ? {
          copyrights: local.copyrights.size,
          characters: local.characters.size,
          ...(sourced ? artistBreadth(sourced.artists) : {}),
        }
      : null,
    sources: sourced
      ? {
          life: tallySources(sourced.sourceHosts),
          lately: tallySources(recentSourceHosts),
        }
      : null,
  };
}

/**
 * The taste timeline: each year's uploads, its top copyrights and
 * characters, and its highest-scored upload, from the open's one scan of
 * the rows. The tags are checked as the local pies check theirs (a tag
 * that implies another is left out; the implication cache is shared), so
 * the only requests are those checks the pies have not made yet. Null
 * when the rows cannot stand for the uploads ({@link
 * getLocalDistributions}' conditions: a sync under way, a gap, rows from
 * before fields version 2).
 */
export async function getTasteTimeline(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<TasteTimeline | null> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return null;
  if (!(await manager.getLocalDistributions(uploaderId))) return null;
  const {
    years: counts,
    points,
    days,
  } = await manager.getRowSnapshot(uploaderId);
  const years = [...counts.posts.keys()];
  const posts = years.map(year => counts.posts.get(year) ?? 0);
  const flags = await getTopLevelFlags(manager.rateLimiter, manager.db, [
    ...tasteCandidates(counts.copyrights),
    ...tasteCandidates(counts.characters),
  ]);
  const isTopLevel = (tag: string) => flags.get(tag) !== false;
  return {
    years,
    posts,
    best: bestPostByYear(years, points, days),
    copyright: buildTasteKind(years, posts, counts.copyrights, isTopLevel),
    character: buildTasteKind(years, posts, counts.characters, isTopLevel),
  };
}
