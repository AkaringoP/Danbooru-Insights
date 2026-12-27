/**
 * What the profile card is counted from, so that it and the dashboard agree:
 * a mark of the rows it was made from, and the uploads the rows still lack.
 */
import {readSyncMeta} from '../sync-meta';
import {SYNC_POST_FIELDS, toPostRecord} from '../post-record';
import type {DanbooruPost, PostRecord, TargetUser} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';
import type {RowSnapshot} from './row-scan';

/** Posts per page of the uploads the rows lack. */
const NEW_UPLOADS_PAGE = 200;
/** How many of them are fetched for a card; a user further behind keeps the rows'. */
const NEW_UPLOADS_MAX = 1000;

/**
 * Marks the state a card is made from: the user's rows (how many, their last
 * sync, the changes they hold) and their uploads on Danbooru. A card kept
 * under another mark is made again, so that a sync or a new upload shows in
 * it at once and not a cache's time later.
 */
export async function cardRowsMark(
  manager: AnalyticsDataManager,
  uploaderId: number,
  total: number,
): Promise<string> {
  const [meta, rows] = await Promise.all([
    readSyncMeta(manager.db, uploaderId),
    manager.rowCount(uploaderId),
  ]);
  return [
    rows,
    localStorage.getItem(`danbooru_grass_last_sync_${uploaderId}`) ?? '',
    meta?.fieldsVersion ?? '',
    meta?.changeWatermark ?? '',
    meta?.syncStartedAt === undefined ? '' : 'unfinished',
    total,
  ].join('|');
}

/**
 * The scan of the user's rows with the uploads they lack counted in, for a
 * card opened while the rows are behind (the dashboard would sync first and
 * then show the same). Nothing is stored. Null when they are too many. Throws
 * when they could not be had.
 *
 * @param missing How many uploads the rows lack.
 */
export async function scanWithNewUploads(
  manager: AnalyticsDataManager,
  user: TargetUser,
  uploaderId: number,
  missing: number,
): Promise<RowSnapshot | null> {
  if (missing > NEW_UPLOADS_MAX) return null;
  const last: PostRecord | undefined = await manager.db.posts
    .where('[uploader_id+no]')
    .between([uploaderId, -Infinity], [uploaderId, Infinity])
    .last();
  if (!last) return null;
  const added: PostRecord[] = [];
  let after = last.id;
  for (;;) {
    const page = await fetchUploadsAfter(manager, user.name, after);
    for (const post of page) {
      added.push(toPostRecord(post, last.no + added.length + 1));
      after = Math.max(after, post.id);
    }
    if (page.length < NEW_UPLOADS_PAGE) break;
    // More than the count said: far behind after all.
    if (added.length >= NEW_UPLOADS_MAX) return null;
  }
  return manager.scanRows(uploaderId, added);
}

/** One page of the user's uploads after a post, the oldest first. */
async function fetchUploadsAfter(
  manager: AnalyticsDataManager,
  name: string,
  after: number,
): Promise<DanbooruPost[]> {
  const params = new URLSearchParams({
    tags: `user:${name.replace(/ /g, '_')} order:id id:>${after}`,
    limit: String(NEW_UPLOADS_PAGE),
    only: SYNC_POST_FIELDS,
  });
  const resp = await manager.rateLimiter.fetch(
    `/posts.json?${params.toString()}`,
  );
  if (!resp.ok) throw new Error(`New uploads: HTTP ${resp.status}`);
  const page: unknown = await resp.json();
  if (!Array.isArray(page)) throw new Error('New uploads are not a list');
  return page as DanbooruPost[];
}
