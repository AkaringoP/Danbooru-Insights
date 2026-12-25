/**
 * The post that pictures each slice of the user dashboard's pies, picked
 * while the synced rows are read: the best scored rating:g upload with the
 * slice's tag, as `user:X <tag> order:score rating:g` finds it; a
 * character's among those with the fewest characters, as that search with
 * `chartags:1` does ({@link picturesBetter}). One `id:`
 * lookup then fetches every picture of a pie, where each used to be a
 * search of its own (26 on a first open, half its time).
 */
import type {PostRecord} from '../types';
import {TAG_FLAG_NAMES} from './post-tag-flags';
import {picturesBetter, ranksAbove, type CardCandidate} from './profile-card';
import {tagsOf} from './tag-string';

export interface BestPosts {
  characters: ReadonlyMap<string, CardCandidate>;
  copyrights: ReadonlyMap<string, CardCandidate>;
  artists: ReadonlyMap<string, CardCandidate>;
  /** By the name of the tag flag (`TAG_FLAG_NAMES`). */
  flags: ReadonlyMap<string, CardCandidate>;
}

/** Collects {@link BestPosts} one row at a time, in any order. */
export function createBestPostPicker(): {
  add(row: PostRecord): void;
  result(): BestPosts;
} {
  const characters = new Map<string, CardCandidate>();
  const copyrights = new Map<string, CardCandidate>();
  const artists = new Map<string, CardCandidate>();
  const flags = new Map<string, CardCandidate>();
  const offer = (
    into: Map<string, CardCandidate>,
    tag: string,
    post: CardCandidate,
    above = ranksAbove,
  ) => {
    const best = into.get(tag);
    if (!best || above(post, best)) into.set(tag, post);
  };
  return {
    add(row) {
      // As the search: deleted and pending posts count, and a banned one
      // has no picture to show.
      if (row.rating !== 'g' || row.is_banned) return;
      const names = tagsOf(row.chr);
      const post = {
        id: row.id,
        score: row.score || 0,
        characters: names.length,
      };
      for (const tag of names) offer(characters, tag, post, picturesBetter);
      for (const tag of tagsOf(row.cpy)) offer(copyrights, tag, post);
      for (const tag of tagsOf(row.art)) offer(artists, tag, post);
      for (const i of row.tf ?? []) {
        const name = TAG_FLAG_NAMES[i];
        if (name) offer(flags, name, post);
      }
    },
    result: () => ({characters, copyrights, artists, flags}),
  };
}

/**
 * The best of the posts `terms` finds: one tag, or tags OR'ed as a search
 * writes them (`~bald ~bald_female`). Null when no post fits.
 */
export function bestPostFor(
  posts: ReadonlyMap<string, CardCandidate>,
  terms: string,
): number | null {
  let best: CardCandidate | null = null;
  for (const term of terms.split(' ')) {
    const post = posts.get(term.replace(/^~/, ''));
    if (post && (!best || ranksAbove(post, best))) best = post;
  }
  return best?.id ?? null;
}
