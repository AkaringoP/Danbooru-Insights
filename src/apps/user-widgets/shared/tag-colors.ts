/**
 * The colours of the tags in the dashboard's charts: a tag has one colour in
 * all of them, so a copyright found in the pie is found again in Taste
 * Timeline.
 */

/**
 * In the order they are given out: neighbours differ in hue, to a colour
 * blind eye too, and each is dark enough for white text on it.
 */
export const TAG_COLORS = [
  '#c2185b',
  '#1565c0',
  '#00796b',
  '#5e35b1',
  '#d84315',
  '#2e7d32',
  '#6d4c41',
  '#8e24aa',
  '#8a6d00',
  '#546e7a',
  '#00838f',
  '#b71c1c',
] as const;

/** What is not drawn as a tag of its own: Others. */
export const OTHERS_COLOR = '#9e9e9e';

/** The colours of `tags`, in their order. */
export type TagColors = (kind: string, tags: readonly string[]) => string[];

/**
 * The colours of one dashboard open. A tag asked for before keeps its colour,
 * and a new one takes the first that no tag of its `kind` has. With all of
 * them given out it takes one its own chart does not show.
 */
export function createTagColors(): TagColors {
  const given = new Map<string, Map<string, string>>();
  return (kind, tags) => {
    const known = given.get(kind) ?? new Map<string, string>();
    given.set(kind, known);
    const here = new Set(tags.map(tag => known.get(tag)));
    return tags.map((tag, i) => {
      const had = known.get(tag);
      if (had) return had;
      const taken = new Set(known.values());
      const color =
        TAG_COLORS.find(c => !taken.has(c)) ??
        TAG_COLORS.find(c => !here.has(c)) ??
        TAG_COLORS[i % TAG_COLORS.length];
      known.set(tag, color);
      here.add(color);
      return color;
    });
  };
}
