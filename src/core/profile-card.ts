/**
 * The profile card at the top of the preview popover: who the
 * user is at a glance, over a picture of their character.
 *
 * Three sources, by what the viewer can get:
 * - the synced rows (no request but the picture's), when they qualify for
 *   the local pies;
 * - else, for a logged-in viewer, two reports (`user:X status:any`: by
 *   month, by rating);
 * - else, for a logged-out viewer (reports need a login), four counts for
 *   the ratings, and no monthly trend.
 *
 * The picture is the user's best-scored rating:g upload of their signature
 * character alone, a `solo` one first (`core/character-picture.ts`), that is
 * not deleted, pending, flagged or banned; failing that, their best-scored
 * such upload of any character (synced rows only). Without a signature
 * character their main one stands in (`core/main-character.ts`), the logo
 * where no upload is of it alone. A user without either gets Danbooru's logo:
 * the character most uploaded says little of one user. Without synced rows both come from Danbooru
 * (`core/remote-signature.ts`). Everything here is pure but
 * {@link loadProfileCard}, which sends its requests through what it is given.
 */
import type {HistoryEntry, PostRecord} from '../types';
import {getBestThumbnailUrl} from '../utils';
import {shownPicture, type PictureReply} from './character-picture';
import {findWork, type CopyrightShare} from './character-work';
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
import {findMainCharacter} from './main-character';
import {
  ORIGINAL_MIN_UPLOADS,
  type BadgeOriginal,
  type BadgeSignature,
} from './signature-badges';
import {
  RELATED_SAMPLE,
  remoteCharacters,
  remotePictures,
  type RemoteCharacters,
  type RemoteSignatureRequests,
} from './remote-signature';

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

/** Whether `a` ranks above `b`: Danbooru's `order:score`, newer on a tie. */
export function ranksAbove(a: CardCandidate, b: CardCandidate): boolean {
  return a.score !== b.score ? a.score > b.score : a.id > b.id;
}

/** Adds `c` to the best-first `list`, keeping {@link CANDIDATES_KEPT}. */
function keepBest(list: CardCandidate[], c: CardCandidate): void {
  if (list.some(x => x.id === c.id)) return;
  let at = list.findIndex(x => ranksAbove(c, x));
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

/**
 * The monthly uploads line, or why there is none. Its months are whole
 * ones ({@link wholeMonths}).
 */
export type CardTrend =
  | {state: 'ready'; months: HistoryEntry[]}
  | {state: 'locked'}
  | {state: 'failed'};

/**
 * The number of the rule the card is made by. A card kept under another
 * number (10: the monthly line ran into the month in progress; 9: before
 * the original badge; 8: before a large tag's signature share was eased; 7:
 * before the badges; 5: before the main character; none: a card that gave
 * the deleted share) is made again, so an update shows at once and not a
 * cache's time later.
 */
export const PROFILE_CARD_RULE = 11;

/**
 * A signature character's uploads by the user and posts on Danbooru, and how
 * many signature characters the user has: what the card's badges are for.
 */
type CardSignature = BadgeSignature;

/** How many uploads a tag has, a count or an estimate. */
interface CardUploads {
  count: number;
  estimated: boolean;
}

export interface ProfileCardData {
  /** {@link PROFILE_CARD_RULE} as it was when the card was made. */
  rule?: number;
  /** The state it was made from (`cardRowsMark`): of another, it is made again. */
  madeFrom?: string;
  /**
   * The user's character (a tag name), if any: their signature character
   * ({@link signature}), else their main one ({@link mainUploads}), else the
   * one they upload most.
   */
  character: string | null;
  /**
   * `character` is Signature Characters' lead: the one whose posts on
   * Danbooru are in large part this user's, which says more of the user
   * than the character everybody uploads most of. Its uploads, of its posts
   * on Danbooru.
   */
  signature?: CardSignature;
  /**
   * `character` is the user's main one, a large part of their uploads: how
   * many are of it. Only without a signature character.
   */
  mainUploads?: CardUploads;
  /**
   * The user's uploads of the copyright `original` among all of theirs, for
   * the badge; left out when they are too few to earn it or not known.
   */
  original?: BadgeOriginal;
  /**
   * The work the signature or main character is from (`findWork`), null when
   * their uploads name none; without either character, the copyright the user
   * uploads most (a tag name), if any.
   */
  copyright: string | null;
  /**
   * The uploads of the most uploaded copyright, which the card gives for a user
   * without a signature or a main character; null when they are not known.
   */
  copyrightUploads: CardUploads | null;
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
  /** The copyrights on the uploads of a character. */
  copyrightsOf(character: string): CopyrightShare[];
  /** The uploads of a character alone, in groups (`pickSignaturePictures`). */
  picturesOf(character: string): Promise<number[][]>;
}

/** What {@link loadProfileCard} sends its requests through. */
export type ProfileCardRequests = RemoteSignatureRequests;

type CharacterSignature = CardSignature & {name: string};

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
  /**
   * Signature Characters' lead character, when the rows give one. Without
   * `local` it is asked of Danbooru instead.
   */
  signature?: CharacterSignature | null;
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

/**
 * `months` without the month in progress: its count is not whole yet, and
 * as the line's last point it would draw a fall at the end of every card.
 * A user whose only month it is keeps it.
 */
export function wholeMonths(
  months: HistoryEntry[],
  now: Date,
  zone: string,
): HistoryEntry[] {
  const current = zonedDayString(now, zone).slice(0, 7);
  const last = months[months.length - 1];
  if (months.length < 2 || !last.date.startsWith(current)) return months;
  return months.slice(0, -1);
}

/** The tags of a `/related_tag.json` reply, in its order. */
function relatedShares(body: unknown): CopyrightShare[] {
  const rows = (body as {related_tags?: unknown} | null)?.related_tags;
  if (!Array.isArray(rows)) return [];
  return (rows as Array<{tag?: {name?: unknown}; frequency?: unknown}>).flatMap(
    row => {
      const name = row?.tag?.name;
      if (typeof name !== 'string' || !name) return [];
      const share = typeof row.frequency === 'number' ? row.frequency : 0;
      return [{name, share}];
    },
  );
}

/** The `/related_tag.json` URL of a search's top copyrights. */
function topCopyrightUrl(query: string): string {
  const params = new URLSearchParams({
    commit: 'Search',
    'search[category]': '3',
    'search[order]': 'Frequency',
    'search[query]': query,
    limit: '10',
  });
  return `/related_tag.json?${params.toString()}`;
}

/** The posts search URL of the picture lookups. */
function postsUrl(tags: string, limit: number, only: string): string {
  const params = new URLSearchParams({tags, limit: String(limit), only});
  return `/posts.json?${params.toString()}`;
}

/** The copyright of works that belong to no franchise. */
const ORIGINAL = 'original';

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
  is_pending?: boolean;
  is_flagged?: boolean;
}

