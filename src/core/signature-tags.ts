/**
 * Signature tags: the characters, copyrights and artists whose posts on
 * Danbooru are in large part this user's uploads. The pies ask "what share
 * of the user's uploads is this tag"; this asks "what share of the tag's
 * posts is this user's".
 *
 * A tag is a **signature** tag with {@link SIGNATURE_MIN_UPLOADS} uploads
 * that make up {@link signatureShare} of its posts ({@link SIGNATURE_MIN_SHARE},
 * less for a tag of more than {@link SIGNATURE_EASES_FROM} posts), and **mostly
 * theirs** with {@link NEARLY_ALL_MIN_UPLOADS} uploads that make up
 * {@link NEARLY_ALL_MIN_SHARE} (a tag that is both is a signature tag).
 * Both lists are in the order of the uploads times the share, and the first
 * tag of the first list that has one leads the widget. By uploads alone a
 * tag Danbooru has plenty of from others led (a "player character" tag at
 * 15% before a character at 36%); by share alone a tag of a few posts does.
 * The product needs no scale: a weighted sum of the two hangs on the most
 * uploaded tag, and reorders the others when that one goes.
 *
 * The uploads are counted from the synced rows, deleted ones included: a
 * tag's `post_count` counts its deleted posts too (`Post#update_tag_post_counts`
 * only follows tag changes; danbooru `f7128f8`), so both sides of the share
 * count the same posts. Pure: the row scan feeds {@link createSignatureScan},
 * and `AnalyticsDataManager.getSignatureTags` brings the tags' post counts.
 */
import type {CopyrightShare} from './character-work';
import {isMain} from './main-character';
import type {PostRecord} from '../types';
import {sameCharacter} from './character-picture';
import {tagsOf} from './tag-string';

export const SIGNATURE_MIN_UPLOADS = 100;
/** The share a signature tag needs, up to {@link SIGNATURE_EASES_FROM} posts. */
export const SIGNATURE_MIN_SHARE = 0.1;
/** From this many posts on, a signature tag needs a smaller share. */
export const SIGNATURE_EASES_FROM = 1000;
/** The signature conditions in a few words, for a note. */
export const SIGNATURE_RULE_WORDS = `${SIGNATURE_MIN_UPLOADS}+ uploads, ${SIGNATURE_MIN_SHARE * 100}%+ of the posts, less for a large tag`;
export const NEARLY_ALL_MIN_UPLOADS = 50;
export const NEARLY_ALL_MIN_SHARE = 0.5;
/** A tag is drawn on the map, and its post count asked, from this many uploads. */
export const SIGNATURE_MAP_MIN_UPLOADS = 20;
/**
 * With fewer such tags than this, the map of a kind with nothing listed is
 * filled up to it with the next most uploaded ones, from
 * {@link MAP_FILL_MIN_UPLOADS} uploads: the ones that could get there.
 */
const MAP_FILL_TAGS = 10;
export const MAP_FILL_MIN_UPLOADS = 5;
/** The most tags of a kind whose post counts are asked, by uploads. */
export const SIGNATURE_MAX_TAGS = 250;
/**
 * Posts offered as the lead tag's picture: of a character enough to find a
 * `solo` one among them (a tag the rows do not hold), of another kind the
 * first with an image is shown.
 */
const CHARACTER_PICTURES = 20;
const OTHER_PICTURES = 3;

export const SIGNATURE_KINDS = ['character', 'copyright', 'artist'] as const;
export type SignatureKind = (typeof SIGNATURE_KINDS)[number];

/** Artist tags that name no artist. */
export const NOT_AN_ARTIST = new Set([
  'banned_artist',
  'unknown_artist',
  'anonymous_artist',
]);

/**
 * What the scan keeps of each row: its tags of the three kinds as numbers
 * (`names[n]`), its id and score, and whether it can picture a tag. About
 * seven numbers a row, where the rows themselves are let go after the scan.
 */
