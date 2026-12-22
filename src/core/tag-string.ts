/**
 * Danbooru's space-separated tag strings, split. A dashboard's scan of the
 * rows reads the same strings several times over (counts, years, pictures),
 * and most posts share theirs with others, so the last few thousand are
 * kept split.
 */

/** Strings kept split; all are dropped when one more comes in. */
const KEPT = 4096;

const split = new Map<string, readonly string[]>();

/** The distinct tags of a tag string, in order. */
export function tagsOf(tagString: string | undefined): readonly string[] {
  if (!tagString) return [];
  let tags = split.get(tagString);
  if (!tags) {
    tags = [...new Set(tagString.split(/\s+/))].filter(Boolean);
    if (split.size >= KEPT) split.clear();
    split.set(tagString, tags);
  }
  return tags;
}
