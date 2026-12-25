/**
 * The profile card at the top of the preview popover (v10 stage 4): who the
 * user is at a glance, over a picture of the character they upload most.
 *
 * Three sources, by what the viewer can get:
 * - the synced rows (no request but the picture's), when they qualify for
 *   the local pies;
 * - else, for a logged-in viewer, two reports (`user:X status:any`: by
 *   month, by rating);
 * - else, for a logged-out viewer (reports need a login), four counts for
 *   the ratings, and no monthly trend.
 *
 * The picture is the user's best-scored rating:g upload of their top
 * character alone, a `solo` one first (`core/character-picture.ts`), that is
 * not deleted, pending, flagged or banned; failing that, their best-scored
 * such upload of any character; failing that, Danbooru's
 * logo. Everything here is pure but {@link loadProfileCard}, which sends its
 * requests through what it is given.
 */
import type {HistoryEntry, PostRecord} from '../types';
import {getBestThumbnailUrl} from '../utils';
import {
  sameCharacter,
  shownPicture,
  type PictureReply,
} from './character-picture';
import {
  buildMonthlyReportUrl,
  MONTHLY_REPORT_FROM,
  parseGroupReport,
  parseMonthlyReport,
  trimMonthlyCounts,
  zonedDayString,
  type MonthlyCounts,
} from './monthly-report';
import type {LocalDistributions} from './local-distributions';
import {tagsOf} from './tag-string';
import {fitsViewerTagLimit} from './search-terms';

export type CardRating = 'g' | 's' | 'q' | 'e';
export const CARD_RATINGS: readonly CardRating[] = ['g', 's', 'q', 'e'];

/** A picture candidate: a post and its score. */
export interface CardCandidate {
  id: number;
  score: number;
}

/**
 * How many candidates are kept: a banned post, or one with a restricted
 * tag, comes without its image for most viewers, so the next one is tried.
 */
export const CANDIDATES_KEPT = 3;

/**
 * A top character with this many uploads or fewer is no character to
 * picture: the user's best upload of any character is shown instead (a
 * small uploader, for whom this popover is the whole report).
 */
const SMALL_CHARACTER_MAX = 2;

/** Rounds of the `score:>` walk that finds a character's best post. */
const SCORE_ROUNDS = 4;

/** Posts a page of the `score:>` walk asks for (Danbooru's most). */
const WALK_PAGE = 200;

/** Whether `a` ranks above `b`: Danbooru's `order:score`, newer on a tie. */
export function ranksAbove(a: CardCandidate, b: CardCandidate): boolean {
  return a.score !== b.score ? a.score > b.score : a.id > b.id;
}

/** Adds `c` to the best-first `list`, keeping {@link CANDIDATES_KEPT}. */
function keepBest<C extends CardCandidate>(
  list: C[],
  c: C,
  above: (a: C, b: C) => boolean = ranksAbove,
): void {
  if (list.some(x => x.id === c.id)) return;
  let at = list.findIndex(x => above(c, x));
  if (at < 0) at = list.length;
  if (at >= CANDIDATES_KEPT) return;
  list.splice(at, 0, c);
  if (list.length > CANDIDATES_KEPT) list.pop();
}

/** Whether a row can be pictured: rating:g and `status:active`, not banned. */
function picturable(row: PostRecord): boolean {
  return (
    row.rating === 'g' &&
    !row.is_deleted &&
    !row.is_banned &&
    !row.pend &&
    !row.flag
  );
}

/**
 * Collects the picture candidates from the user's rows, one row at a time
 * (the open's one scan of them): the best of any character, best first, at
 * most {@link CANDIDATES_KEPT}.
 */
export function createBackgroundPicker(): {
  add(row: PostRecord): void;
  result(): CardCandidate[];
} {
  const best: CardCandidate[] = [];
  return {
    add(row) {
      if (picturable(row)) keepBest(best, {id: row.id, score: row.score || 0});
    },
    result: () => best,
  };
}

/** The picture behind the card; none means Danbooru's logo. */
interface CardBackground {
  postId: number;
  url: string;
}

/** The monthly uploads line, or why there is none. */
export type CardTrend =
  | {state: 'ready'; months: HistoryEntry[]}
  | {state: 'locked'}
  | {state: 'failed'};

/**
 * The number of the rule the card is made by. A card kept under another
 * number (or none: before v10.2.1, which named the most uploaded character and
 * gave the deleted share) is made again, so an update shows at once and not a cache's time later.
 */
