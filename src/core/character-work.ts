/**
 * The work a character is from, for the profile card. Danbooru does not keep
 * it as such, but every post of a character carries it, so it is the
 * copyright on the user's uploads of the character. Pure.
 *
 * Measured on the upload archive (2025-12-19 to 2026-12-18): of the 2,111
 * characters with 300 posts or more, all but 6 have a copyright on 80% or
 * more of their posts, and on 460 a part and its series are on the same ones
 * (`honkai:_star_rail` and `honkai_(series)`), where the part is the answer.
 */

/** The part of the character's uploads the work is on at least. */
const WORK_MIN_SHARE = 0.5;
/** A copyright on this part of the first one's uploads goes with it. */
const TOGETHER = 0.9;

export interface CopyrightShare {
  /** A tag name. */
  name: string;
  /** The part of the character's uploads it is on, 0 to 1. */
  share: number;
}

/**
 * The character's work among the copyrights on its uploads, or null: the one
 * on most of them, or a part of it that is on nearly as many. The copyrights
 * of crossovers and of single games of a series are on fewer.
 *
 * @param topLevel Which of the tags imply no other (`getTopLevelFlags`).
 */
export async function findWork(
  copyrights: readonly CopyrightShare[],
  topLevel: (names: string[]) => Promise<ReadonlyMap<string, boolean>>,
): Promise<string | null> {
  const ranked = [...copyrights].sort((a, b) => b.share - a.share);
  const first = ranked[0];
  if (!first || first.share < WORK_MIN_SHARE) return null;
  const together = ranked.filter(c => c.share >= TOGETHER * first.share);
  if (together.length === 1) return first.name;
  const flags = await topLevel(together.map(c => c.name));
  const part = together.find(c => flags.get(c.name) === false);
  return (part ?? first).name;
}
