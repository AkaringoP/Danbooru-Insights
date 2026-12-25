/**
 * The uploaders Uploader Type compares with, counted from the upload archive
 * by the widget's own rules (`src/core/uploader-type-rules.ts`). Pure:
 * `build-uploader-type-sample.ts` reads the files and asks Danbooru.
 */
import {NOT_AN_ARTIST} from '../../src/core/related-tag-rerank.ts';
import {
  hasRareCharacter,
  PLANE_MIN_UPLOADS,
} from '../../src/core/uploader-type-rules.ts';
import type {ArchivedPost} from './day-file.ts';

type PlaneName = 'works' | 'original';

interface KindTally {
  uploads: number;
  /** Uploads per copyright (works) or artist (original works). */
  tags: Map<string, number>;
  /** The uploads the rare ones are a share of. */
  rareOf: number;
  rare: number;
}

export type Tally = Map<number, Record<PlaneName, KindTally>>;

/** The tags that are not rare: characters, and artists. */
export interface KnownTags {
  characters: ReadonlySet<string>;
  artists: ReadonlySet<string>;
}

const emptyKind = (): KindTally => ({
  uploads: 0,
  tags: new Map(),
  rareOf: 0,
  rare: 0,
});

export function countPosts(
  tally: Tally,
  posts: Array<
    Pick<ArchivedPost, 'uploaderId' | 'copyrights' | 'characters' | 'artists'>
  >,
  known: KnownTags,
): void {
  for (const post of posts) {
    let user = tally.get(post.uploaderId);
    if (!user) {
      user = {works: emptyKind(), original: emptyKind()};
      tally.set(post.uploaderId, user);
    }
    const isOriginal = post.copyrights.includes('original');
    const kind = isOriginal ? user.original : user.works;
    const artists = post.artists.filter(name => !NOT_AN_ARTIST.has(name));
    kind.uploads++;
    for (const tag of isOriginal ? artists : post.copyrights) {
      kind.tags.set(tag, (kind.tags.get(tag) ?? 0) + 1);
    }
    if (isOriginal) {
      kind.rareOf++;
      if (artists.some(name => !known.artists.has(name))) kind.rare++;
    } else if (post.characters.length) {
      kind.rareOf++;
      const isRare = (tag: string) => !known.characters.has(tag);
      if (hasRareCharacter(post.characters, isRare)) kind.rare++;
    }
  }
}

/** An uploader's two measures on a plane, and all their uploads. */
export interface Measured {
  id: number;
  uploads: number;
  focus: number;
  rare: number;
}

/** The compared uploaders: all of them, and those on each plane. */
export interface Compared {
  uploads: number[];
  works: Measured[];
  original: Measured[];
}

export function compareUploaders(tally: Tally, minUploads: number): Compared {
  const out: Compared = {
    uploads: [],
    works: [],
    original: [],
  };
  for (const [id, user] of tally) {
    const uploads = user.works.uploads + user.original.uploads;
    if (uploads < minUploads) continue;
    out.uploads.push(uploads);
    for (const plane of ['works', 'original'] as const) {
      const kind = user[plane];
      if (kind.uploads < PLANE_MIN_UPLOADS) continue;
      const most = Math.max(0, ...kind.tags.values());
      out[plane].push({
        id,
        uploads,
        focus: most / kind.uploads,
        rare: kind.rareOf ? kind.rare / kind.rareOf : 0,
      });
    }
  }
  return out;
}

/** The 0th to the 100th percentile: what a place is looked up in. */
export function percentiles(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return Array.from(
    {length: 101},
    (_, i) => sorted[Math.round((i / 100) * (sorted.length - 1))],
  );
}

/** An upload count to two figures: `12,892` → `13,000`. */
export function twoFigures(n: number): number {
  const unit = 10 ** Math.max(0, String(n).length - 2);
  return Math.round(n / unit) * unit;
}

/**
 * The uploaders who asked not to be drawn, from the list kept outside the
 * repository: a user id a line, `#` and what follows it a note, empty lines
 * allowed. Anything else throws: a page that is not the list (an error
 * page, a login form) must not pass for a list of nobody.
 */
export function parseNotDrawn(text: string): Set<number> {
  const ids = new Set<number>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    if (!/^[1-9]\d*$/.test(line)) {
      throw new Error(`The not-drawn list's line ${index + 1} is no user id`);
    }
    ids.add(Number(line));
  });
  return ids;
}
