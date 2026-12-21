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

/** Which ratings a rating filter lets through. */
export type RatingSelection = Record<RatingKey, boolean>;

/** Every rating on: a filter's starting state. */
export function allRatings(): RatingSelection {
  return {g: true, s: true, q: true, e: true};
}

/** Whether every rating is on. */
export function isAllRatings(sel: RatingSelection): boolean {
  return RATING_KEYS.every(k => sel[k]);
}

/**
 * A rating filter's next state after a click on `key`: with every rating
 * on, the click keeps that one alone; otherwise it turns that one on or
 * off, and turning the last one off turns all four back on. So the first
 * click picks a rating and the next ones add or drop others.
 */
export function nextRatingSelection(
  sel: RatingSelection,
  key: RatingKey,
): RatingSelection {
  if (isAllRatings(sel)) {
    return {g: false, s: false, q: false, e: false, [key]: true};
  }
  const next = {...sel, [key]: !sel[key]};
  return RATING_KEYS.some(k => next[k]) ? next : allRatings();
}
