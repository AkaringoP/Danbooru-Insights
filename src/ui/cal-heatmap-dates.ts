/**
 * cal-heatmap converts every timestamp it meets to its time zone anew
 * (`DateHelper#date`, dayjs' `tz`, a `toLocaleString` each): some 1,750 for
 * one year of the contribution graph, nearly a third of a profile page's
 * main thread time, for a few hundred different days. This keeps each
 * answer. A dayjs object never changes, so sharing one is safe.
 */
interface DateHelper {
  date(d?: unknown): unknown;
  timezone?: unknown;
  locale?: unknown;
}

export function keepCalHeatmapDates(cal: {dateHelper?: unknown}): void {
  const helper = cal.dateHelper as DateHelper | undefined;
  // A field of the library, not of its documented API.
  if (typeof helper?.date !== 'function') return;
  const convert = helper.date.bind(helper);
  const known = new Map<number | string, unknown>();
  let timezone = helper.timezone;
  let locale = helper.locale;
  helper.date = d => {
    // A painting sets both before it asks for a date.
    if (helper.timezone !== timezone || helper.locale !== locale) {
      known.clear();
      timezone = helper.timezone;
      locale = helper.locale;
    }
    const key = d instanceof Date ? d.getTime() : d;
    if (typeof key !== 'number' && typeof key !== 'string') return convert(d);
    let date = known.get(key);
    if (date === undefined) {
      date = convert(d);
      known.set(key, date);
    }
    return date;
  };
}