export interface SignatureRows {
  /** Tag names by their number. A tag has one category, so one table. */
  names: string[];
  /** Every row's character, copyright and artist tags, one after another. */
  tagIds: number[];
  /**
   * Where each row's lists end in `tagIds`, three a row (characters,
   * copyrights, artists): row `i`'s characters are
   * `tagIds[ends[3i - 1] ?? 0 … ends[3i])`.
   */
  ends: number[];
  postIds: number[];
  scores: number[];
  /** Rating g and not banned: a post anyone can be shown. */
  pictured: boolean[];
  /**
   * Neither deleted nor banned. Signature Characters counts every row (a
   * tag's post count keeps its deleted posts); Uploader Type these alone, as
   * the archive its other uploaders are counted from holds no others.
   */
  live: boolean[];
  /** When each was uploaded, in ms; NaN when the row does not say. */
  times: number[];
  /** The earliest `created_at` of a row with the tag, by the tag's number. */
  first: string[];
}

const KIND_OFFSET: Readonly<Record<SignatureKind, number>> = {
  character: 0,
  copyright: 1,
  artist: 2,
};

/** Collects {@link SignatureRows} one row at a time. */
export function createSignatureScan(): {
  add(row: PostRecord): void;
  result(): SignatureRows;
} {
  const numberOf = new Map<string, number>();
  const rows: SignatureRows = {
    names: [],
    tagIds: [],
    ends: [],
    postIds: [],
    scores: [],
    pictured: [],
    live: [],
    times: [],
    first: [],
  };
  const push = (tagString: string | undefined, at: string) => {
    for (const tag of tagsOf(tagString)) {
      let n = numberOf.get(tag);
      if (n === undefined) {
        n = rows.names.length;
        numberOf.set(tag, n);
        rows.names.push(tag);
        rows.first.push(at);
      } else if (at && (!rows.first[n] || at < rows.first[n])) {
        rows.first[n] = at;
      }
      rows.tagIds.push(n);
    }
    rows.ends.push(rows.tagIds.length);
  };
  return {
    add(row) {
      const at = row.created_at || '';
      push(row.chr, at);
      push(row.cpy, at);
      push(row.art, at);
      rows.postIds.push(row.id);
      rows.scores.push(row.score || 0);
      rows.pictured.push(row.rating === 'g' && !row.is_banned);
      rows.live.push(!row.is_deleted && !row.is_banned);
      rows.times.push(Date.parse(at));
    },
    result: () => rows,
  };
}

/** Calls `visit` with each row's tags of `kind` as a range of `tagIds`. */
export function eachRow(
  rows: SignatureRows,
  kind: SignatureKind,
  visit: (row: number, from: number, to: number) => void,
): void {
  const offset = KIND_OFFSET[kind];
  for (let i = 0; i < rows.postIds.length; i++) {
    const at = 3 * i + offset;
    visit(i, at === 0 ? 0 : rows.ends[at - 1], rows.ends[at]);
  }
}

/** The user's uploads per tag of `kind`, by name. */
export function signatureCounts(
  rows: SignatureRows,
  kind: SignatureKind,
): Map<string, number> {
  const byNumber = new Map<number, number>();
  eachRow(rows, kind, (_row, from, to) => {
    for (let k = from; k < to; k++) {
      const n = rows.tagIds[k];
      byNumber.set(n, (byNumber.get(n) ?? 0) + 1);
    }
  });
  const counts = new Map<string, number>();
  for (const [n, count] of byNumber) {
    const name = rows.names[n];
    if (kind === 'artist' && NOT_AN_ARTIST.has(name)) continue;
    counts.set(name, count);
  }
  return counts;
}

/**
 * The tags whose post counts are asked: those with enough uploads for the
 * map, the most uploaded first, {@link SIGNATURE_MAX_TAGS} at most.
 */
export function signatureCandidates(counts: Map<string, number>): string[] {
  return namesByUploads(counts, SIGNATURE_MAP_MIN_UPLOADS).slice(
    0,
    SIGNATURE_MAX_TAGS,
  );
}

/** {@link signatureCandidates}, filled up to {@link MAP_FILL_TAGS}. */
export function mapCandidates(counts: Map<string, number>): string[] {
  const names = signatureCandidates(counts);
  if (names.length >= MAP_FILL_TAGS) return names;
  return namesByUploads(counts, MAP_FILL_MIN_UPLOADS).slice(0, MAP_FILL_TAGS);
}

function namesByUploads(counts: Map<string, number>, least: number): string[] {
  return [...counts]
    .filter(([, uploads]) => uploads >= least)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([name]) => name);
}