export const PROFILE_CARD_RULE = 3;

/** A signature character's uploads by the user and posts on Danbooru. */
interface CardSignature {
  uploads: number;
  posts: number;
}

export interface ProfileCardData {
  /** {@link PROFILE_CARD_RULE} as it was when the card was made. */
  rule?: number;
  /**
   * The user's character (a tag name), if any: their signature character
   * ({@link signature}), else the one they upload most.
   */
  character: string | null;
  /**
   * `character` is Signature Characters' lead: the one whose posts on
   * Danbooru are in large part this user's, which says more of the user
   * than the character everybody uploads most of. Its uploads, of its posts
   * on Danbooru.
   */
  signature?: CardSignature;
  /** The copyright the user uploads most (a tag name), if any. */
  copyright: string | null;
  /**
   * The uploads of {@link copyright}, which the card gives for a user
   * without a signature character; null when they are not known.
   */
  copyrightUploads: {count: number; estimated: boolean} | null;
  background: CardBackground | null;
  trend: CardTrend;
  /** Uploads per rating; null when they could not be had. */
  ratings: Record<CardRating, number> | null;
  /** What the shares are of: the rows, or the uploads the ratings count. */
  base: number | null;
  /** Where the numbers came from. */
  source: 'local' | 'reports' | 'counts';
  /** A part was lost: shown, but not kept. */
  partial: boolean;
}

/** What the synced rows give the card, when they qualify. */
export interface CardLocal {
  local: LocalDistributions;
  /** Every row's `created_at` day (`YYYY-MM-DD`). */
  days: string[];
  /** The best picturable uploads of any character. */
  best: CardCandidate[];
  /** The uploads of a character alone, in groups (`pickSignaturePictures`). */
  picturesOf(character: string): Promise<number[][]>;
}

/** What {@link loadProfileCard} sends its requests through. */
export interface ProfileCardRequests {
  /** GETs a JSON reply; throws on an HTTP error. */
  fetchJson(url: string): Promise<unknown>;
  /** One `/counts/posts.json` count; throws when it cannot be had. */
  count(tags: string): Promise<number>;
  /** The tags that imply a character's (`fetchSubTagsForParents`). */
  formsOf(character: string): Promise<ReadonlySet<string>>;
}

export interface ProfileCardOptions {
  /** The synced rows' share, or null for a user not (wholly) synced. */
  local: CardLocal | null;
  /** The pies' top character and copyright, when they are cached. */
  known: {
    character: string | null;
    copyright: string | null;
    /** The pie's count of `copyright`, when it has one. */
    copyrightCount?: number;
  };
  /** Signature Characters' lead character, when the rows give one. */
  signature?: (CardSignature & {name: string}) | null;
  /** A logged-out viewer: no reports. */
  anonymous: boolean;
  /** The reports' `to` (a day past today in the account's zone). */
  to: string;
  now: Date;
  /** The account's time zone (IANA), for the current month. */
  zone: string;
}

