/**
 * The Fav_Copy pie (the copyrights of a user's favourites) built from its
 * candidate pool, pure (v10).
 *
 * The pool is what one run learnt: the candidates `/related_tag.json`
 * proposed (top-level copyrights of `ordfav:X`, with their sampled
 * frequency) and each one's exact `fav:X <tag>` count, plus the size of the
 * favourites set. A count Danbooru did not return (a `null` count on a large
 * favourites set, a request lost after its retry) is `null` in the pool: its
 * slice is then estimated from the sample (`frequency × total`) and marked
 * `estimated`, and the next open counts only the `null`s again
 * (`countFavCopyPool` in `AnalyticsDataManager`) instead of the whole pool.
 *
 * The remote Artist pie is built the same way (candidates, frequencies,
 * counts, the uploads as the total), its pool not kept.
 */

import type {DistributionItem} from '../types';
import {selectTopKByCount} from './related-tag-rerank';

/** One candidate copyright of the favourites. */
interface FavCopyCandidate {
  tagName: string;
  /** `/related_tag.json` sampled frequency, 0..1. */
  frequency: number;
  /** Exact `fav:X <tag>` count, `null` while Danbooru has not returned it. */
  count: number | null;
}

/** What a Fav_Copy run learnt, kept beside the pie (`fav_copyright_pool`). */
export interface FavCopyPool {
  /** The favourites set's size (`fav:X`), `null` while not returned. */
  total: number | null;
  candidates: FavCopyCandidate[];
}

/** Slices drawn besides Others. */
const FAV_COPY_SLICES = 10;

/** True while some count of the pool is still missing. */
export function favCopyPoolIncomplete(pool: FavCopyPool): boolean {
  return pool.total === null || pool.candidates.some(c => c.count === null);
}

/**
 * The pie of a pool: the ten candidates with the most favourites (exact
 * counts, else the estimate; a candidate with neither ranks last and is
 * `unknown`), then Others = the favourites − the ten, when the total is
 * known.
 */
export function buildFavCopyItems(pool: FavCopyPool): DistributionItem[] {
  const ranked = pool.candidates.map(c => {
    const estimate =
      c.count === null && pool.total !== null
        ? Math.floor(c.frequency * pool.total)
        : null;
    return {
      name: c.tagName.replace(/_/g, ' '),
      tagName: c.tagName,
      count: c.count ?? estimate ?? 0,
      frequency: c.frequency,
      thumb: null,
      isOther: false,
      ...(c.count === null && estimate !== null ? {estimated: true} : {}),
      ...(c.count === null && estimate === null ? {unknown: true} : {}),
    } as DistributionItem & {tagName: string};
  });
  const items: DistributionItem[] = selectTopKByCount(ranked, FAV_COPY_SLICES);
  if (pool.total !== null) {
    const sum = items.reduce((acc, i) => acc + (i.unknown ? 0 : i.count), 0);
    const others = Math.max(0, pool.total - sum);
    if (others > 0) {
      items.push({
        name: 'Others',
        tagName: '',
        count: others,
        frequency: 0,
        thumb: '',
        isOther: true,
      });
    }
  }
  return items;
}
