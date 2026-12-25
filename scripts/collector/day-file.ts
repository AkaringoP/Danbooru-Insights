// The upload archive's day files (pure: no I/O).
//
// One file holds the posts Danbooru received on one UTC day, but those
// deleted or banned when the day was read, as columns: `id[i]`, `u[i]`,
// `t[i]`… describe post i. Tags and source hosts are
// written once per file (`tags`, `hosts`) and referred to by index.
//
// Files live under the Recap year they belong to, which runs from
// December 1 to November 30: `2027/2026-12-01.json.gz` is the first day of
// the 2027 Recap.

const DAY_FILE_VERSION = 1;

/** The fields asked of `/posts.json` (`only=`). */
export const COLLECT_POST_FIELDS = [
  'id',
  'uploader_id',
  'approver_id',
  'created_at',
  'updated_at',
  'rating',
  'score',
  'up_score',
  'down_score',
  'fav_count',
  'tag_string_general',
  'tag_string_character',
  'tag_string_copyright',
  'tag_string_artist',
  'tag_string_meta',
  'source',
  'file_ext',
  'file_size',
  'image_width',
  'image_height',
  'is_deleted',
  'is_banned',
  'is_pending',
  'is_flagged',
  'parent_id',
  'has_children',
] as const;

/** A post as `/posts.json` gives it with `COLLECT_POST_FIELDS`. */
export interface ApiPost {
  id: number;
  uploader_id: number;
  approver_id: number | null;
  created_at: string;
  updated_at: string;
  rating: string | null;
  score: number;
  up_score: number;
  down_score: number;
  fav_count: number;
  tag_string_general: string;
  tag_string_character: string;
  tag_string_copyright: string;
  tag_string_artist: string;
  tag_string_meta: string;
  source: string | null;
  file_ext: string;
  file_size: number;
  image_width: number;
  image_height: number;
  is_deleted: boolean;
  is_banned: boolean;
  is_pending: boolean;
  is_flagged: boolean;
  parent_id: number | null;
  has_children: boolean;
}

/** Bits of a post's `st` value. */
export const POST_STATE = {
  pending: 1,
  flagged: 2,
  child: 4,
  parent: 8,
} as const;

export interface DayFile {
  v: number;
  /** The UTC day, `YYYY-MM-DD`. */
  day: string;
  /**
   * When the reading of the day began and ended (ISO, UTC). A post's
   * tags, score and state are as they were at some moment between the two.
   */
  readFrom: string;
  readTo: string;
  /** The day's posts as Danbooru returned them, the left-out ones included. */
  total: number;
  /** Danbooru's own count of them, null when it gave none. */
  count: number | null;
  /** Post ids, ascending. Every other column follows this order. */
  id: number[];
  /** Uploader ids. */
  u: number[];
  /** Approver ids, 0 for none. */
  ap: number[];
  /** Seconds from the day's 00:00 UTC to the upload. */
  t: number[];
  /**
   * The post's `updated_at` when it was read, seconds since the epoch. A
   * later `updated_at` on Danbooru means the post changed since (tags,
   * rating, source, parent or state; a vote does not move it).
   */
  upd: number[];
  /** One rating letter a post (`g` `s` `q` `e`, `?` for none). */
  r: string;
  sc: number[];
  up: number[];
  dn: number[];
  fv: number[];
  /** `POST_STATE` bits. */
  st: number[];
  w: number[];
  h: number[];
  /** File size in bytes. */
  fs: number[];
  /** File extension, an index into `exts`. */
  x: number[];
  /** Source host (`sourceHostOf`), an index into `hosts`. */
  src: number[];
  /** Tags by category, indices into `tags`. */
  a: number[][];
  c: number[][];
  k: number[][];
  m: number[][];
  g: number[][];
  tags: string[];
  hosts: string[];
  exts: string[];
}

const DAY_MS = 86_400_000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function dayStartMs(day: string): number {
  const ms = DAY_PATTERN.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || msToDay(ms) !== day) {
    throw new Error(`Not a day: ${day}`);
  }
  return ms;
}

function msToDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * What a reading of a day is worth against Danbooru's own count of it.
 * `short`: fewer posts than it counts (a short page that was no last page).
 * Without a count (Danbooru gives none when counting takes too long, and
 * keeps that answer five minutes) nothing can be checked: the posts are
 * taken as read (`unchecked`), but no posts at all are not (`empty`: a day
 * of Danbooru has thousands).
 */