/** One tag: the user's uploads of it against its posts on Danbooru. */
export interface SignatureTag {
  name: string;
  uploads: number;
  /** The tag's posts on Danbooru, never below `uploads`. */
  posts: number;
  /** `uploads / posts`, 0 to 1. */
  share: number;
  /** The day of the user's first upload of it (`YYYY-MM-DD`), or ''. */
  first: string;
}

/** One tab of the widget. */
export interface SignatureKindData {
  kind: SignatureKind;
  /** {@link SIGNATURE_MIN_UPLOADS} uploads and {@link SIGNATURE_MIN_SHARE}. */
  signature: SignatureTag[];
  /** {@link NEARLY_ALL_MIN_UPLOADS} and {@link NEARLY_ALL_MIN_SHARE}, not above. */
  nearlyAll: SignatureTag[];
  /**
   * The other tags with a known post count: the map's grey dots. Without a
   * tag in either list, the ones it is filled with ({@link mapCandidates}) too.
   */
  others: SignatureTag[];
  /** Uploads with at least one tag of the two lists. */
  covered: number;
  /**
   * More tags have the map's uploads than are looked at
   * ({@link SIGNATURE_MAX_TAGS}): the tags here are the most uploaded ones.
   */
  capped: boolean;
  /** Without a tag in either list: the one nearest to the conditions. */
  closest: SignatureTag | null;
  /**
   * Characters without a tag in either list: the user's main one, a large
   * part of their own uploads (`core/main-character.ts`), shown in the lead's
   * place. One of `others`.
   */
  main: SignatureTag | null;
  /**
   * The lead tag's (or the main character's) picture: post ids in groups, the best first
   * ({@link pickSignaturePictures}, which the caller of
   * {@link buildSignatureKind} asks once it knows the tag's forms).
   */
  pictureIds: number[][];
}

export interface SignatureData {
  /** The user's rows, the whole the covered uploads are a share of. */
  uploads: number;
  /** A kind without the fields it needs (artists before fields version 4) is absent. */
  kinds: Partial<Record<SignatureKind, SignatureKindData>>;
}

/**
 * The share of a tag's posts a signature tag needs: {@link SIGNATURE_MIN_SHARE}
 * up to {@link SIGNATURE_EASES_FROM} posts, then divided by one more for each
 * tenfold (5% at 10,000 posts, 3.3% at 100,000, 2.5% at a million). At a flat
 * 10% nobody held a tag of a million posts, which would take 100,000 uploads.
 * The uploads it comes to still grow with the tag, so a larger tag is never
 * the easier one. (The user's choice out of seven curves, 2026-12-26: halving
 * with each tenfold, or asking for a fixed uploads × share, left a tag of the
 * largest with ten holders and more in one year of the upload archive.)
 */
export function signatureShare(posts: number): number {
  const tenfolds = Math.log10(posts / SIGNATURE_EASES_FROM);
  return SIGNATURE_MIN_SHARE / (1 + Math.max(0, tenfolds));
}

/** Whether a tag is a signature one. */
export function isSignature(t: SignatureTag): boolean {
  return (
    t.uploads >= SIGNATURE_MIN_UPLOADS && t.share >= signatureShare(t.posts)
  );
}

function isNearlyAll(t: SignatureTag): boolean {
  return t.uploads >= NEARLY_ALL_MIN_UPLOADS && t.share >= NEARLY_ALL_MIN_SHARE;
}

/** What the lists are ordered by. */
const weight = (t: SignatureTag) => t.uploads * t.share;

const byWeight = (a: SignatureTag, b: SignatureTag) =>
  weight(b) - weight(a) || b.uploads - a.uploads || (a.name < b.name ? -1 : 1);

/** The lead tag of a kind: its first signature tag, else nearly-all tag. */
export function leadTag(data: SignatureKindData): SignatureTag | null {
  return data.signature[0] ?? data.nearlyAll[0] ?? null;
}

/** The lead among `tags`, by {@link leadTag}'s rule. */
export function leadOf(tags: readonly SignatureTag[]): SignatureTag | null {
  const first = (listed: (t: SignatureTag) => boolean) =>
    tags.filter(listed).sort(byWeight)[0];
  return first(isSignature) ?? first(isNearlyAll) ?? null;
}

/** Whether a tag is in either list, its conditions times `slack` (1: as is). */
export function mayLead(t: SignatureTag, slack: number): boolean {
  const eased = {...t, uploads: t.uploads / slack, share: t.share / slack};
  return isSignature(eased) || isNearlyAll(eased);
}

