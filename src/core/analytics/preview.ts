/**
 * What the preview popover shows: the latest uploads, their window for the
 * summary, the abandoned ones, and the activity strip.
 */
import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {
  buildMintagVersionsUrl,
  buildPostVersionsUrl,
  buildPreviewPostUrls,
  buildUploaderTagCounts,
  classifyCommentType,
  classifyUploadType,
  filterUploadCoupledCommentary,
  isAbandonedByGap,
  mergeRecentActivity,
  toPostPreview,
} from '../dashboard-preview';
import type {CommentarySegment, UploadMeta} from '../dashboard-preview';
import {
  buildRecentWindowUrl,
  danbooruPostToWindowPoint,
} from '../profile-summary';
import type {
  TargetUser,
  DanbooruPost,
  PostPreview,
  ActivityType,
  ActivitySegment,
  ActivityDistribution,
  WindowPoint,
} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/**
 * One activity-feed descriptor for
 * {@link AnalyticsDataManager.getActivityDistribution}: the endpoint and the
 * user search param, plus an optional extra search clause (e.g. `is_new`).
 */
interface ActivityDescriptor {
  type: ActivityType;
  endpoint: string;
  param: string;
  extra?: string;
}

/**
 * Fetches a user's most-recent uploads for the preview popover grid as
 * lightweight PostPreview view-models. Real-time: no DB storage, no cache.
 * Two parallel requests: recent posts (`status:any` so deleted/pending/
 * flagged are included) and the user's appealed post ids (`status:appealed`
 * has no per-post API flag, so it is resolved separately).
 * @param {!TargetUser} userInfo The user to fetch for.
 * @param {number} limit Max posts to return (default 20).
 * @return {!Promise<!Array<PostPreview>>} Newest-first previews. Rejects
 *     when the posts could not be fetched.
 */
export async function getRecentPostsPreview(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  limit: number,
): Promise<PostPreview[]> {
  if (!userInfo.name) return [];
  const normalizedName = userInfo.name.replace(/ /g, '_');
  const {postsUrl, appealedUrl} = buildPreviewPostUrls(normalizedName, limit);
  // Mintag (uploader tag-laziness) needs the upload versions' added_tags;
  // id-based, so skip it when the numeric id is missing: the grid still
  // renders, those posts just stay unflagged (fail-open).
  const versionsUrl = userInfo.id
    ? buildMintagVersionsUrl(userInfo.id, limit)
    : null;

  // The posts are the grid: their failure is the caller's to show. The two
  // lookups beside them only mark posts, so a grid without marks is drawn
  // when one of them fails.
  const [posts, appealed, versions] = await Promise.all([
    fetchRows<DanbooruPost>(manager, postsUrl),
    fetchRows<DanbooruPost>(manager, appealedUrl).catch(() => []),
    versionsUrl
      ? fetchRows<{post_id?: number; added_tags?: string[]}>(
          manager,
          versionsUrl,
        ).catch(() => [])
      : Promise.resolve([]),
  ]);
  const appealedIds = new Set<number>(appealed.map(p => p.id));
  const tagCounts = buildUploaderTagCounts(versions);
  return posts.map(p => ({
    ...toPostPreview(p, appealedIds),
    uploaderTagCount: tagCounts.get(p.id),
  }));
}

/**
 * A list endpoint's rows. An answer that is not a list (an error page, a
 * JSON error object) is a failed request, not an empty list.
 */
async function fetchRows<T>(
  manager: AnalyticsDataManager,
  url: string,
): Promise<T[]> {
  const response = await manager.rateLimiter.fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error('Not a list');
  return rows as T[];
}

/**
 * The user's most recent uploads as {@link WindowPoint}s for the "At a
 * glance" pane: one `/posts.json` request, cached in piestats under
 * `recent_window` with the count-cache TTL. A failed or empty fetch returns
 * `[]` and is not cached; the caller falls back to the local window.
 * @param {!TargetUser} userInfo The user to fetch for.
 * @param {number} limit How many recent uploads (default 200).
 * @param {boolean} forceRefresh Bypass the cache (SWR revalidate).
 * @return {!Promise<!Array<!WindowPoint>>} Newest-first points.
 */
