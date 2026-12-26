/**
 * The main character of a user without a signature one, for the profile card
 * and Signature Characters: a character that a large part of their own uploads are of. Signature
 * Characters asks for a share of the character's posts on Danbooru
 * (`core/signature-tags.ts`), which hardly anybody reaches with a character as
 * popular as Hatsune Miku (thousands of uploads, even at the smaller share a
 * large tag takes), whatever part of their uploads she is. Pure.
 *
 * Measured on the upload archive (2025-12-19 to 2026-12-18, the 617 accounts
 * of 200 uploads or more that no character could be a signature of by that
 * year alone): the character uploaded most is 7% of the uploads on the
 * median, and 35 accounts meet both conditions.
 */

/** How many uploads of the character it takes, as a signature does. */
export const MAIN_MIN_UPLOADS = 100;
/** The part of the user's uploads it takes. */
export const MAIN_MIN_SHARE = 0.15;

interface CharacterUploads {
  /** A tag name. */
  name: string;
  uploads: number;
}

/** Whether `uploads` of a character, of the user's `base`, meet both. */
export function isMain(uploads: number, base: number): boolean {
  return uploads >= MAIN_MIN_UPLOADS && uploads / base >= MAIN_MIN_SHARE;
}

/**
 * The character uploaded most of those that meet both conditions, or null.
 * A tag that implies another (a costume, a form) is left out: on uploads
 * that are all of one form the two tie, and the character is the answer.
 *
 * @param base The uploads the share is of.
 * @param topLevel Which of the tags imply no other (`getTopLevelFlags`).
 */
export async function findMainCharacter(
  characters: Iterable<CharacterUploads>,
  base: number,
  topLevel: (names: string[]) => Promise<ReadonlyMap<string, boolean>>,
): Promise<CharacterUploads | null> {
  const enough = [...characters]
    .filter(c => isMain(c.uploads, base))
    .sort((a, b) => b.uploads - a.uploads);
  if (!enough.length) return null;
  const flags = await topLevel(enough.map(c => c.name));
  const main = enough.find(c => flags.get(c.name) !== false);
  return main ? {name: main.name, uploads: main.uploads} : null;
}
