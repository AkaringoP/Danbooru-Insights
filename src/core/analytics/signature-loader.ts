/**
 * Signature Characters and Uploader Type: what the rows give them, and the post
 * counts and names asked for them.
 */
import {shownPicture} from '../character-picture';
import {createLogger} from '../logger';
import {fetchSubTagsForParents} from '../sub-tag-resolver';
import {getTopLevelFlags} from '../top-level-tags';
import {
  buildSignatureKind,
  leadTag,
  mapCandidates,
  pickSignaturePictures,
  signatureCandidates,
  signatureCounts,
  SIGNATURE_KINDS,
  type SignatureData,
  type SignatureTag,
  type SignatureRows,
} from '../signature-tags';
import {
  buildUploaderType,
  uploaderTypeSample,
  type UploaderType,
} from '../uploader-type';
import {classifySyncFetchError} from '../fetch-retry';
import type {TargetUser} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/** Piestats key of the post counts Signature Characters asked for. */
export const SIGNATURE_SIZES_KEY = 'signature_sizes';

/** The same for Uploader Type, a key of its own: the two load together. */
export const UPLOADER_TYPE_SIZES_KEY = 'uploader_type_sizes';

/** How long those post counts stand: a tag's size moves slowly. */
const SIGNATURE_SIZES_TTL_MS = 24 * 60 * 60 * 1000;

/** Tag names per `/tags.json` request (a URL of about 2 kB). */
const SIGNATURE_SIZE_BATCH = 80;

/**
 * Signature Characters' lead character for the profile card, as
 * {@link getSignatureTags} finds it (the same saved post counts, so a
 * dashboard opened that day has asked them already; else up to four
 * `/tags.json` requests). Null without one; undefined when the counts
 * could not be had. Either way the card names the most uploaded
 * character, and the latter is not kept, so the next open asks again.
 */
export async function signatureCharacter(
  manager: AnalyticsDataManager,
  uploaderId: number,
  rows: SignatureRows,
): Promise<(SignatureTag & {characters: number}) | null | undefined> {
  try {
    const names = signatureCandidates(signatureCounts(rows, 'character'));
    if (names.length === 0) return null;
    const [sizes, flags] = await Promise.all([
      manager.tagSizes(SIGNATURE_SIZES_KEY, uploaderId, names),
      getTopLevelFlags(manager.rateLimiter, manager.db, names),
    ]);
    const built = buildSignatureKind(
      'character',
      rows,
      sizes,
      tag => flags.get(tag) !== false,
    );
    const lead = leadTag(built);
    return lead && {...lead, characters: built.signature.length};
  } catch (error: unknown) {
    log.warn('Signature character not found for the card', {error});
    return undefined;
  }
}

/**
 * Signature Characters: the characters, copyrights and artists whose posts
 * on Danbooru are in large part this user's uploads (`core/signature-tags.ts`).
 * The uploads come from the open's one scan of the rows; the tags' post
 * counts from `/tags.json` ({@link SIGNATURE_SIZE_BATCH} names a request,
 * only the tags with enough uploads to be drawn), kept a day in piestats
 * `signature_sizes`; those character and copyright tags are checked as the
 * pies check theirs (a tag that implies another is left out, from the map
 * too; the implication cache is shared, 50 names a request). Null when the rows cannot stand
 * for the uploads ({@link getLocalDistributions}' conditions); the artists
 * are left out below fields version 4. A post count that could not be had
 * throws: a list missing its largest tag would read as the truth.
 */