export async function getRecentUploadWindow(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  limit: number,
  forceRefresh: boolean,
): Promise<WindowPoint[]> {
  if (!userInfo.name) return [];
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'recent_window';
  const cached = await manager.tryGetCachedStats<WindowPoint[]>(
    cacheKey,
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (cached) return cached;

  const normalizedName = userInfo.name.replace(/ /g, '_');
  try {
    const posts = await manager.rateLimiter
      .fetch(buildRecentWindowUrl(normalizedName, limit))
      .then(r => r.json());
    if (!Array.isArray(posts) || !posts.length) return [];
    const points = posts.map((p: DanbooruPost) => danbooruPostToWindowPoint(p));
    if (uploaderId) await manager.saveStats(cacheKey, uploaderId, points);
    return points;
  } catch (e: unknown) {
    log.warn('Failed to fetch recent upload window', {
      user: userInfo.name,
      error: e,
    });
    return [];
  }
}

/**
 * Of the given (mintagged) post ids, returns those that look "abandoned":
 * their v2 landed at least {@link ABANDONED_GAP_MS} after v1, i.e. the
 * upload sat under-tagged before someone else stepped in (vs. the
 * competitive-tagging race, where v2 follows v1 almost immediately).
 *
 * One {@link buildPostVersionsUrl} request per id, run with
 * {@link mapConcurrent}; per-post failures degrade to "not abandoned"
 * (fail-open). Called as a background pass after the grid renders, so the
 * red escalation pops in without blocking section A.
 * @param {!Array<number>} postIds Mintagged post ids to inspect.
 * @return {!Promise<!Set<number>>} The subset whose v1→v2 gap is abandoned.
 */
export async function getAbandonedPostIds(
  manager: AnalyticsDataManager,
  postIds: number[],
): Promise<Set<number>> {
  if (!postIds.length) return new Set();
  const flags = await manager.mapConcurrent(
    postIds,
    6,
    async (postId: number) => {
      try {
        const rows = await manager.rateLimiter
          .fetch(buildPostVersionsUrl(postId))
          .then(r => r.json());
        return Array.isArray(rows) && isAbandonedByGap(rows) ? postId : null;
      } catch (e: unknown) {
        log.warn('Abandoned-gap lookup failed', {postId, error: e});
        return null;
      }
    },
  );
  return new Set(flags.filter((id): id is number => id !== null));
}

/**
 * Fetches the user's most-recent activity across 11 feed types (post upload
 * + tag edit + note/wiki/artist/commentary/pool version edits +
 * forum/approval/comment/appeal) for the preview popover's distribution
 * strip. Each type is one `limit&only=ts` request, run with
 * {@link mapConcurrent}; the merged feed keeps the most-recent `limit`
 * segments. Real-time: no DB storage, no cache (the ui popover applies its
 * own 60s cache + in-flight dedupe).
 *
 * Requires the numeric `userInfo.id`: every search param here is id-based
 * (`updater_id`/`creator_id`/`user_id`); returns an empty distribution if
 * it is missing. Per-type failures degrade gracefully to no segments.
 *
 * Commentary is filtered: a post uploaded *with* commentary auto-creates a
 * v1 ArtistCommentaryVersion in the same transaction, which would
 * double-count the upload as commentary work. Those upload-coupled v1s are
 * dropped via {@link filterUploadCoupledCommentary} after looking up the
 * relevant posts' upload times.
 * @param {!TargetUser} userInfo The user to fetch for.
 * @param {number} limit Max segments in the merged feed (default 100).
 * @return {!Promise<!ActivityDistribution>} Merged feed + per-type counts.
 */
export async function getActivityDistribution(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  limit: number,
): Promise<ActivityDistribution> {
  const userId = userInfo.id;
  if (!userId) return mergeRecentActivity([], limit);

  // post_versions is split by `is_new`: the version created at upload
  // (`upload`) vs. later tag/metadata edits (`edit`). Two requests, since
  // `search[is_new]` filters server-side (per the post_versions search UI).
  const v = (type: ActivityType, endpoint: string, extra?: string) => ({
    type,
    endpoint,
    param: 'updater_id',
    extra,
  });
  const descriptors: ActivityDescriptor[] = [
    v('upload', '/post_versions.json', 'search[is_new]=true'),
    v('edit', '/post_versions.json', 'search[is_new]=false'),
    v('note', '/note_versions.json'),
    v('wiki', '/wiki_page_versions.json'),
    v('artist', '/artist_versions.json'),
    v('commentary', '/artist_commentary_versions.json'),
    v('pool', '/pool_versions.json'),
    {type: 'forum', endpoint: '/forum_posts.json', param: 'creator_id'},
    {type: 'approval', endpoint: '/post_approvals.json', param: 'user_id'},
    {type: 'comment', endpoint: '/comments.json', param: 'creator_id'},
    {type: 'appeal', endpoint: '/post_appeals.json', param: 'creator_id'},
  ];

  const perType = await manager.mapConcurrent(descriptors, 6, async d => {
    if (d.type === 'upload')
      return fetchUploadActivity(manager, d, userId, limit);
    if (d.type === 'commentary') {
      return fetchCommentaryActivity(manager, d, userId, limit);
    }
    if (d.type === 'comment') {
      return fetchCommentActivity(manager, d, userId, limit);
    }
    return fetchActivityType(manager, d, userId, limit);
  });
  const loaded = perType.filter(feed => feed !== null);
  const failedFeeds = perType.length - loaded.length;
  if (loaded.length === 0) throw new Error('No activity feed could be loaded');
  const merged = mergeRecentActivity(loaded, limit);
  return failedFeeds > 0 ? {...merged, failedFeeds} : merged;
}

/** A row of any activity feed: the fields the feeds read between them. */
interface FeedRow {
  id?: number;
  post_id?: number;
  score?: number;
  updated_at?: string;
  created_at?: string;
}

/**
 * Upload activity (post_versions, is_new=true) → segments retyped to
 * `suspicious` when the post is deleted, flagged, carries a suspicious tag
 * (`SUSPICIOUS_UPLOAD_TAGS`) or is heavily downvoted (one
 * batch {@link fetchPostBadnessMeta} lookup over the segments' post ids).
 * See {@link classifyUploadType}. Suspicious segments keep their `postId`
 * so the legend can link straight to the flagged posts.
 */
async function fetchUploadActivity(
  manager: AnalyticsDataManager,
  d: ActivityDescriptor,
  userId: string,
  limit: number,
): Promise<ActivitySegment[] | null> {
  try {
    const url =
      `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
      `${d.extra ? `&${d.extra}` : ''}&limit=${limit}` +
      '&only=id,post_id,updated_at,created_at';
    const rows = await fetchRows<FeedRow>(manager, url);
    const segs = rows.map(
      (r: {post_id?: number; updated_at?: string; created_at?: string}) => ({
        postId: r.post_id ?? -1,
        ts: Date.parse(r.updated_at ?? r.created_at ?? ''),
      }),
    );
    const meta = await fetchPostBadnessMeta(
      manager,
      segs.map(s => s.postId),
    );
    return segs.map(s => {
      const type = classifyUploadType(meta.get(s.postId));
      // upload → gallery #post_<postId>; suspicious carries postId for the
      // id: list (its anchor is derived from suspiciousPostIds instead).
      return type === 'suspicious'
        ? {type, ts: s.ts, postId: s.postId}
        : {type, ts: s.ts, anchorId: s.postId};
    });
  } catch (e: unknown) {
    log.warn('Activity feed fetch failed', {type: 'upload', error: e});
    return null;
  }
}

/**
 * Comment activity → segments retyped to `suspicious` when the comment is
 * heavily downvoted (see {@link classifyCommentType}). Fetches `score` and
 * `post_id` alongside the timestamp; a suspicious comment keeps the id of
 * the post it sits on so the legend's link can surface that post.
 */
async function fetchCommentActivity(
  manager: AnalyticsDataManager,
  d: ActivityDescriptor,
  userId: string,
  limit: number,
): Promise<ActivitySegment[] | null> {
  try {
    const url =
      `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
      `&limit=${limit}&only=id,post_id,score,created_at`;
    const rows = await fetchRows<FeedRow>(manager, url);
    return rows.map(
      (r: {
        id?: number;
        post_id?: number;
        score?: number;
        created_at?: string;
      }) => {
        const type = classifyCommentType(r.score);
        const ts = Date.parse(r.created_at ?? '');
        // suspicious → postId for the id: list (gallery anchor); a normal
        // comment → anchorId = comment id for `#comment_<id>` on /comments.
        return type === 'suspicious' && r.post_id
          ? {type, ts, postId: r.post_id}
          : {type, ts, anchorId: r.id};
      },
    );
  } catch (e: unknown) {
    log.warn('Activity feed fetch failed', {type: 'comment', error: e});
    return null;
  }
}

/**
 * Maps post ids → {@link UploadMeta} (deleted/flagged/score/tags) in one
 * `status:any` batch query so deleted uploads still resolve.
 * `tag_string_meta` rides along so the suspicious-tag check needs no second
 * request (all `SUSPICIOUS_UPLOAD_TAGS` are Meta-category). Capped at the
 * `/posts.json` limit (200); misses leave a segment unflagged (fail-open).
 */
async function fetchPostBadnessMeta(
  manager: AnalyticsDataManager,
  postIds: number[],
): Promise<Map<number, UploadMeta>> {
  const unique = [...new Set(postIds.filter(id => id > 0))].slice(0, 200);
  const map = new Map<number, UploadMeta>();
  if (unique.length === 0) return map;
  try {
    const query = `id:${unique.join(',')} status:any`;
    const url =
      `/posts.json?tags=${encodeURIComponent(query)}` +
      `&limit=${unique.length}` +
      '&only=id,is_deleted,is_flagged,score,tag_string_meta';
    const rows = await manager.rateLimiter.fetch(url).then(r => r.json());
    if (Array.isArray(rows)) {
      for (const p of rows as Array<{
        id?: number;
        is_deleted?: boolean;
        is_flagged?: boolean;
        score?: number;
        tag_string_meta?: string;
      }>) {
        if (p.id !== undefined) {
          map.set(p.id, {
            isDeleted: !!p.is_deleted,
            isFlagged: !!p.is_flagged,
            score: p.score,
            metaTags: p.tag_string_meta,
          });
        }
      }
    }
  } catch (e: unknown) {
    log.warn('Post badness lookup failed', {count: unique.length, error: e});
  }
  return map;
}

/**
 * Fetches one activity feed type as `{type, ts}` segments. `ts` prefers
 * `updated_at` (merge-window edits land on the latest touch) and falls back
 * to `created_at`. `extra` appends an extra search clause (e.g.
 * `search[is_new]=false`). A failed feed is null, so one dead endpoint does
 * not sink the strip and is still told apart from a feed with nothing in it.
 */
async function fetchActivityType(
  manager: AnalyticsDataManager,
  d: ActivityDescriptor,
  userId: string,
  limit: number,
): Promise<ActivitySegment[] | null> {
  try {
    const url =
      `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
      `${d.extra ? `&${d.extra}` : ''}&limit=${limit}` +
      '&only=id,updated_at,created_at';
    const rows = await fetchRows<FeedRow>(manager, url);
    return rows.map(
      (r: {id?: number; updated_at?: string; created_at?: string}) => ({
        type: d.type,
        ts: Date.parse(r.updated_at ?? r.created_at ?? ''),
        anchorId: r.id, // native record id → `#<prefix>_<id>` scroll target
      }),
    );
  } catch (e: unknown) {
    log.warn('Activity feed fetch failed', {type: d.type, error: e});
    return null;
  }
}

