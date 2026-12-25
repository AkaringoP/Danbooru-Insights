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
  tag_string_general?: string;
  preview_file_url?: string;
  media_asset?: {variants?: PostVariant[]};
}

/** Whether nobody else is drawn on a post. */
export function isSolo(post: PictureReply | undefined): boolean {
  return (post?.tag_string_general ?? '').split(' ').includes('solo');
}

/**
 * The picture among `groups` of candidate posts, best first: from the first
 * group with an image Danbooru gives (a post the viewer may not see has
 * none), its first `solo` post, else its first.
 */
export function shownPicture(
  groups: readonly (readonly number[])[],
  posts: readonly PictureReply[],
): {id: number; url: string} | null {
  const byId = new Map(posts.map(p => [p.id, p]));
  for (const group of groups) {
    const shown = group.flatMap(id => {
      const post = byId.get(id);
      const url = post ? getBestThumbnailUrl(post) : '';
      return url ? [{id, url, solo: isSolo(post)}] : [];
    });
    const best = shown.find(p => p.solo) ?? shown[0];
    if (best) return {id: best.id, url: best.url};
  }
  return null;
}
