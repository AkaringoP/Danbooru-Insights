/**
 * Which upload pictures a character (Signature Characters' lead tag, the
 * Character pie's slices, the profile card): one of that character alone,
 * a `solo` one first. The best scored post with a character's tag is often
 * of somebody else, and so is one with few character tags: every post of
 * `sensei_(blue_archive)` has a second one, a form of Sensei
 * (`doodle_sensei_…`) or whoever is drawn with them.
 */
import type {PostVariant} from '../types';
import {getBestThumbnailUrl} from '../utils';

const baseName = (tag: string) => tag.split('_(')[0];

/**
 * Whether a character tag is `tag` itself, seen on its posts: a costume
 * shares its base name, and `forms` are the tags that imply it
 * (`male_rover_(wuthering_waves)` of `rover_(wuthering_waves)`).
 */
export function sameCharacter(
  tag: string,
  forms: ReadonlySet<string> = new Set(),
): (character: string) => boolean {
  const own = new Set([tag, ...forms].map(baseName));
  return character => own.has(baseName(character));
}

/** What a picture lookup's reply is read for. */
export interface PictureReply {
  id?: unknown;
  /** As Danbooru has them now: the synced rows' can be older. */
  score?: unknown;
  tag_count_character?: unknown;
  tag_string_general?: string;
  preview_file_url?: string;
  media_asset?: {variants?: PostVariant[]};
}

/** Whether nobody else is drawn on a post. */
export function isSolo(post: PictureReply | undefined): boolean {
  return (post?.tag_string_general ?? '').split(' ').includes('solo');
}

/**
 * The candidates of a group in the order a search would give them now: the
 * synced rows offered them by their scores as of the sync (a vote does not
 * touch `updated_at`, so the catch-up never brings it), and one vote turns
 * two neighbours round. Fewer character tags first, then the better score;
 * what the reply does not say keeps the order offered.
 */
function byReply<T extends {post: PictureReply}>(shown: T[]): T[] {
  // 0 where either side does not say: the order offered stands.
  const gap = (a: unknown, b: unknown) =>
    typeof a === 'number' && typeof b === 'number' ? a - b : 0;
  return [...shown].sort(
    ({post: a}, {post: b}) =>
      gap(a.tag_count_character, b.tag_count_character) ||
      gap(b.score, a.score),
  );
}

/**
 * The picture among `groups` of candidate posts, best first: from the first
 * group with an image Danbooru gives (a post the viewer may not see has
 * none), its first `solo` post, else its first, in the reply's own order
 * ({@link byReply}).
 */
export function shownPicture(
  groups: readonly (readonly number[])[],
  posts: readonly PictureReply[],
): {id: number; url: string} | null {
  const byId = new Map(posts.map(p => [p.id, p]));
  for (const group of groups) {
    const shown = byReply(
      group.flatMap(id => {
        const post = byId.get(id);
        const url = post ? getBestThumbnailUrl(post) : '';
        return post && url ? [{id, url, post, solo: isSolo(post)}] : [];
      }),
    );
    const best = shown.find(p => p.solo) ?? shown[0];
    if (best) return {id: best.id, url: best.url};
  }
  return null;
}