/** Posts per month from the rows' days, through the current month. */
export function monthsFromDays(
  days: readonly string[],
  now: Date,
  zone: string,
): HistoryEntry[] {
  const counts: MonthlyCounts = new Map();
  for (const day of days) {
    const month = day.slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  if (counts.size) {
    // Run the line up to this month: a user who stopped shows the gap.
    const current = zonedDayString(now, zone).slice(0, 7);
    if (!counts.has(current)) counts.set(current, 0);
  }
  return trimMonthlyCounts(counts, now, zone);
}

/** The tag a `/related_tag.json` reply puts first, or null. */
function topRelatedTag(body: unknown): {
  name: string;
  frequency: number;
} | null {
  const rows = (body as {related_tags?: unknown} | null)?.related_tags;
  if (!Array.isArray(rows)) return null;
  for (const row of rows as Array<{
    tag?: {name?: unknown};
    frequency?: unknown;
  }>) {
    const name = row?.tag?.name;
    if (typeof name === 'string' && name) {
      const frequency = typeof row.frequency === 'number' ? row.frequency : 0;
      return {name, frequency};
    }
  }
  return null;
}

/** The `/related_tag.json` URL of a user's top tags of one category. */
function relatedTagUrl(userName: string, category: 3 | 4): string {
  const params = new URLSearchParams({
    commit: 'Search',
    'search[category]': String(category),
    'search[order]': 'Frequency',
    'search[query]': `user:${userName}`,
    limit: '10',
  });
  return `/related_tag.json?${params.toString()}`;
}

/** The posts search URL of the picture lookups. */
function postsUrl(tags: string, limit: number, only: string): string {
  const params = new URLSearchParams({tags, limit: String(limit), only});
  return `/posts.json?${params.toString()}`;
}

const IMAGE_FIELDS = 'id,score,preview_file_url,media_asset[variants]';
/** Those, and what the choice among a character's uploads reads. */
const ALONE_FIELDS = `${IMAGE_FIELDS},tag_count_character,tag_string_general,is_pending,is_flagged`;

/** The report of the user's uploads by rating, 2005 to `to`. */
function ratingReportUrl(userName: string, to: string): string {
  const params = new URLSearchParams({
    'search[tags]': `user:${userName} status:any`,
    'search[group]': 'rating',
    'search[from]': MONTHLY_REPORT_FROM,
    'search[to]': to,
  });
  return `/reports/posts.json?${params.toString()}`;
}

interface PostReply extends PictureReply {
  score?: unknown;
  tag_string_character?: string;
  is_pending?: boolean;
  is_flagged?: boolean;
}

/** The rows of a posts reply; throws on anything but a list. */
function postRows(body: unknown): PostReply[] {
  if (!Array.isArray(body)) throw new Error('Posts reply is not a list');
  return body as PostReply[];
}

function asCandidate(p: PostReply): CardCandidate | null {
  return typeof p.id === 'number'
    ? {id: p.id, score: typeof p.score === 'number' ? p.score : 0}
    : null;
}

/** The first of `ids` whose reply carries an image the viewer may see. */
function firstPictured(
  ids: readonly number[],
  replies: PostReply[],
): CardBackground | null {
  for (const id of ids) {
    const post = replies.find(p => p.id === id);
    const url = post ? getBestThumbnailUrl(post) : '';
    if (url) return {postId: id, url};
  }
  return null;
}

/** Looks the candidates' images up in one request (`id:a,b,c`). */
async function pictureOf(
  candidates: readonly CardCandidate[],
  requests: ProfileCardRequests,
): Promise<CardBackground | null> {
  if (!candidates.length) return null;
  const ids = candidates.map(c => c.id);
  const body = await requests.fetchJson(
    postsUrl(`id:${ids.join(',')}`, ids.length, IMAGE_FIELDS),
  );
  return firstPictured(ids, postRows(body));
}

/**
 * The best posts `query` finds that `isOwn` lets stand for the character
 * (every character tag of theirs): those with the fewest character tags
 * first (the tag alone, then with one of its forms, as `chartags:1`,
 * `chartags:2` would), the best scored among them. Without `order:score` (a
 * counted term, which would put the search over a logged-out viewer's two):
 * the newest 200, then with `score:>` the best seen, until a page comes back
 * short or without a better one, at most {@link SCORE_ROUNDS} pages.
 */
export async function walkBestScores(
  query: string,
  isOwn: (character: string) => boolean,
  requests: Pick<ProfileCardRequests, 'fetchJson'>,
): Promise<CardCandidate[]> {
  type Counted = CardCandidate & {tags: number};
  const fewerTags = (a: Counted, b: Counted) =>
    a.tags !== b.tags ? a.tags < b.tags : ranksAbove(a, b);
  const best: Counted[] = [];
  let floor: number | null = null;
  for (let round = 0; round < SCORE_ROUNDS; round++) {
    const tags: string = floor === null ? query : `${query} score:>${floor}`;
    const rows = postRows(
      await requests.fetchJson(
        postsUrl(tags, WALK_PAGE, 'id,score,tag_string_character'),
      ),
    );
    for (const row of rows) {
      const tags = tagsOf(row.tag_string_character);
      if (!tags.every(isOwn)) continue;
      const c = asCandidate(row);
      if (c) keepBest(best, {...c, tags: tags.length}, fewerTags);
    }
    if (rows.length < WALK_PAGE || !best.length) break;
    if (floor === best[0].score) break;
    floor = best[0].score;
  }
  return best.map(({id, score}) => ({id, score}));
}

/**
 * The best uploads of one character alone: the `solo` ones, when the viewer's
 * tag limit takes that third term and there are any, else whichever.
 */
async function bestOfCharacter(
  userName: string,
  character: string,
  requests: ProfileCardRequests,
): Promise<CardCandidate[]> {
  const isOwn = sameCharacter(character, await requests.formsOf(character));
  const query = `user:${userName} ${character} rating:g status:active`;
  for (const q of [`${query} solo`, query]) {
    if (!fitsViewerTagLimit(q)) continue;
    const best = await walkBestScores(q, isOwn, requests);
    if (best.length) return best;
  }
  return [];
}

/** The user's best-scored picturable upload of any character, pictured. */
async function bestOfUser(
  userName: string,
  requests: ProfileCardRequests,
): Promise<CardBackground | null> {
  const query = `user:${userName} order:score rating:g status:active`;
  if (!fitsViewerTagLimit(query)) return null;
  const rows = postRows(
    await requests.fetchJson(postsUrl(query, CANDIDATES_KEPT, IMAGE_FIELDS)),
  );
  const ids = rows.map(asCandidate).filter(c => c !== null);
  return firstPictured(
    ids.map(c => c.id),
    rows,
  );
}

/** The picture from the synced rows' candidates (one request, rarely two). */
async function localBackground(
  local: CardLocal,
  character: string | null,
  requests: ProfileCardRequests,
): Promise<CardBackground | null> {
  const posts = character ? (local.local.characters.get(character) ?? 0) : 0;
  if (character && posts > SMALL_CHARACTER_MAX) {
    const groups = await local.picturesOf(character);
    const ids = groups.flat();
    if (ids.length) {
      const replies = postRows(
        await requests.fetchJson(
          postsUrl(`id:${ids.join(',')}`, ids.length, ALONE_FIELDS),
        ),
      );
      const active = replies.filter(p => !p.is_pending && !p.is_flagged);
      const shown = shownPicture(groups, active);
      if (shown) return {postId: shown.id, url: shown.url};
    }
  }
  return pictureOf(local.best, requests);
}

/** The picture without synced rows. */
async function remoteBackground(
  userName: string,
  character: {name: string; posts: number} | null,
  requests: ProfileCardRequests,
): Promise<CardBackground | null> {
  if (character && character.posts > SMALL_CHARACTER_MAX) {
    const found = await pictureOf(
      await bestOfCharacter(userName, character.name, requests),
      requests,
    );
    if (found) return found;
  }
  return bestOfUser(userName, requests);
}

/** The numbers of a card: the ratings, and what they are shares of. */
type CardCounts = Pick<ProfileCardData, 'ratings' | 'base'> & {
  partial: boolean;
};

function ratingsOf(get: (r: CardRating) => number): Record<CardRating, number> {
  return {g: get('g'), s: get('s'), q: get('q'), e: get('e')};
}

function localCounts(local: LocalDistributions): CardCounts {
  return {
    ratings: ratingsOf(r => local.rating[r] ?? 0),
    base: local.rows,
    partial: false,
  };
}

/** One grouped report; a failed one leaves the ratings null. */
async function reportCounts(
  userName: string,
  to: string,
  requests: ProfileCardRequests,
): Promise<CardCounts> {
  const ratings = await requests
    .fetchJson(ratingReportUrl(userName, to))
    .then(body => {
      const map = parseGroupReport(body, 'rating');
      return ratingsOf(r => map.get(r) ?? 0);
    })
    .catch(() => null);
  return {
    ratings,
    base: ratings ? sumRatings(ratings) : null,
    partial: !ratings,
  };
}

/** Four counts, a rating each. */
async function countedCounts(
  userName: string,
  requests: ProfileCardRequests,
): Promise<CardCounts> {
  const all = await Promise.all(
    CARD_RATINGS.map(r =>
      requests.count(`user:${userName} rating:${r}`).catch(() => null),
    ),
  );
  const ratings = all.every(n => n !== null)
    ? ratingsOf(r => all[CARD_RATINGS.indexOf(r)] as number)
    : null;
  return {
    ratings,
    base: ratings ? sumRatings(ratings) : null,
    partial: !ratings,
  };
}

function sumRatings(r: Record<CardRating, number>): number {
  return r.g + r.s + r.q + r.e;
}

/** The monthly line: the rows' days, one report, or locked. */
async function cardTrend(
  userName: string,
  opts: ProfileCardOptions,
  requests: ProfileCardRequests,
): Promise<CardTrend> {
  if (opts.local) {
    return {
      state: 'ready',
      months: monthsFromDays(opts.local.days, opts.now, opts.zone),
    };
  }
  if (opts.anonymous) return {state: 'locked'};
  try {
    const body = await requests.fetchJson(
      buildMonthlyReportUrl(`user:${userName}`, {to: opts.to}, opts.now),
    );
    return {
      state: 'ready',
      months: trimMonthlyCounts(parseMonthlyReport(body), opts.now, opts.zone),
    };
  } catch {
    return {state: 'failed'};
  }
}

/** The tag a map counts most (ties: the first seen), or null. */
function mostCounted(map: Map<string, number>): string | null {
  let best: string | null = null;
  let most = 0;
  for (const [tag, n] of map) {
    if (n > most) {
      best = tag;
      most = n;
    }
  }
  return best;
}

type RelatedTag = ReturnType<typeof topRelatedTag>;

/** The user's most uploaded copyright and its uploads, where known. */
async function topCopyright(
  opts: ProfileCardOptions,
  related: () => Promise<RelatedTag>,
  total: number,
): Promise<Pick<ProfileCardData, 'copyright' | 'copyrightUploads'>> {
  const counted = (copyright: string | null, count: number | undefined) => ({
    copyright,
    copyrightUploads: count ? {count, estimated: false} : null,
  });
  const {known} = opts;
  if (opts.local) {
    const {copyrights} = opts.local.local;
    const name = known.copyright ?? mostCounted(copyrights);
    return counted(name, name ? copyrights.get(name) : undefined);
  }
  if (known.copyright) return counted(known.copyright, known.copyrightCount);
  const top = await related();
  const count = Math.round((top?.frequency ?? 0) * total);
  return {
    copyright: top?.name ?? null,
    copyrightUploads: count ? {count, estimated: true} : null,
  };
}

/** The character the card names: the signature one, else the most uploaded. */
async function topCharacter(
  opts: ProfileCardOptions,
  related: () => Promise<RelatedTag>,
  total: number,
): Promise<{name: string; posts: number} | null> {
  const local = opts.local?.local;
  const name =
    opts.signature?.name ??
    opts.known.character ??
    (local ? mostCounted(local.characters) : null);
  if (name) {
    return {
      name,
      posts: local?.characters.get(name) ?? SMALL_CHARACTER_MAX + 1,
    };
  }
  if (local) return null;
  const top = await related();
  return top && {name: top.name, posts: Math.round(top.frequency * total)};
}

/** The user's top character and copyright: cached pies, rows, or related tags. */
async function topTags(
  userName: string,
  opts: ProfileCardOptions,
  requests: ProfileCardRequests,
  total: number,
) {
  let lost = false;
  const related = (category: 3 | 4) => () =>
    requests
      .fetchJson(relatedTagUrl(userName, category))
      .then(topRelatedTag)
      .catch(() => {
        lost = true;
        return null;
      });
  const copyright = await topCopyright(opts, related(3), total);
  const character = await topCharacter(opts, related(4), total);
  return {character, ...copyright, lost};
}

/**
 * Loads a user's card. A part that fails is left out (and marks the card
 * `partial`, so it is not kept); only a failed picture lookup leaves the
 * logo, as does a user with nothing to picture.
 *
 * @param total The user's uploads (the profile's count), for estimating the
 *     top character's from its related-tag frequency.
 */
export async function loadProfileCard(
  userName: string,
  total: number,
  requests: ProfileCardRequests,
  opts: ProfileCardOptions,
): Promise<ProfileCardData> {
  const countsPromise: Promise<CardCounts> = opts.local
    ? Promise.resolve(localCounts(opts.local.local))
    : opts.anonymous
      ? countedCounts(userName, requests)
      : reportCounts(userName, opts.to, requests);
  const trendPromise = cardTrend(userName, opts, requests);
  const tags = await topTags(userName, opts, requests, total);
  let pictureLost = false;
  const background = await (
    opts.local
      ? localBackground(opts.local, tags.character?.name ?? null, requests)
      : remoteBackground(userName, tags.character, requests)
  ).catch(() => {
    pictureLost = true;
    return null;
  });
  const [counts, trend] = await Promise.all([countsPromise, trendPromise]);
  return {
    rule: PROFILE_CARD_RULE,
    character: tags.character?.name ?? null,
    ...(opts.signature
      ? {
          signature: {
            uploads: opts.signature.uploads,
            posts: opts.signature.posts,
          },
        }
      : {}),
    copyright: tags.copyright,
    copyrightUploads: tags.copyrightUploads,
    background,
    trend,
    ratings: counts.ratings,
    base: counts.base,
    source: opts.local ? 'local' : opts.anonymous ? 'counts' : 'reports',
    partial:
      counts.partial || tags.lost || pictureLost || trend.state === 'failed',
  };
}