/** The rows of a posts reply; throws on anything but a list. */
function postRows(body: unknown): PostReply[] {
  if (!Array.isArray(body)) throw new Error('Posts reply is not a list');
  return body as PostReply[];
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
 * The character's picture (from synced rows, usually one request). A
 * signature character without one gives way to the best upload of any (synced
 * rows only), a main one to the logo.
 */
async function characterBackground(
  userName: string,
  character: string,
  isSignature: boolean,
  local: CardLocal | null,
  requests: ProfileCardRequests,
): Promise<CardBackground | null> {
  const groups = local
    ? await local.picturesOf(character)
    : await remotePictures(userName, character, requests);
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
  return local && isSignature ? pictureOf(local.best, requests) : null;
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
      months: wholeMonths(
        monthsFromDays(opts.local.days, opts.now, opts.zone),
        opts.now,
        opts.zone,
      ),
    };
  }
  if (opts.anonymous) return {state: 'locked'};
  try {
    const body = await requests.fetchJson(
      buildMonthlyReportUrl(`user:${userName}`, {to: opts.to}, opts.now),
    );
    return {
      state: 'ready',
      months: wholeMonths(
        trimMonthlyCounts(parseMonthlyReport(body), opts.now, opts.zone),
        opts.now,
        opts.zone,
      ),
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

/** The user's most uploaded copyright and its uploads, where known. */
async function topCopyright(
  opts: ProfileCardOptions,
  related: () => Promise<CopyrightShare[]>,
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
  const top = (await related())[0];
  const count = Math.round((top?.share ?? 0) * total);
  return {
    copyright: top?.name ?? null,
    copyrightUploads: count ? {count, estimated: total > RELATED_SAMPLE} : null,
  };
}

/**
 * The uploads of original works: the rows', else one count for a user with
 * enough uploads to earn the badge. Throws when that count was lost.
 */
async function originalUploads(
  userName: string,
  total: number,
  local: CardLocal | null,
  requests: ProfileCardRequests,
): Promise<BadgeOriginal | null> {
  const all = local ? local.local.rows : total;
  if (all < ORIGINAL_MIN_UPLOADS) return null;
  const uploads = local
    ? (local.local.copyrights.get(ORIGINAL) ?? 0)
    : await requests.count(`user:${userName} ${ORIGINAL}`);
  return uploads >= ORIGINAL_MIN_UPLOADS ? {uploads, total: all} : null;
}

type MainCharacter = RemoteCharacters['main'];

/** The user's signature, main and most uploaded characters, where known. */
async function topCharacters(
  userName: string,
  opts: ProfileCardOptions,
  requests: ProfileCardRequests,
  total: number,
): Promise<{
  most: string | null;
  signature: CharacterSignature | null;
  main: MainCharacter;
  partial: boolean;
}> {
  const {local, known, signature = null} = opts;
  if (local) {
    const most = known.character ?? mostCounted(local.local.characters);
    if (signature) return {most, signature, main: null, partial: false};
    const {characters, rows} = local.local;
    try {
      const main = await findMainCharacter(
        [...characters].map(([name, uploads]) => ({name, uploads})),
        rows,
        requests.topLevel,
      );
      return {
        most,
        signature,
        main: main && {...main, estimated: false},
        partial: false,
      };
    } catch {
      return {most, signature, main: null, partial: true};
    }
  }
  try {
    const found = await remoteCharacters(userName, total, requests);
    return {...found, most: known.character ?? found.most};
  } catch {
    return {
      most: known.character,
      signature: null,
      main: null,
      partial: true,
    };
  }
}

/**
 * The copyright the card names: the work of the user's own character or,
 * without one, the copyright they upload most (cached pies, rows, or related
 * tags).
 */
async function cardCopyright(
  userName: string,
  own: string | undefined,
  opts: ProfileCardOptions,
  requests: ProfileCardRequests,
  total: number,
): Promise<
  Pick<ProfileCardData, 'copyright' | 'copyrightUploads'> & {lost: boolean}
> {
  let lost = false;
  const fail = <T>(instead: T) => {
    lost = true;
    return instead;
  };
  const related = (query: string) =>
    requests
      .fetchJson(topCopyrightUrl(query))
      .then(relatedShares)
      .catch(() => fail<CopyrightShare[]>([]));
  if (!own) {
    const top = await topCopyright(
      opts,
      () => related(`user:${userName}`),
      total,
    );
    return {...top, lost};
  }
  const shares =
    opts.local?.copyrightsOf(own) ?? (await related(`user:${userName} ${own}`));
  const work = await findWork(shares, requests.topLevel).catch(() =>
    fail(null),
  );
  return {copyright: work, copyrightUploads: null, lost};
}

/**
 * The parts that wait for the user's characters: which one the card shows,
 * then its copyright and its picture, asked for together.
 */
async function characterParts(
  userName: string,
  opts: ProfileCardOptions,
  requests: ProfileCardRequests,
  total: number,
) {
  const {most, signature, main, partial} = await topCharacters(
    userName,
    opts,
    requests,
    total,
  );
  const own = (signature ?? main)?.name;
  let pictureLost = false;
  const [copyright, background] = await Promise.all([
    cardCopyright(userName, own, opts, requests, total),
    own
      ? characterBackground(
          userName,
          own,
          !!signature,
          opts.local,
          requests,
        ).catch(() => {
          pictureLost = true;
          return null;
        })
      : null,
  ]);
  return {
    character: own ?? most,
    signature,
    main,
    ...copyright,
    background,
    lost: partial || copyright.lost || pictureLost,
  };
}

/**
 * Loads a user's card. A part that fails is left out (and marks the card
 * `partial`, so it is not kept); only a failed picture lookup leaves the
 * logo, as does a user without a signature or a main character. What does
 * not wait for another part is asked at once: the ratings, the monthly line,
 * the original works and the characters, then the chosen character's work and its picture.
 *
 * @param total The user's uploads (the profile's count), for estimating the
 *     top copyright's from its related-tag frequency.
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
  let originalLost = false;
  const [counts, trend, tags, original] = await Promise.all([
    countsPromise,
    trendPromise,
    characterParts(userName, opts, requests, total),
    originalUploads(userName, total, opts.local, requests).catch(() => {
      originalLost = true;
      return null;
    }),
  ]);
  const {signature, main} = tags;
  return {
    rule: PROFILE_CARD_RULE,
    character: tags.character,
    ...(signature
      ? {
          signature: {
            uploads: signature.uploads,
            posts: signature.posts,
            ...(signature.characters === undefined
              ? {}
              : {characters: signature.characters}),
          },
        }
      : {}),
    ...(main
      ? {mainUploads: {count: main.uploads, estimated: main.estimated}}
      : {}),
    ...(original ? {original} : {}),
    copyright: tags.copyright,
    copyrightUploads: tags.copyrightUploads,
    background: tags.background,
    trend,
    ratings: counts.ratings,
    base: counts.base,
    source: opts.local ? 'local' : opts.anonymous ? 'counts' : 'reports',
    partial:
      counts.partial || tags.lost || originalLost || trend.state === 'failed',
  };
}
