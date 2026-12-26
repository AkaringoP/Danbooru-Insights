import {isSolo, shownPicture} from '../character-picture';
import {bestPostFor, type BestPosts} from '../best-posts';
import {fitsViewerTagLimit} from '../search-terms';
import {createLogger} from '../logger';
import {DAY_MS} from '../../config';
import {getBestThumbnailUrl} from '../../utils';
import {pickSignaturePictures} from '../signature-tags';
import type {TargetUser, DistributionItem, DanbooruPost} from '../../types';
import {FAV_COPY_KEY} from './fav-copyright-pie';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The pies' pictures: picked from the synced rows, looked up by id, or searched
 * for, and kept from the pie saved before.
 */

const log = createLogger('Analytics');

/**
 * Identity used to match a distribution row across refreshes. Which field
 * carries the tag depends on the distribution: character/copyright/breasts
 * fill `tagName`, the hair ones fill `originalTag`, and the rest only have a
 * display `name`. Empty string means "no usable identity".
 */
function distributionItemKey(item: DistributionItem): string {
  return item.tagName || item.originalTag || item.name || '';
}

/**
 * Which of the rows' best posts picture a pie's slices, by piestats key; the
 * Character pie's are picked apart ({@link CHARACTER_KEY}).
 */
const PICTURE_KINDS: Readonly<Record<string, keyof BestPosts | undefined>> = {
  copyright_dist: 'copyrights',
  artist_dist: 'artists',
  breasts_dist: 'flags',
  hair_length_dist: 'flags',
  hair_color_dist: 'flags',
};

const CHARACTER_KEY = 'character_dist';

/** Whether a saved slice's thumbnail is kept for the pie counted anew. */
function keepsThumb(prev: DistributionItem, aloneOnly: boolean): boolean {
  const byRule = prev.thumbRule === CHARACTER_PICTURE_RULE;
  return !!prev.thumb && !!prev.thumbPost && (byRule || !aloneOnly);
}

function copyThumb(item: DistributionItem, prev: DistributionItem): void {
  item.thumb = prev.thumb;
  item.thumbPost = prev.thumbPost;
  if (prev.thumbTerms) item.thumbTerms = prev.thumbTerms;
  if (prev.thumbRule) item.thumbRule = prev.thumbRule;
  if (prev.thumbAt) item.thumbAt = prev.thumbAt;
}

function dropThumb(item: DistributionItem): void {
  item.thumb = '';
  delete item.thumbPost;
  delete item.thumbTerms;
  delete item.thumbRule;
  delete item.thumbAt;
}

/**
 * A thumbnail picked from the synced rows is picked again after this long:
 * a better scored upload since, or a vote, changes which post it should be,
 * and the whole pie's lookup is one request. One found by a search per
 * slice (a pie the rows cannot count, Fav_Copy) is kept as it is.
 */
const THUMB_REPICK_MS = DAY_MS;

/** Whether a kept thumbnail is due to be picked again, at `now`. */
function thumbIsOld(item: DistributionItem, now: number): boolean {
  return !!item.thumb && now - (item.thumbAt ?? 0) > THUMB_REPICK_MS;
}

/**
 * Which rule picked a character slice's thumbnail, kept with it
 * (`DistributionItem.thumbRule`): one kept under another number is picked
 * again. Raise it when the rule changes. 1: the character alone, the fewest
 * character tags first, by the scores Danbooru answers with.
 */
const CHARACTER_PICTURE_RULE = 1;

/**
 * Fetches a thumbnail URL with built-in retry logic for handling rate limits.
 * Implements exponential backoff on 429 status codes.
 * @param {string} tags The tag string to search for.
 * @param {number=} retries Number of allowed retries (default: 3).
 * @param {number=} delay Initial delay in ms before retry (default: 2000).
 * @return The post and its preview URL, or null if not found or failed.
 */
