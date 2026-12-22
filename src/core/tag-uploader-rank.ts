/**
 * The uploader ranking of one tag, for At a glance's tag cards (v10): who
 * uploaded the most posts of the tag, and where this user stands.
 *
 * One `/reports/posts.json` request (`search[group]=uploader`,
 * `search[group_limit]=200`, the most Danbooru allows) gives the top 200;
 * `/tags.json` gives the tag's post count for the user's share. Pure helpers
 * here; the requests are made by `AnalyticsDataManager.getTagRankCard`.
 *
 * A report row names the uploader by `User#pretty_name` (underscores as
 * spaces) and carries no id, so the user is found by name.
 */
import {MONTHLY_REPORT_FROM} from './monthly-report';

/** Rows asked for: `Aggregatable::MAX_GROUP_LIMIT`. */
export const RANK_GROUP_LIMIT = 200;

/** A user at or above this rank sees the top ten whole. */
const TOP_WHOLE = 10;
/** Rows kept at the top when the user is further down. */
const HEAD_ROWS = 3;
/** Rows shown above and below the user inside the ranking. */
const ABOVE_USER = 3;
const BELOW_USER = 2;
/** Rows kept at the bottom of the list when the user is outside it. */
const TAIL_ROWS = 3;

/** One uploader of the report, ranked in the server's order. */
export interface UploaderRankRow {
  rank: number;
  name: string;
  posts: number;
  isUser: boolean;
}

/** A row of the card, or a gap between rows. */
export type RankLine =
  | {kind: 'row'; row: UploaderRankRow}
  | {kind: 'gap'}
  /** The user, outside the rows the report returned. */
  | {kind: 'outside'; name: string; posts: number | null; limit: number};

/** What the card shows for one tag. */
export interface TagRankCardData {
  tag: string;
  /** The tag's post count (`/tags.json`), or null when it could not be had. */
  tagPosts: number | null;
  /** This user's posts of the tag, or null when unknown. */
  userPosts: number | null;
  ranking:
    | {state: 'ok'; lines: RankLine[]; topPosts: number}
    /** A logged-out viewer: reports need a login, none was sent. */
    | {state: 'locked'}
    /** The report failed (a timeout on a large tag, an error). */
    | {state: 'failed'};
}

/** A user name as a report writes it, for comparison. */
export function normalizeUserName(name: string): string {
  return name.replace(/_/g, ' ').trim().toLowerCase();
}

/** The ranking report's URL: all time, deleted posts included. */
export function buildUploaderRankUrl(tag: string, to: string): string {
  const params = new URLSearchParams({
    'search[tags]': `${tag} status:any`,
    'search[group]': 'uploader',
    'search[group_limit]': String(RANK_GROUP_LIMIT),
    'search[from]': MONTHLY_REPORT_FROM,
    'search[to]': to,
    commit: 'Search',
  });
  return `/reports/posts.json?${params.toString()}`;
}

/** The tag's post count request. */
export function buildTagPostCountUrl(tag: string): string {
  const params = new URLSearchParams({
    'search[name]': tag,
    only: 'name,post_count',
  });
  return `/tags.json?${params.toString()}`;
}

/** Reads `/tags.json`'s reply: the post count of `tag`, or null. */
export function parseTagPostCount(body: unknown, tag: string): number | null {
  if (!Array.isArray(body)) return null;
  for (const t of body) {
    if (!t || typeof t !== 'object') continue;
    const {name, post_count} = t as {name?: unknown; post_count?: unknown};
    if (name === tag && typeof post_count === 'number') return post_count;
  }
  return null;
}

/**
 * Reads the report's rows (`[{uploader, posts}]`, most first). Ties keep
 * the server's order. Throws on a reply that is not a list.
 */
export function parseUploaderReport(
  body: unknown,
  userName: string,
): UploaderRankRow[] {
  if (!Array.isArray(body)) throw new Error('Report reply is not a list');
  const me = normalizeUserName(userName);
  const rows: UploaderRankRow[] = [];
  for (const r of body) {
    if (!r || typeof r !== 'object') continue;
    const {uploader, posts} = r as {uploader?: unknown; posts?: unknown};
    if (typeof uploader !== 'string' || typeof posts !== 'number') continue;
    rows.push({
      rank: rows.length + 1,
      name: uploader,
      posts,
      isUser: normalizeUserName(uploader) === me,
    });
  }
  return rows;
}

const rowLines = (rows: UploaderRankRow[]): RankLine[] =>
  rows.map(row => ({kind: 'row', row}));

/**
 * The lines the card draws (design draft 0.6, 2026-12-20):
 * - the user in the top ten: the top ten;
 * - further down the list: the top three, a gap, three above the user, the
 *   user and two below (fewer at the end of the list);
 * - outside the list: the top three, a gap, the list's last three, a gap
 *   and the user, with `userPosts` (a short list is drawn whole).
 */