export async function getSignatureTags(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<SignatureData | null> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId) return null;
  const local = await manager.getLocalDistributions(uploaderId);
  if (!local) return null;
  const withArtists = !!(await manager.getLocalSourceCounts(uploaderId));
  const {signature: rows} = await manager.getRowSnapshot(uploaderId);
  const kinds = SIGNATURE_KINDS.filter(k => k !== 'artist' || withArtists);
  // The characters are shown whether or not one is listed, with the map of
  // who could get there; another kind only when it has a listed tag.
  const candidates = kinds.map(kind => {
    const counts = signatureCounts(rows, kind);
    const names =
      kind === 'character'
        ? mapCandidates(counts)
        : signatureCandidates(counts);
    return {kind, names};
  });
  const sizes = await manager.tagSizes(
    SIGNATURE_SIZES_KEY,
    uploaderId,
    candidates.flatMap(c => c.names),
  );
  const flags = await getTopLevelFlags(
    manager.rateLimiter,
    manager.db,
    candidates.filter(c => c.kind !== 'artist').flatMap(c => c.names),
  );
  const isTopLevel = (tag: string) => flags.get(tag) !== false;
  const data: SignatureData = {uploads: local.rows, kinds: {}};
  for (const kind of kinds) {
    const built = buildSignatureKind(kind, rows, sizes, isTopLevel);
    const lead = leadTag(built) ?? built.main;
    if (lead) {
      // The character pie has usually asked (and kept) these already.
      const forms =
        kind === 'character' ? await manager.formsOf([lead.name]) : null;
      built.pictureIds = pickSignaturePictures(
        rows,
        kind,
        lead.name,
        forms?.get(lead.name),
      );
    }
    data.kinds[kind] = built;
  }
  return data;
}

/**
 * Uploader Type: how far the uploads are of one copyright, and how
 * many have a rare character (`core/uploader-type.ts`). Counted from the
 * open's one scan of the rows, those of the sample's year; the post counts
 * of the characters of up to 1,000 uploads are asked as
 * {@link getSignatureTags} asks its own, and kept a day (none for an
 * account the sample has the measures of). Null when the rows cannot stand
 * for the uploads.
 */
export async function getUploaderType(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
): Promise<UploaderType | null> {
  const uploaderId = parseInt(userInfo.id ?? '0');
  if (!uploaderId || !(await manager.getLocalDistributions(uploaderId))) {
    return null;
  }
  // The original works are read by their artists (fields version 4).
  const withArtists = !!(await manager.getLocalSourceCounts(uploaderId));
  const {signature: rows} = await manager.getRowSnapshot(uploaderId);
  const sample = uploaderTypeSample(rows, withArtists, uploaderId);
  const sizes = await manager.tagSizes(
    UPLOADER_TYPE_SIZES_KEY,
    uploaderId,
    sample.unsized,
  );
  return buildUploaderType(rows, sample, sizes);
}

