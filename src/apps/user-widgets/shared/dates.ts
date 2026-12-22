/** Day arithmetic shared by the user dashboard's cards. */

const ONE_DAY_MS = 1000 * 60 * 60 * 24;

/** Whole days from `date` to `today` (0 without a date). */
export function daysSince(date: Date | null, today: Date): number {
  if (!date) return 0;
  return Math.floor((today.getTime() - date.getTime()) / ONE_DAY_MS);
}