export function selectRankLines(
  rows: UploaderRankRow[],
  userName: string,
  userPosts: number | null,
): RankLine[] {
  const at = rows.findIndex(r => r.isUser);
  if (at >= 0 && at < TOP_WHOLE) return rowLines(rows.slice(0, TOP_WHOLE));
  if (at >= 0) {
    // At rank 11 or below, so the rows above the user start past the head.
    return [
      ...rowLines(rows.slice(0, HEAD_ROWS)),
      {kind: 'gap'},
      ...rowLines(rows.slice(at - ABOVE_USER, at + BELOW_USER + 1)),
    ];
  }
  const shown: RankLine[] =
    rows.length <= HEAD_ROWS + TAIL_ROWS
      ? rowLines(rows)
      : [
          ...rowLines(rows.slice(0, HEAD_ROWS)),
          {kind: 'gap'},
          ...rowLines(rows.slice(-TAIL_ROWS)),
        ];
  return [
    ...shown,
    ...(rows.length ? [{kind: 'gap'} as RankLine] : []),
    {
      kind: 'outside',
      name: userName.replace(/_/g, ' '),
      posts: userPosts,
      limit: rows.length,
    },
  ];
}

/** The user's row of the report, if they are in it. */
function userRow(rows: UploaderRankRow[]): UploaderRankRow | null {
  return rows.find(r => r.isUser) ?? null;
}

/** What {@link loadTagRankCard} sends its requests through. */
export interface TagRankRequests {
  /** GETs a JSON reply; throws on an HTTP error. */
  fetchJson(url: string): Promise<unknown>;
  /** Counts `user:<name> <tag>` (asked only when nothing else knows). */
  countUserPosts(): Promise<number>;
}

interface CachedTag {
  at: number;
  tagPosts: Promise<number | null>;
  /** The report's raw reply, or null for a logged-out viewer. */
  report: Promise<unknown> | null;
}

/** Per page: a tag's report and post count, shared by every card of it. */
const tagCache = new Map<string, CachedTag>();
/** Per page: a user's count of a tag, when the report did not hold them. */
const userPostCache = new Map<string, Promise<number | null>>();

/** Forgets every cached card (tests). */
export function clearTagRankCache(): void {
  tagCache.clear();
  userPostCache.clear();
}

function cachedTag(
  tag: string,
  requests: TagRankRequests,
  opts: {anonymous: boolean; to: string; ttlMs: number; now: number},
): CachedTag {
  const hit = tagCache.get(tag);
  if (hit && opts.now - hit.at < opts.ttlMs) return hit;
  const entry: CachedTag = {
    at: opts.now,
    tagPosts: requests
      .fetchJson(buildTagPostCountUrl(tag))
      .then(body => parseTagPostCount(body, tag))
      .catch(() => null),
    report: opts.anonymous
      ? null
      : requests.fetchJson(buildUploaderRankUrl(tag, opts.to)),
  };
  // A failed report is asked again on the next card, not kept.
  entry.report?.catch(() => {
    if (tagCache.get(tag) === entry) tagCache.delete(tag);
  });
  tagCache.set(tag, entry);
  return entry;
}

/**
 * The card of `tag` for `userName`: the report (none for a logged-out
 * viewer) and the tag's post count, cached for the page within `ttlMs`.
 * The user's posts come from the report when they are in it, else from
 * `knownUserPosts` (the local rows), else from one count.
 */
export async function loadTagRankCard(
  tag: string,
  userName: string,
  requests: TagRankRequests,
  opts: {
    anonymous: boolean;
    knownUserPosts: number | null;
    to: string;
    ttlMs: number;
    now?: number;
  },
): Promise<TagRankCardData> {
  const entry = cachedTag(tag, requests, {
    ...opts,
    now: opts.now ?? Date.now(),
  });
  let rows: UploaderRankRow[] | null = null;
  if (entry.report) {
    try {
      rows = parseUploaderReport(await entry.report, userName);
    } catch {
      rows = null;
    }
  }
  const mine = rows ? userRow(rows) : null;
  const userPosts =
    mine?.posts ??
    opts.knownUserPosts ??
    (await userPostsByCount(tag, userName, requests));
  const tagPosts = await entry.tagPosts;
  let ranking: TagRankCardData['ranking'];
  if (!entry.report) ranking = {state: 'locked'};
  else if (!rows) ranking = {state: 'failed'};
  else {
    ranking = {
      state: 'ok',
      lines: selectRankLines(rows, userName, userPosts),
      topPosts: rows[0]?.posts ?? 0,
    };
  }
  return {tag, tagPosts, userPosts, ranking};
}

function userPostsByCount(
  tag: string,
  userName: string,
  requests: TagRankRequests,
): Promise<number | null> {
  const key = `${normalizeUserName(userName)}\n${tag}`;
  let hit = userPostCache.get(key);
  if (!hit) {
    hit = requests.countUserPosts().catch(() => {
      userPostCache.delete(key);
      return null;
    });
    userPostCache.set(key, hit);
  }
  return hit;
}