export async function fetchThumbnailWithRetry(
  manager: AnalyticsDataManager,
  tags: string,
  retries: number,
  delay: number,
): Promise<{id: number; url: string} | null> {
  // The pie tooltip shows it at 80×80: the 180×180 preview is enough, so
  // no `media_asset[variants]` here (T-506).
  const url = `/posts.json?tags=${encodeURIComponent(tags)}&limit=1&only=id,preview_file_url`;
  const [post] = await manager.fetchThumbnailPosts(url, retries, delay);
  const picture = post ? getBestThumbnailUrl(post) : '';
  return picture ? {id: post.id, url: picture} : null;
}

/**
 * A thumbnail lookup's posts, asked up to `retries` times. Empty when it
 * failed: a picture is missing, nothing more.
 */
export async function fetchThumbnailPosts(
  manager: AnalyticsDataManager,
  url: string,
  retries: number,
  delay: number,
): Promise<DanbooruPost[]> {
  for (let i = 0; i < retries; i++) {
    try {
      const resp = await manager.rateLimiter.fetch(url);
      if (resp.status === 429) {
        await new Promise(r => setTimeout(r, delay + Math.random() * 2000));
        delay *= 2;
        continue;
      }
      if (resp.status === 422) return []; // Unprocessable query — no point retrying
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return Array.isArray(data) ? data : [];
    } catch (e: unknown) {
      if (i === retries - 1) {
        log.warn(`Failed thumb fetch after ${retries} tries`, {
          url,
          error: e,
        });
        return [];
      }
      await new Promise(r => setTimeout(r, delay));
    }
  }
  return [];
}

/**
 * Copy thumbnails from the previously cached distribution onto a freshly
 * recomputed one, matching on tag.
 *
 * A forced refresh rebuilds the list with `thumb: null`, so `enrichThumbnails`
 * re-fetched a representative post for every top-10 entry — 30-50 requests a
 * sync spent re-deriving pictures that had not changed (audit L-2). The top
 * tags are stable between syncs, so the previous thumb is almost always the
 * same one we would fetch again.
 *
 * The trade-off is a thumb that lags its tag's current top-scoring post.
 * That is the right side to err on: the picture is decoration, the counts
 * beside it are the data, and a genuinely new tag has no cached thumb to
 * inherit so it still gets fetched, as does one kept from before v10.2,
 * without the post it is of (`thumbPost`).
 *
 * Must run *before* the caller's `saveStats` — that write replaces the
 * cached record this reads from.
 *
 * @param {string} cacheKey The piestats key for this distribution.
 * @param {number} uploaderId The user the distribution belongs to.
 * @param {DistributionItem[]} items Freshly computed items, mutated in place.
 * @param {boolean} aloneOnly Only thumbs picked among the uploads of the
 *   character alone by the current rule (`thumbRule`): the character pie of the synced rows,
 *   whose thumbs from a remote count may show somebody else.
 */
export async function carryOverThumbs(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  items: DistributionItem[],
  aloneOnly: boolean,
): Promise<void> {
  if (!uploaderId) return;
  const cached = (await manager.getStats(cacheKey, uploaderId)) as
    | DistributionItem[]
    | null;
  if (!cached) return;

  const thumbByTag = new Map<string, DistributionItem>();
  for (const prev of cached) {
    const key = distributionItemKey(prev);
    if (key && keepsThumb(prev, aloneOnly)) thumbByTag.set(key, prev);
  }
  if (thumbByTag.size === 0) return;

  for (const item of items) {
    if (item.isOther || item.thumb) continue;
    // '' is never a stored key, so a keyless row simply misses.
    const prev = thumbByTag.get(distributionItemKey(item));
    if (prev) copyThumb(item, prev);
  }
}

/**
 * The thumbnails of a freshly computed character or copyright pie: fetched
 * now, or kept for {@link enrichDeferredThumbnails} when the caller asked
 * for the counts alone (v10 stage 2: the "At a glance" card reads the
 * counts, only the pie shows the pictures). `persist` is the caller's
 * (a partial result its caller did not cache is not saved with them).
 */