/** The tags of `kind` on `row`, as numbers into `rows.names`. */
function tagsOn(rows: SignatureRows, row: number, kind: SignatureKind) {
  const at = 3 * row + KIND_OFFSET[kind];
  return rows.tagIds.slice(at === 0 ? 0 : rows.ends[at - 1], rows.ends[at]);
}

/** The rows with a tag of `kind`. */
function rowsWith(
  rows: SignatureRows,
  kind: SignatureKind,
  tag: string,
): number[] {
  const number = rows.names.indexOf(tag);
  if (number < 0) return [];
  const withTag: number[] = [];
  eachRow(rows, kind, (row, from, to) => {
    for (let k = from; k < to; k++) {
      if (rows.tagIds[k] === number) {
        withTag.push(row);
        return;
      }
    }
  });
  return withTag;
}

/** On how many of the rows `of` each copyright is, by its number. */
function copyrightsOn(rows: SignatureRows, of: number[]): Map<number, number> {
  const uses = new Map<number, number>();
  for (const row of of) {
    for (const c of tagsOn(rows, row, 'copyright')) {
      uses.set(c, (uses.get(c) ?? 0) + 1);
    }
  }
  return uses;
}

/** The copyrights on the user's uploads of a character, as shares of them. */
export function copyrightsOfCharacter(
  rows: SignatureRows,
  character: string,
): CopyrightShare[] {
  const of = rowsWith(rows, 'character', character);
  return [...copyrightsOn(rows, of)].map(([c, uploads]) => ({
    name: rows.names[c],
    share: uploads / of.length,
  }));
}

/**
 * The posts of `withTag` that hold no character but `tag`, in two groups:
 * those of its own work (no copyright but the ones on half or more of the
 * character's uploads), then the rest, crossovers. Its costumes and `forms`
 * are the character ({@link sameCharacter}).
 */
function aloneGroups(
  rows: SignatureRows,
  withTag: number[],
  tag: string,
  forms: ReadonlySet<string>,
): [number[], number[]] {
  const copyrightUse = copyrightsOn(rows, withTag);
  const usual = (c: number) => (copyrightUse.get(c) ?? 0) * 2 >= withTag.length;
  const isOwn = sameCharacter(tag, forms);
  const groups: [number[], number[]] = [[], []];
  for (const row of withTag) {
    const alone = tagsOn(rows, row, 'character').every(c =>
      isOwn(rows.names[c]),
    );
    if (!alone) continue;
    groups[tagsOn(rows, row, 'copyright').every(usual) ? 0 : 1].push(row);
  }
  return groups;
}

/**
 * A tag's picture candidates in groups, the best first (Signature
 * Characters' lead tag; for a character, the Character pie and the profile
 * card too, the card taking only `live` ones). Every one is
 * rating g and not banned, and one of a character is of that character
 * alone ({@link aloneGroups}): the best scored upload of a character is
 * often a crossover or a group picture, and in one with somebody else, solo
 * or not, the other may be the one drawn. Without such a post there is no
 * picture. Within a group the fewer character tags, then the higher score,
 * then the newer post; the lookup
 * takes a group's first `solo` post before its others, so a post of another
 * kind is a group of its own.
 */
export function pickSignaturePictures(
  rows: SignatureRows,
  kind: SignatureKind,
  tag: string,
  forms: ReadonlySet<string> = new Set(),
  {live = false} = {},
): number[][] {
  const withTag = rowsWith(rows, kind, tag);
  // A character's go by how few character tags they carry first: the tag
  // alone, then with one of its forms, as `chartags:1`, `chartags:2` would.
  const tagCount = (row: number) =>
    kind === 'character' ? tagsOn(rows, row, 'character').length : 0;
  const best = (posts: number[], count: number) =>
    posts
      .filter(row => rows.pictured[row] && (!live || rows.live[row]))
      .sort(
        (a, b) =>
          tagCount(a) - tagCount(b) ||
          rows.scores[b] - rows.scores[a] ||
          rows.postIds[b] - rows.postIds[a],
      )
      .slice(0, count)
      .map(row => rows.postIds[row]);

  if (kind !== 'character') {
    return best(withTag, OTHER_PICTURES).map(id => [id]);
  }
  const [home, crossover] = aloneGroups(rows, withTag, tag, forms);
  const first = best(home, CHARACTER_PICTURES);
  const second = best(crossover, CHARACTER_PICTURES - first.length);
  return [first, second].filter(ids => ids.length > 0);
}

