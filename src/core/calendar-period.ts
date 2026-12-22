/**
 * What a calendar period (day, month, year) says of a timestamp, for loops
 * over an account's uploads. `new Date` and its getters look the time zone
 * up each time, a few hundred ms on a phone for 48,000 posts; the uploads
 * come nearly in order, so one lookup serves all of a period's.
 */

export interface CalendarPeriod<T> {
  /** First instant of the period (ms epoch). */
  from: number;
  /** First instant after it. */
  to: number;
  value: T;
}

/** `periodOf(t).value`, asking again only once `t` leaves the last period. */
export function periodLookup<T>(
  periodOf: (t: number) => CalendarPeriod<T>,
): (t: number) => T {
  let last: CalendarPeriod<T> | null = null;
  return t => {
    // An invalid time is in no period, and is not kept as one.
    if (!last || !(t >= last.from && t < last.to)) last = periodOf(t);
    return last.value;
  };
}

/** The browser's calendar year holding `t`. */
export function localYear(t: number): CalendarPeriod<number> {
  const year = new Date(t).getFullYear();
  return {
    from: new Date(year, 0, 1).getTime(),
    to: new Date(year + 1, 0, 1).getTime(),
    value: year,
  };
}