export async function attachThumbs(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  items: DistributionItem[],
  userInfo: TargetUser,
  reportSubStatus: ((msg: string) => void) | null,
  persist: boolean,
  now: boolean,
): Promise<void> {
  if (now) {
    await manager.enrichThumbnails(
      cacheKey,
      uploaderId,
      items,
      userInfo,
      reportSubStatus,
      persist,
    );
    return;
  }
  manager.deferredThumbs.set(cacheKey, {items, persist});
}

/**
 * Fetches the thumbnails a counts-only call left for later
 * ({@link attachThumbs}; {@link prepareLocalPieTabs} registers the Artist
 * pie's here too) on the same items, so whoever holds them sees the
 * pictures. Nothing to do when the pie came from the cache (its thumbs
 * are those it was saved with) or was already done.
 */
export async function enrichDeferredThumbnails(
  manager: AnalyticsDataManager,
  cacheKey: string,
  userInfo: TargetUser,
  reportSubStatus: ((msg: string) => void) | null,
): Promise<void> {
  const pending = manager.deferredThumbs.get(cacheKey);
  if (!pending) return;
  manager.deferredThumbs.delete(cacheKey);
  await manager.enrichThumbnails(
    cacheKey,
    parseInt(userInfo.id || '0'),
    pending.items,
    userInfo,
    reportSubStatus,
    pending.persist,
  );
}

/**
 * Fetches a pie's thumbnails without holding the pie back: ten searches
 * by score, seconds each on a large account, for a picture only a slice's
 * tooltip shows. They reach the open pie through `DataUpdated`.
 */
export function followWithThumbnails(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  items: DistributionItem[],
  userInfo: TargetUser,
  persist: boolean,
): void {
  manager
    .enrichThumbnails(cacheKey, uploaderId, items, userInfo, null, persist)
    .catch((e: unknown) => {
      log.warn('Pie thumbnails failed', {cacheKey, error: e});
    });
}

/**
 * Fills in the pictures a pie's slices lack: from the synced rows with one
 * lookup when they can count the pie ({@link localPictures}), otherwise
 * with one search by score per slice. The rows' lookup also picks again
 * the pictures kept for a day ({@link THUMB_REPICK_MS}); such a slice
 * shows its old one until the answer.
 */
export async function enrichThumbnails(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  items: DistributionItem[],
  userInfo: TargetUser,
  _statusCallback: ((msg: string) => void) | null,
  persist: boolean,
): Promise<void> {
  const now = Date.now();
  const pictured = items.filter(
    i => !i.isOther && !i.unknown && (i.tagName || i.originalTag),
  );
  const lacking = pictured.filter(i => !i.thumb);
  const old = pictured.filter(i => thumbIsOld(i, now));
  if (lacking.length + old.length === 0) return;

  const pictures = await localPictures(manager, cacheKey, uploaderId, [
    ...lacking,
    ...old,
  ]);
  let found: boolean;
  if (pictures) {
    // The rows have nobody to show for the slice any more.
    for (const item of old) if (!pictures.has(item)) dropThumb(item);
    found = await lookUpPictures(manager, pictures, cacheKey === CHARACTER_KEY);
    // Asked and answered: an old one without a new picture keeps its own
    // for another day. An answer lost leaves them due.
    if (found) for (const item of old) if (item.thumb) item.thumbAt = now;
    found ||= old.some(i => !i.thumb);
  } else {
    found = lacking.length
      ? await searchPictures(manager, cacheKey, lacking, userInfo)
      : false;
  }
  if (!found || !uploaderId) return;

  // Save updated stats — unless `items` is a partial result its caller
  // declined to cache (see cacheUnlessPartial); the thumbs still reach
  // the open pie through the event below.
  if (persist) await manager.saveStats(cacheKey, uploaderId, items);
  window.dispatchEvent(
    new CustomEvent('DanbooruInsights:DataUpdated', {
      detail: {contentType: cacheKey, userId: uploaderId, data: items},
    }),
  );
}