export function judgeReading(
  posts: number,
  count: number | null,
): 'whole' | 'short' | 'unchecked' | 'empty' {
  if (count === null) return posts > 0 ? 'unchecked' : 'empty';
  return posts >= count ? 'whole' : 'short';
}

export function nextDay(day: string): string {
  return msToDay(dayStartMs(day) + DAY_MS);
}

/** The days from one day to a later one: 0 for the same day. */
export function daysFrom(day: string, later: string): number {
  return Math.round((dayStartMs(later) - dayStartMs(day)) / DAY_MS);
}

/**
 * The Recap year a day belongs to: December counts for the next year's
 * Recap (2026-12-01 → 2027, 2027-11-30 → 2027).
 */
export function recapYearOf(day: string): number {
  dayStartMs(day);
  const year = Number(day.slice(0, 4));
  return day.slice(5, 7) === '12' ? year + 1 : year;
}

/** A day file's path under the archive's root. */
export function dayFilePath(day: string): string {
  return `${recapYearOf(day)}/${day}.json.gz`;
}

/**
 * The search for one UTC day. The explicit `Z` times make it the same day
 * whatever the viewer's time zone (a bare date is read in the viewer's),
 * and `...` leaves the next midnight out. `status:any` and `date:` are
 * free metatags, so the search fits every viewer's tag limit.
 */
export function daySearch(day: string): string {
  return `date:${day}T00:00:00Z...${nextDay(day)}T00:00:00Z status:any`;
}

/**
 * The newest day old enough to read: `lagDays` whole UTC days before the
 * day `now` is in. Tags, approvals and deletions settle in a post's first
 * days, so a day is read once, after them.
 */
export function latestCollectableDay(now: Date, lagDays: number): string {
  if (!Number.isInteger(lagDays) || lagDays < 1) {
    throw new Error('lagDays must be a whole number of days, 1 or more');
  }
  return msToDay(dayStartMs(msToDay(now.getTime())) - lagDays * DAY_MS);
}

/** The days from `from` to `to`, both included, that `have` lacks. */
export function missingDays(
  from: string,
  to: string,
  have: ReadonlySet<string>,
): string[] {
  const days: string[] = [];
  const end = dayStartMs(to);
  for (let ms = dayStartMs(from); ms <= end; ms += DAY_MS) {
    const day = msToDay(ms);
    if (!have.has(day)) days.push(day);
  }
  return days;
}

/** Hands out one index per distinct string, in first-seen order. */
function createIndex(): {of(value: string): number; values: string[]} {
  const seen = new Map<string, number>();
  const values: string[] = [];
  return {
    values,
    of(value) {
      let index = seen.get(value);
      if (index === undefined) {
        index = values.length;
        seen.set(value, index);
        values.push(value);
      }
      return index;
    },
  };
}

function stateBits(post: ApiPost): number {
  return (
    (post.is_pending ? POST_STATE.pending : 0) |
    (post.is_flagged ? POST_STATE.flagged : 0) |
    (post.parent_id ? POST_STATE.child : 0) |
    (post.has_children ? POST_STATE.parent : 0)
  );
}

/**
 * A source's host: lower case, without `www.`; `''` for no source and `'?'`
 * for one that is not an http(s) URL. The same rule as the userscript's
 * `sourceHostOf` (`src/core/source-sites.ts`), written again here because
 * this file runs in Node as it is, where that module's imports do not
 * resolve; a test holds the two together.
 */
