/**
 * The signature character of a user whose uploads are not synced, or their
 * main one (`core/main-character.ts`), for the profile card: one `/related_tag.json` gives the characters of their uploads
 * with the share of the uploads each is on and, in each tag's record, its
 * posts on Danbooru, which is all that Signature Characters' rule asks
 * (`core/signature-tags.ts`). Danbooru reads {@link RELATED_SAMPLE} posts of a
 * search, picked by their md5: up to that many uploads the shares are exact,
 * above it they are estimates, and the characters that may lead are counted.
 */
import {
  createSignatureScan,
  isSignature,
  leadOf,
  mayLead,
  pickSignaturePictures,
  type SignatureTag,
} from './signature-tags';
import {findMainCharacter} from './main-character';
import {fitsViewerTagLimit} from './search-terms';
import type {PostRecord} from '../types';

/** The posts `/related_tag.json` reads of a search, unless told otherwise. */
export const RELATED_SAMPLE = 5000;
/** How many characters are asked for: a prolific user has thousands. */
const CHARACTERS_ASKED = 250;
/** How many of an estimated list are counted, the likeliest first. */
export const LEADS_COUNTED = 5;
/** How far under the rule an estimate may lie and still be counted. */
const ESTIMATE_SLACK = 0.7;
/** How many uploads of the character the picture is chosen among. */
const PICTURE_POSTS = 200;

/** What the lookups go through. */
export interface RemoteSignatureRequests {
  /** GETs a JSON reply; throws on an HTTP error. */
  fetchJson(url: string): Promise<unknown>;
  /** One `/counts/posts.json` count; throws when it cannot be had. */
  count(tags: string): Promise<number>;
  /** Which of the tags imply no other (`getTopLevelFlags`). */
  topLevel(names: string[]): Promise<ReadonlyMap<string, boolean>>;
  /** The tags that imply a character's (`fetchSubTagsForParents`). */
  formsOf(character: string): Promise<ReadonlySet<string> | undefined>;
}

export interface RemoteCharacters {
  /** The character the user uploads most (a tag name), if any. */
  most: string | null;
  /** With how many signature characters the user has, when that is known. */
  signature: (SignatureTag & {characters?: number}) | null;
  /** Without a signature character: their main one, if any. */
  main: {name: string; uploads: number; estimated: boolean} | null;
  /** A count was lost: the signature character may be another. */
  partial: boolean;
}

interface RelatedReply {
  post_count?: unknown;
  related_tags?: Array<{
    tag?: {name?: unknown; post_count?: unknown};
    frequency?: unknown;
  }>;
}

function signatureTag(name: string, uploads: number, posts: number) {
  const whole = Math.max(posts, uploads);
  return {name, uploads, posts: whole, share: uploads / whole, first: ''};
}

/** The reply's characters, the most uploaded first. */
function relatedCharacters(
  reply: RelatedReply | null,
  uploads: number,
): SignatureTag[] {
  if (!Array.isArray(reply?.related_tags)) return [];
  return reply.related_tags.flatMap(({tag, frequency}) => {
    if (typeof tag?.name !== 'string' || typeof frequency !== 'number') {
      return [];
    }
    const own = Math.round(frequency * uploads);
    return own > 0 && typeof tag.post_count === 'number'
      ? [signatureTag(tag.name, own, tag.post_count)]
      : [];
  });
}

/** The signature character among `all`, the uncertain ones counted. */
async function remoteSignature(
  userName: string,
  all: SignatureTag[],
  exact: boolean,
  requests: RemoteSignatureRequests,
): Promise<Pick<RemoteCharacters, 'signature' | 'partial'>> {
  const near = all.filter(t => mayLead(t, exact ? 1 : ESTIMATE_SLACK));
  if (!near.length) return {signature: null, partial: false};
  const topLevel = await requests.topLevel(near.map(t => t.name));
  const own = near.filter(t => topLevel.get(t.name) !== false);
  if (exact) {
    const lead = leadOf(own);
    const characters = own.filter(isSignature).length;
    return {signature: lead && {...lead, characters}, partial: false};
  }

  const counted = await Promise.all(
    own
      .sort((a, b) => b.uploads * b.share - a.uploads * a.share)
      .slice(0, LEADS_COUNTED)
      .map(t =>
        requests
          .count(`user:${userName} ${t.name}`)
          .then(n => signatureTag(t.name, n, t.posts))
          .catch(() => null),
      ),
  );
  const known = counted.filter(t => t !== null);
  return {signature: leadOf(known), partial: known.length < counted.length};
}

/**
 * The user's characters from Danbooru: the most uploaded, the signature one
 * and, without one, the main one. Throws when the list itself could not be had.
 *
 * @param total The user's uploads, for a reply without its own count.
 */
export async function remoteCharacters(
  userName: string,
  total: number,
  requests: RemoteSignatureRequests,
): Promise<RemoteCharacters> {
  const params = new URLSearchParams({
    commit: 'Search',
    'search[category]': '4',
    'search[order]': 'Frequency',
    'search[query]': `user:${userName}`,
    limit: String(CHARACTERS_ASKED),
  });
  const reply = (await requests.fetchJson(
    `/related_tag.json?${params.toString()}`,
  )) as RelatedReply | null;
  const uploads =
    typeof reply?.post_count === 'number' ? reply.post_count : total;
  const all = relatedCharacters(reply, uploads);
  const most = all[0]?.name ?? null;

  const exact = uploads <= RELATED_SAMPLE;
  const found = await remoteSignature(userName, all, exact, requests);
  const main = found.signature
    ? null
    : await findMainCharacter(all, uploads, requests.topLevel);
  return {most, ...found, main: main && {...main, estimated: !exact}};
}

/**
 * The picture candidates of `character` among the user's uploads, in groups,
 * as `pickSignaturePictures` picks them from synced rows: from the best
 * scored {@link PICTURE_POSTS} of rating g, or, where `order:score` is a term
 * too many for the viewer (logged out), the newest.
 */
export async function remotePictures(
  userName: string,
  character: string,
  requests: RemoteSignatureRequests,
): Promise<number[][]> {
  const query = `user:${userName} ${character} rating:g status:active`;
  const ranked = `${query} order:score`;
  const params = new URLSearchParams({
    tags: fitsViewerTagLimit(ranked) ? ranked : query,
    limit: String(PICTURE_POSTS),
    only: 'id,score,tag_string_character,tag_string_copyright',
  });
  const [body, forms] = await Promise.all([
    requests.fetchJson(`/posts.json?${params.toString()}`),
    requests.formsOf(character),
  ]);
  if (!Array.isArray(body)) throw new Error('Posts reply is not a list');
  const scan = createSignatureScan();
  for (const post of body as Array<Record<string, unknown>>) {
    scan.add({
      id: post.id,
      score: post.score,
      rating: 'g',
      chr: post.tag_string_character,
      cpy: post.tag_string_copyright,
    } as PostRecord);
  }
  return pickSignaturePictures(scan.result(), 'character', character, forms, {
    live: true,
  });
}