/**
 * Like {@link fetchActivityType} but for commentary: keeps each segment's
 * `post_id`, looks up those posts' upload times, and drops the
 * upload-coupled v1 commentary versions (see
 * {@link filterUploadCoupledCommentary}).
 */
async function fetchCommentaryActivity(
  manager: AnalyticsDataManager,
  d: ActivityDescriptor,
  userId: string,
  limit: number,
): Promise<ActivitySegment[] | null> {
  try {
    const url =
      `${d.endpoint}?search[${d.param}]=${encodeURIComponent(userId)}` +
      `&limit=${limit}&only=id,post_id,updated_at,created_at`;
    const rows = await fetchRows<FeedRow>(manager, url);
    const segments: CommentarySegment[] = rows.map(
      (r: {
        id?: number;
        post_id?: number;
        updated_at?: string;
        created_at?: string;
      }) => ({
        type: 'commentary',
        postId: r.post_id ?? -1,
        ts: Date.parse(r.updated_at ?? r.created_at ?? ''),
        anchorId: r.id, // commentary version id → #artist_commentary_version_<id>
      }),
    );
    const uploadTimes = await fetchPostUploadTimes(
      manager,
      segments.map(s => s.postId),
    );
    return filterUploadCoupledCommentary(segments, uploadTimes);
  } catch (e: unknown) {
    log.warn('Activity feed fetch failed', {type: 'commentary', error: e});
    return null;
  }
}