/** The names of the users with these ids, as Danbooru writes them. */
export async function getUserNames(
  manager: AnalyticsDataManager,
  ids: number[],
): Promise<Map<number, string>> {
  const query = new URLSearchParams({
    'search[id]': ids.join(','),
    only: 'id,name',
    limit: String(ids.length),
  });
  const resp = await manager.rateLimiter.fetch(`/users.json?${query}`, {
    headers: {Accept: 'application/json'},
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const users = (await resp.json()) as Array<{id: number; name: string}>;
  // `User#pretty_name`: an underscore within a name reads as a space.
  return new Map(
    users.map(user => [user.id, user.name.replace(/([^_])_+(?=[^_])/g, '$1 ')]),
  );
}

/**
 * The post counts of `names`, from the day's saved ones and, for the
 * names those lack, from Danbooru. The saved set keeps its day, so a tag
 * that newly needs a count does not put off the others' refresh.
 *
 * A count of 0 is no count: a tag on one of the user's uploads has a post,
 * so a 0 is a tag renamed or aliased since the rows were stored (Danbooru
 * keeps the old name, emptied), and its callers leave such a tag out.
 * The names asked that got no count are saved beside the counts (`none`)
 * and not asked again that day: asked at every open, one lost request
 * for them would fail a call whose counts are all at hand. A 0 saved
 * among the counts (by an older version, without the list) is still asked
 * for.
 *
 * A batch lost to a 429, a 5xx or the network is asked once more. When it
 * is lost again nothing more is sent, what did arrive is saved, so that
 * the next call asks only for the rest, and the call throws: lists and
 * shares made from a part of the counts would read as the truth.
 */
export async function tagSizes(
  manager: AnalyticsDataManager,
  key: typeof SIGNATURE_SIZES_KEY | typeof UPLOADER_TYPE_SIZES_KEY,
  uploaderId: number,
  names: string[],
): Promise<Map<string, number>> {
  const saved = (await manager.getStats(key, uploaderId)) as {
    at: number;
    sizes: Record<string, unknown>;
    none?: unknown;
  } | null;
  const age = saved ? Date.now() - saved.at : -1;
  const fresh = !!saved && age >= 0 && age < SIGNATURE_SIZES_TTL_MS;
  const sizes = new Map<string, number>();
  const keep = (name: unknown, posts: unknown) => {
    if (typeof name === 'string' && typeof posts === 'number' && posts > 0) {
      sizes.set(name, posts);
    }
  };
  if (fresh && saved.sizes && typeof saved.sizes === 'object') {
    for (const [name, posts] of Object.entries(saved.sizes)) {
      keep(name, posts);
    }
  }
  const none = new Set<string>(
    fresh && Array.isArray(saved.none)
      ? saved.none.filter(name => typeof name === 'string')
      : [],
  );
  const missing = [...new Set(names)].filter(
    name => !sizes.has(name) && !none.has(name),
  );
  if (missing.length === 0) return sizes;
  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += SIGNATURE_SIZE_BATCH) {
    batches.push(missing.slice(i, i + SIGNATURE_SIZE_BATCH));
  }
  const ask = async (batch: string[]) => {
    const url =
      `/tags.json?search[name_comma]=${encodeURIComponent(batch.join(','))}` +
      `&only=name,post_count&limit=${batch.length}`;
    const resp = await manager.rateLimiter.fetch(url, {
      headers: {Accept: 'application/json'},
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const list: unknown = await resp.json();
    if (!Array.isArray(list)) throw new Error('Not a list of tags');
    for (const tag of list as Array<{name?: unknown; post_count?: unknown}>) {
      keep(tag?.name, tag?.post_count);
    }
    for (const name of batch) if (!sizes.has(name)) none.add(name);
  };
  let answered = 0;
  let lost: {error: unknown} | null = null;
  await manager.mapConcurrent(batches, 3, async batch => {
    if (lost) return;
    try {
      try {
        await ask(batch);
      } catch (first: unknown) {
        if (classifySyncFetchError(first) === 'fatal') throw first;
        await ask(batch);
      }
      answered++;
    } catch (error: unknown) {
      lost ??= {error};
    }
  });
  if (answered > 0) {
    await manager.saveStats(key, uploaderId, {
      at: fresh ? saved.at : Date.now(),
      sizes: Object.fromEntries(sizes),
      none: [...none],
    });
  }
  if (lost) throw (lost as {error: unknown}).error;
  return sizes;
}

/**
 * The lead tag's picture, in one `id:` lookup: from the first group of
 * posts with an image Danbooru gives (a post the viewer may not see has
 * none), its first `solo` one, else its first.
 */
export async function getSignaturePicture(
  manager: AnalyticsDataManager,
  groups: number[][],
): Promise<{id: number; url: string} | null> {
  const ids = groups.flat();
  if (ids.length === 0) return null;
  const posts = await manager.fetchThumbnailPosts(
    `/posts.json?tags=${encodeURIComponent(`id:${ids.join(',')}`)}` +
      `&limit=${ids.length}&only=id,score,tag_count_character,tag_string_general,preview_file_url,media_asset[variants]`,
  );
  return shownPicture(groups, posts);
}

/** The tags that imply each of `characters`, kept 180 days. */
export function formsOf(manager: AnalyticsDataManager, characters: string[]) {
  return fetchSubTagsForParents(manager.rateLimiter, manager.db, characters);
}