/**
 * One kind's lists, from the user's uploads per tag and the tags' post
 * counts. A tag without a known post count, or with one of 0, is left out
 * (it cannot be placed), and so is one `isTopLevel` denies: a tag that implies another
 * (a costume of a character, a part of a series), whose posts its parent
 * counts already, as the pies leave it out.
 */
export function buildSignatureKind(
  kind: SignatureKind,
  rows: SignatureRows,
  sizes: ReadonlyMap<string, number>,
  isTopLevel: (tag: string) => boolean,
): SignatureKindData {
  const counts = signatureCounts(rows, kind);
  const firstOf = new Map<string, string>();
  rows.names.forEach((name, n) => firstOf.set(name, rows.first[n] ?? ''));

  let enough = 0;
  for (const uploads of counts.values()) {
    if (uploads >= SIGNATURE_MAP_MIN_UPLOADS) enough++;
  }
  const tags: SignatureTag[] = [];
  for (const name of mapCandidates(counts)) {
    // No count, or one of 0: a tag renamed since the rows were stored,
    // which Danbooru keeps emptied. Its share would read as 100%.
    const size = sizes.get(name);
    if (!size || !isTopLevel(name)) continue;
    const uploads = counts.get(name) ?? 0;
    const posts = Math.max(size, uploads);
    tags.push({
      name,
      uploads,
      posts,
      share: uploads / posts,
      first: (firstOf.get(name) ?? '').slice(0, 10),
    });
  }

  const signature = tags.filter(isSignature);
  signature.sort(byWeight);
  const nearlyAll = tags
    .filter(t => !isSignature(t) && isNearlyAll(t))
    .sort(byWeight);
  const listed = new Set([...signature, ...nearlyAll]);
  const enoughUploads = (t: SignatureTag) =>
    t.uploads >= SIGNATURE_MAP_MIN_UPLOADS;
  const others = tags.filter(
    t => !listed.has(t) && (listed.size === 0 || enoughUploads(t)),
  );

  const chosen = new Set(
    [...signature, ...nearlyAll].map(t => rows.names.indexOf(t.name)),
  );
  let covered = 0;
  if (chosen.size > 0) {
    eachRow(rows, kind, (_row, from, to) => {
      for (let k = from; k < to; k++) {
        if (chosen.has(rows.tagIds[k])) {
          covered++;
          return;
        }
      }
    });
  }

  const data: SignatureKindData = {
    kind,
    signature,
    nearlyAll,
    others,
    covered,
    capped: enough > SIGNATURE_MAX_TAGS,
    closest: null,
    main: null,
    pictureIds: [],
  };
  if (!leadTag(data)) {
    data.closest =
      [...others].sort(
        (a, b) => progress(b) - progress(a) || byWeight(a, b),
      )[0] ?? null;
    if (kind === 'character') {
      data.main = others
        .filter(t => isMain(t.uploads, rows.postIds.length))
        .reduce<SignatureTag | null>(
          (most, t) => (!most || t.uploads > most.uploads ? t : most),
          null,
        );
    }
  }
  return data;
}

/**
 * The share a tag of `posts` posts needs to be in either list (the map's
 * boundary): the lower of the two conditions' shares at that size, 1 when
 * neither can be met (fewer posts than {@link NEARLY_ALL_MIN_UPLOADS}).
 */
export function shareNeeded(posts: number): number {
  if (posts < NEARLY_ALL_MIN_UPLOADS) return 1;
  const signature = Math.max(
    signatureShare(posts),
    SIGNATURE_MIN_UPLOADS / posts,
  );
  const nearlyAll = Math.max(
    NEARLY_ALL_MIN_SHARE,
    NEARLY_ALL_MIN_UPLOADS / posts,
  );
  return Math.min(1, signature, nearlyAll);
}

/**
 * How much of the uploads a tag of its size takes it has. The lists' weight
 * would not do for the closest tag: it favours a very large tag with
 * thousands of uploads, however many more that one takes.
 */
function progress(t: SignatureTag): number {
  const needed = Math.max(
    NEARLY_ALL_MIN_UPLOADS,
    t.posts * shareNeeded(t.posts),
  );
  return t.uploads / needed;
}