/**
 * Maps post ids → upload time (epoch ms, from `created_at`) in one
 * `status:any` batch query (`id:` comma list so deleted uploads still
 * resolve). Used to detect upload-coupled commentary. Capped at the
 * `/posts.json` limit (200); any commentary beyond that is simply kept
 * (fail-open). Returns an empty map on no ids or failure.
 */
async function fetchPostUploadTimes(
  manager: AnalyticsDataManager,
  postIds: number[],
): Promise<Map<number, number>> {
  const unique = [...new Set(postIds.filter(id => id > 0))].slice(0, 200);
  const map = new Map<number, number>();
  if (unique.length === 0) return map;
  try {
    const query = `id:${unique.join(',')} status:any`;
    const url =
      `/posts.json?tags=${encodeURIComponent(query)}` +
      `&limit=${unique.length}&only=id,created_at`;
    const rows = await manager.rateLimiter.fetch(url).then(r => r.json());
    if (Array.isArray(rows)) {
      for (const p of rows as Array<{id?: number; created_at?: string}>) {
        const ts = Date.parse(p.created_at ?? '');
        if (p.id !== undefined && Number.isFinite(ts)) map.set(p.id, ts);
      }
    }
  } catch (e: unknown) {
    log.warn('Post upload-time lookup failed', {
      count: unique.length,
      error: e,
    });
  }
  return map;
}
