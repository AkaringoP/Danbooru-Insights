/**
 * The colours and names of Danbooru's four ratings, shared by the widgets
 * that split uploads by rating (the Rating pie, the monthly chart).
 */

export type RatingKey = 'g' | 's' | 'q' | 'e';

/** The four ratings, from the mildest. */
export const RATING_KEYS: readonly RatingKey[] = ['g', 's', 'q', 'e'];

/** Slice and segment colours. */
export const RATING_COLORS: Record<RatingKey, string> = {
  g: '#28a745',
  s: '#fd7e14',
  q: '#6f42c1',
  e: '#dc3545',
};

/** Human-readable names. */
export const RATING_LABELS: Record<RatingKey, string> = {
  g: 'General',
  s: 'Sensitive',
  q: 'Questionable',
  e: 'Explicit',
};
