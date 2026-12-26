import {createLogger} from '../logger';
import type {TargetUser, DanbooruPost} from '../../types';
import {type PostRating, POST_RATINGS, type PostsByRating} from './types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The posts of the dashboard's Popular Posts card: best of all, best of the week
 * and a random one, by rating.
 */

const log = createLogger('Analytics');

/**
 * Fetches top posts per rating (G/S/Q/E) in parallel using API.
 * Cached in piestats; refreshCriticalStats() passes forceRefresh=true so the
 * cache is populated on every sync and dashboard reads are free.
 * @param {!Object} userInfo The user's info object.
 * @param {boolean} forceRefresh Bypass cache and re-fetch.
 * @return {!Promise<{g: ?Object, s: ?Object, q: ?Object, e: ?Object}>} Top post per rating.
 */
export async function getTopPostsByType(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
): Promise<PostsByRating> {
  if (!userInfo.name) return {g: null, s: null, q: null, e: null};

  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'top_posts_by_type';

  const cached = await manager.tryGetCachedStats<{
    g: DanbooruPost | null;
    s: DanbooruPost | null;
    q: DanbooruPost | null;
    e: DanbooruPost | null;
  }>(cacheKey, uploaderId, forceRefresh);
  if (cached) return cached;

  // Helper for fetching 1 top post. An empty result is a real "none";
  // a non-OK reply or a throw marks the run failed (see cacheUnlessPartial).
  let failed = false;
  const fetchTop = async (
    ratingTag: string,
    extraQuery: string = '',
  ): Promise<DanbooruPost | null> => {
    try {
      // Use tags=... order:score rating:x status:active limit=1
      // status:active excludes banned/deleted posts that would render as a
      // blank thumbnail cell.
      const normalizedName = userInfo.name.replace(/ /g, '_');
      const query = `user:${normalizedName} order:score rating:${ratingTag} status:active ${extraQuery}`;
      const url = `/posts.json?tags=${encodeURIComponent(query)}&limit=1&only=id,preview_file_url,file_url,media_asset[variants],rating,score,fav_count,created_at,tag_string_artist,tag_string_copyright,tag_string_character`;
      const r = await manager.rateLimiter.fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const resp = await r.json();
      if (Array.isArray(resp) && resp.length > 0) {
        return resp[0];
      }
    } catch (e: unknown) {
      log.warn('Failed to fetch top post for rating', {ratingTag, error: e});
      failed = true;
    }
    return null;
  };

  const [g, s, q, e] = await Promise.all([
    fetchTop('g'),
    fetchTop('s'),
    fetchTop('q'),
    fetchTop('e'),
  ]);

  return manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    failed ? {g, s, q, e, failed} : {g, s, q, e},
    failed,
  );
}

/**
 * The best scored upload of the last 7 days for each rating (G/S/Q/E), in
 * parallel: `user:X order:score rating:<r> age:<1w status:active`, two
 * counted terms, so a logged-out viewer gets it too. Cached in piestats;
 * refreshCriticalStats() passes forceRefresh=true so the cache is filled
 * on every sync and dashboard reads are free.
 */
export async function getRecentPopularPosts(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  forceRefresh: boolean,
): Promise<PostsByRating> {
  if (!userInfo.name) return {g: null, s: null, q: null, e: null};

  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'recent_popular_posts';

  const cached = await manager.tryGetCachedStats<Partial<PostsByRating>>(
    cacheKey,
    uploaderId,
    forceRefresh,
  );
  // One saved before v10.2 holds an SFW and an NSFW post: asked again.
  if (cached && 'g' in cached) return cached as PostsByRating;

  let failed = false; // see cacheUnlessPartial
  const fetchTop = async (rating: PostRating): Promise<DanbooruPost | null> => {
    try {
      const normalizedName = userInfo.name.replace(/ /g, '_');
      // status:active excludes banned/deleted posts that would render as a
      // blank thumbnail cell.
      const query = `user:${normalizedName} order:score rating:${rating} age:<1w status:active`;
      const url = `/posts.json?tags=${encodeURIComponent(query)}&limit=1&only=id,preview_file_url,file_url,media_asset[variants],rating,score,fav_count,created_at,tag_string_artist,tag_string_copyright,tag_string_character`;
      const r = await manager.rateLimiter.fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const resp = await r.json();
      if (Array.isArray(resp) && resp.length > 0) {
        return resp[0];
      }
    } catch (e: unknown) {
      log.warn('Failed to fetch recent top post', {rating, error: e});
      failed = true;
    }
    return null;
  };

  const [g, s, q, e] = await Promise.all(POST_RATINGS.map(fetchTop));

  return manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    failed ? {g, s, q, e, failed} : {g, s, q, e},
    failed,
  );
}

/**
 * A random upload for each rating asked (all four unless `ratings` names
 * some: 🔄 asks for the one being shown), in parallel.
 */
export async function getRandomPosts(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  ratings: readonly PostRating[],
): Promise<Partial<PostsByRating>> {
  if (!userInfo.name) return {};
  let failed = false;

  const fetchRandom = async (
    rating: PostRating,
  ): Promise<DanbooruPost | null> => {
    try {
      const normalizedName = userInfo.name.replace(/ /g, '_');
      // status:active excludes banned/deleted posts — without it, random
      // could land on a banned post and render an empty card (user report).
      const query = `user:${normalizedName} rating:${rating} status:active`;
      const url = `/posts/random.json?tags=${encodeURIComponent(query)}&only=id,preview_file_url,file_url,media_asset[variants],rating,score,fav_count,created_at,tag_string_artist,tag_string_copyright,tag_string_character`;
      const r = await manager.rateLimiter.fetch(url);
      // No post matches: Danbooru's answer for "none", not a failure.
      if (r.status === 404) return null;
      if (r.ok === false) throw new Error(`HTTP ${r.status}`);
      const resp = await r.json();
      if (resp && resp.id) {
        return resp;
      }
    } catch (e: unknown) {
      log.warn('Failed to fetch random post', {rating, error: e});
      failed = true;
    }
    return null;
  };

  const posts: Partial<PostsByRating> = {};
  await Promise.all(
    ratings.map(async rating => {
      posts[rating] = await fetchRandom(rating);
    }),
  );
  if (failed) posts.failed = true;
  return posts;
}