/**
 * The uploads that can picture each slice among the synced rows, in groups
 * as {@link shownPicture} reads them, or null when the rows cannot count
 * that pie (the conditions of its own counts), or it is not of the user's
 * uploads (Fav_Copy). A slice without one is left out: a character with no
 * upload of theirs alone gets no picture of somebody else.
 */
async function localPictures(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  items: DistributionItem[],
): Promise<Map<DistributionItem, number[][]> | null> {
  const kind = PICTURE_KINDS[cacheKey];
  if (!uploaderId || (!kind && cacheKey !== CHARACTER_KEY)) return null;
  const local =
    kind === 'flags'
      ? await manager.getLocalTagCounts(uploaderId)
      : kind === 'artists'
        ? await manager.getLocalSourceCounts(uploaderId)
        : await manager.getLocalDistributions(uploaderId);
  if (!local) return null;
  const {best, signature} = await manager.getRowSnapshot(uploaderId);
  const tagOf = (i: DistributionItem) => i.tagName || i.originalTag || '';
  const groupsOf = new Map<DistributionItem, number[][]>();
  const forms = kind ? null : await manager.formsOf(items.map(tagOf));
  for (const item of items) {
    const tag = tagOf(item);
    if (kind) {
      const id = bestPostFor(best[kind], tag);
      if (id !== null) groupsOf.set(item, [[id]]);
    } else {
      const groups = pickSignaturePictures(
        signature,
        'character',
        tag,
        forms?.get(tag),
      );
      if (groups.length) groupsOf.set(item, groups);
    }
  }
  return groupsOf;
}

/**
 * The slices' pictures, all in one `id:` lookup (a free metatag). `alone`:
 * of characters, each picked among several uploads of them alone.
 */
async function lookUpPictures(
  manager: AnalyticsDataManager,
  groupsOf: Map<DistributionItem, number[][]>,
  alone: boolean,
): Promise<boolean> {
  const ids = [...new Set([...groupsOf.values()].flat(2))];
  if (ids.length === 0) return false;
  const posts = await manager.fetchThumbnailPosts(
    `/posts.json?tags=${encodeURIComponent(`id:${ids.join(',')}`)}` +
      `&limit=${ids.length}&only=id,${alone ? 'score,tag_count_character,tag_string_general,' : ''}preview_file_url`,
  );
  let found = false;
  for (const [item, groups] of groupsOf) {
    const picture = shownPicture(groups, posts);
    if (!picture) continue;
    item.thumb = picture.url;
    item.thumbPost = picture.id;
    item.thumbAt = Date.now();
    if (alone) {
      const post = posts.find(p => p.id === picture.id);
      const count = post?.tag_count_character;
      item.thumbRule = CHARACTER_PICTURE_RULE;
      item.thumbTerms = [
        ...(count ? [`chartags:${count}`] : []),
        ...(isSolo(post) ? ['solo'] : []),
      ].join(' ');
    }
    found = true;
  }
  return found;
}

/** One search by score per slice, two at a time. */
async function searchPictures(
  manager: AnalyticsDataManager,
  cacheKey: string,
  items: DistributionItem[],
  userInfo: TargetUser,
): Promise<boolean> {
  const name = userInfo.name.replace(/ /g, '_');
  const owner = cacheKey === FAV_COPY_KEY ? 'fav' : 'user';
  let found = false;
  await manager.mapConcurrent(items, 2, async item => {
    const query = `${owner}:${name} ${item.tagName || item.originalTag} order:score rating:g`;
    // 3 terms (`user:`/`fav:`, the tag, `order:`), 4 for Hair "Bald"'s
    // `~bald ~bald_female`: over the viewer's limit the server answers
    // 422, so the slice goes without a thumbnail and no request is sent.
    if (!fitsViewerTagLimit(query)) return;
    const picture = await manager.fetchThumbnailWithRetry(query);
    if (!picture) return;
    item.thumb = picture.url;
    item.thumbPost = picture.id;
    found = true;
  });
  return found;
}