export function sourceHost(source: string | null | undefined): string {
  const text = (source ?? '').trim();
  if (!text) return '';
  if (!/^https?:\/\//i.test(text)) return '?';
  let host: string;
  try {
    host = new URL(text).hostname.toLowerCase();
  } catch {
    return '?';
  }
  if (!host) return '?';
  return host.replace(/^www\./, '').replace(/\.$/, '');
}

function splitTags(tagString: string | null | undefined): string[] {
  return (tagString ?? '').split(' ').filter(Boolean);
}

/**
 * Builds a day's file from the posts Danbooru returned for it, in any
 * order and with repeats (a post can show up on two pages when one is
 * created between them). Deleted and banned posts are counted in `total`
 * and left out. Throws when a post is not of that day: the search was
 * wrong, and a file is never written from a wrong search.
 */
export function toDayFile(
  day: string,
  posts: readonly ApiPost[],
  meta: {readFrom: string; readTo: string; count: number | null},
): DayFile {
  const start = dayStartMs(day);
  const byId = new Map<number, ApiPost>();
  for (const post of posts) byId.set(post.id, post);
  for (const post of byId.values()) {
    const offset = Date.parse(post.created_at) - start;
    if (!(offset >= 0 && offset < DAY_MS)) {
      throw new Error(
        `Post ${post.id} (${post.created_at}) is not of ${day} UTC`,
      );
    }
  }
  const sorted = [...byId.values()]
    .filter(post => !post.is_deleted && !post.is_banned)
    .sort((p, q) => p.id - q.id);
  const secondsOf = (time: string) => Math.floor(Date.parse(time) / 1000);

  const tags = createIndex();
  const hosts = createIndex();
  const exts = createIndex();
  const tagColumn = (pick: (post: ApiPost) => string): number[][] =>
    sorted.map(post => splitTags(pick(post)).map(tag => tags.of(tag)));

  return {
    v: DAY_FILE_VERSION,
    day,
    readFrom: meta.readFrom,
    readTo: meta.readTo,
    total: byId.size,
    count: meta.count,
    id: sorted.map(post => post.id),
    u: sorted.map(post => post.uploader_id),
    ap: sorted.map(post => post.approver_id ?? 0),
    t: sorted.map(post => secondsOf(post.created_at) - start / 1000),
    upd: sorted.map(post => secondsOf(post.updated_at)),
    r: sorted.map(post => post.rating ?? '?').join(''),
    sc: sorted.map(post => post.score),
    up: sorted.map(post => post.up_score),
    dn: sorted.map(post => post.down_score),
    fv: sorted.map(post => post.fav_count),
    st: sorted.map(stateBits),
    w: sorted.map(post => post.image_width),
    h: sorted.map(post => post.image_height),
    fs: sorted.map(post => post.file_size),
    x: sorted.map(post => exts.of(post.file_ext)),
    src: sorted.map(post => hosts.of(sourceHost(post.source))),
    a: tagColumn(post => post.tag_string_artist),
    c: tagColumn(post => post.tag_string_copyright),
    k: tagColumn(post => post.tag_string_character),
    m: tagColumn(post => post.tag_string_meta),
    g: tagColumn(post => post.tag_string_general),
    tags: tags.values,
    hosts: hosts.values,
    exts: exts.values,
  };
}

/** A post read back from a day file. */
export interface ArchivedPost {
  id: number;
  uploaderId: number;
  approverId: number;
  /** The upload, ms since the epoch. */
  createdAt: number;
  /** The post's last change when it was read, ms since the epoch. */
  updatedAt: number;
  rating: string;
  score: number;
  upScore: number;
  downScore: number;
  favCount: number;
  state: number;
  width: number;
  height: number;
  fileSize: number;
  fileExt: string;
  sourceHost: string;
  artists: string[];
  copyrights: string[];
  characters: string[];
  meta: string[];
  general: string[];
}

/** The posts of a day file, in id order. */
export function dayFilePosts(file: DayFile): ArchivedPost[] {
  if (file.v !== DAY_FILE_VERSION) {
    throw new Error(`Day file version ${file.v}, expected ${DAY_FILE_VERSION}`);
  }
  const start = dayStartMs(file.day);
  const names = (indices: number[]): string[] =>
    indices.map(index => file.tags[index]);
  return file.id.map((id, i) => ({
    id,
    uploaderId: file.u[i],
    approverId: file.ap[i],
    createdAt: start + file.t[i] * 1000,
    updatedAt: file.upd[i] * 1000,
    rating: file.r[i],
    score: file.sc[i],
    upScore: file.up[i],
    downScore: file.dn[i],
    favCount: file.fv[i],
    state: file.st[i],
    width: file.w[i],
    height: file.h[i],
    fileSize: file.fs[i],
    fileExt: file.exts[file.x[i]],
    sourceHost: file.hosts[file.src[i]],
    artists: names(file.a[i]),
    copyrights: names(file.c[i]),
    characters: names(file.k[i]),
    meta: names(file.m[i]),
    general: names(file.g[i]),
  }));
}
