/**
 * The taste timeline's counts: posts per year, and per year the posts of
 * each copyright and character tag. Pure, fed by the dashboard's one scan of
 * a user's rows (T-501), like the local pies (`core/local-distributions`).
 */
import type {PostRecord} from '../types';
import {countTags} from './local-distributions';

/** Posts per tag in one year. */
type TagCounts = Map<string, number>;

export interface YearTagCounts {
  /** Posts per year (`YYYY`), oldest first. */
  posts: Map<string, number>;
  /** Per year, the posts of each copyright tag. */
  copyrights: Map<string, TagCounts>;
  /** Per year, the posts of each character tag. */
  characters: Map<string, TagCounts>;
}

/** Collects {@link YearTagCounts} one row at a time. */
export interface YearTagCounter {
  add(row: PostRecord): void;
  result(): YearTagCounts;
}

/**
 * A counter for one user's rows, in any order. A row's year is the first
 * four characters of its `created_at`, as written in the viewer's account
 * time zone (the monthly chart's months are read the same way); a row
 * without one is left out. A tag is counted once per post.
 */
export function createYearTagCounter(): YearTagCounter {
  const posts = new Map<string, number>();
  const copyrights = new Map<string, TagCounts>();
  const characters = new Map<string, TagCounts>();

  const yearOf = (into: Map<string, TagCounts>, year: string): TagCounts => {
    let counts = into.get(year);
    if (!counts) {
      counts = new Map();
      into.set(year, counts);
    }
    return counts;
  };

  return {
    add(row: PostRecord): void {
      const year = row.created_at?.slice(0, 4);
      if (!year || !/^\d{4}$/.test(year)) return;
      posts.set(year, (posts.get(year) ?? 0) + 1);
      countTags(yearOf(copyrights, year), row.cpy);
      countTags(yearOf(characters, year), row.chr);
    },
    result(): YearTagCounts {
      const years = [...posts.keys()].sort();
      const copy = (from: Map<string, TagCounts>) =>
        new Map(years.map(y => [y, new Map(from.get(y) ?? [])]));
      return {
        posts: new Map(years.map(y => [y, posts.get(y) ?? 0])),
        copyrights: copy(copyrights),
        characters: copy(characters),
      };
    },
  };
}

/** The tags each year lists as its top: its three most uploaded. */
export const TASTE_TOP_PER_YEAR = 3;
/**
 * Tags looked at per year to find its top three: the most uploaded first,
 * enough to get past the sub-tags among them (`fate/grand_order` under
 * `fate_(series)`) without sending most of a year's tags to the check.
 */
export const TASTE_CANDIDATES_PER_YEAR = 10;
/** At most this many tags get a colour of their own; the rest are Others. */
export const TASTE_MAX_SERIES = 8;

/** One tag's posts in each year, in the timeline's year order. */
interface TasteSeries {
  tag: string;
  counts: number[];
}

/** A tag and its posts in one year. */
export interface TasteTagCount {
  tag: string;
  count: number;
}

/** The timeline of one kind of tag (copyright or character). */
export interface TasteKind {
  /**
   * The tags drawn, at most {@link TASTE_MAX_SERIES}, the largest in all
   * first: the tags that were some year's top, by their highest share of a
   * year when there are more.
   */
  series: TasteSeries[];
  /** Per year, its top tags, most uploaded first (the year's detail). */
  top: TasteTagCount[][];
  /**
   * Per year, the tags whose share of the uploads rose most from the year
   * before, among the year's most uploaded
   * ({@link TASTE_CANDIDATES_PER_YEAR}): those up by {@link TASTE_RISE_MIN}
   * or more, the largest rise first, at most {@link TASTE_TOP_PER_YEAR}.
   * None for the first year, which has no year before.
   */
  rising: TasteRise[][];
  /**
   * Per year, the tags whose share fell clearly from the year before and
   * where that share went; null without such a fall, and for the first
   * year.
   */
  falling: Array<TasteShift | null>;
  /** Per year, how many different tags of the kind its uploads have. */
  tags: number[];
}

/** Each year's most uploaded tags, ranked, then by name. */
/** The least rise of a share that is told: a point of the year's uploads. */
const TASTE_RISE_MIN = 0.01;

/** A tag's uploads in a year and in the year before. */
export interface TasteRise extends TasteTagCount {
  /** Its uploads the year before, 0 when it had none. */
  before: number;
}

/** The least fall of a share that is told: five points of the uploads. */
const TASTE_FALL_MIN = 0.05;

/** How many falls a year's detail names. */
const TASTE_FALLS_PER_YEAR = 2;

/** The falls of a year, and the tags that took their share. */
export interface TasteShift {
  /**
   * The tags down by {@link TASTE_FALL_MIN} or more, among the ten most
   * uploaded of the year before, the largest fall first, at most
   * {@link TASTE_FALLS_PER_YEAR}. `count` is 0 for a tag not uploaded.
   */
  falls: TasteRise[];
  /**
   * Where the share went: the year's largest riser, and the next one when
   * it rose a third as much or more. Empty when nothing rose by
   * {@link TASTE_RISE_MIN}: the share is spread over smaller tags. The
   * uploads are not followed from tag to tag (they cannot be): these are
   * the tags that grew while the others shrank.
   */
  to: string[];
  /** The tags of `to` rose by half of what fell, or more. */
  most: boolean;
}

function rankedTags(counts: Map<string, number> | undefined): TasteTagCount[] {
  return [...(counts ?? [])]
    .map(([tag, count]) => ({tag, count}))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * The tags whose top-level check {@link buildTasteKind} reads: each year's
 * {@link TASTE_CANDIDATES_PER_YEAR} most uploaded, once each.
 */
export function tasteCandidates(byYear: Map<string, Map<string, number>>) {
  const names = new Set<string>();
  for (const counts of byYear.values()) {
    for (const {tag} of rankedTags(counts).slice(
      0,
      TASTE_CANDIDATES_PER_YEAR,
    )) {
      names.add(tag);
    }
  }
  return [...names];
}

/**
 * One kind's timeline from the year counts. A tag is left out when
 * `isTopLevel` says it is not (it implies another tag, as the pies leave
 * out); only a year's {@link TASTE_CANDIDATES_PER_YEAR} most uploaded tags
 * are looked at, as {@link tasteCandidates} lists them.
 *
 * @param years The timeline's years, oldest first.
 * @param posts Each year's posts, for the shares that order the series.
 */
export function buildTasteKind(
  years: readonly string[],
  posts: readonly number[],
  byYear: Map<string, Map<string, number>>,
  isTopLevel: (tag: string) => boolean,
): TasteKind {
  const candidates = years.map(year =>
    rankedTags(byYear.get(year))
      .slice(0, TASTE_CANDIDATES_PER_YEAR)
      .filter(({tag}) => isTopLevel(tag)),
  );
  const top = candidates.map(list => list.slice(0, TASTE_TOP_PER_YEAR));
  const share = (count: number, i: number) =>
    posts[i] > 0 ? count / posts[i] : 0;
  // A tag's uploads in year `i` and the year before, and how far its share
  // of the uploads moved between them.
  const change = (tag: string, i: number) => {
    const count = byYear.get(years[i])?.get(tag) ?? 0;
    const before = byYear.get(years[i - 1])?.get(tag) ?? 0;
    return {tag, count, before, by: share(count, i) - share(before, i - 1)};
  };
  const plain = ({tag, count, before}: TasteRise): TasteRise => ({
    tag,
    count,
    before,
  });
  const risen = years.map((_year, i) =>
    i === 0
      ? []
      : candidates[i]
          .map(({tag}) => change(tag, i))
          .filter(({by}) => by >= TASTE_RISE_MIN)
          .sort((a, b) => b.by - a.by || a.tag.localeCompare(b.tag))
          .slice(0, TASTE_TOP_PER_YEAR),
  );
  const rising = risen.map(list => list.map(plain));
  const falling = years.map((_year, i): TasteShift | null => {
    if (i === 0) return null;
    const falls = candidates[i - 1]
      .map(({tag}) => change(tag, i))
      .filter(({by}) => -by >= TASTE_FALL_MIN)
      .sort((a, b) => a.by - b.by || a.tag.localeCompare(b.tag))
      .slice(0, TASTE_FALLS_PER_YEAR);
    if (falls.length === 0) return null;
    const lead = risen[i][0]?.by ?? 0;
    const takers = risen[i].slice(0, 2).filter(({by}) => by * 3 >= lead);
    const sum = (list: Array<{by: number}>) =>
      list.reduce((total, {by}) => total + Math.abs(by), 0);
    return {
      falls: falls.map(plain),
      to: takers.map(({tag}) => tag),
      most: sum(takers) * 2 >= sum(falls),
    };
  });
  const tags = years.map(year => byYear.get(year)?.size ?? 0);
  const peak = new Map<string, number>();
  top.forEach((list, i) => {
    for (const {tag, count} of list) {
      peak.set(tag, Math.max(peak.get(tag) ?? 0, share(count, i)));
    }
  });
  const kept = [...peak]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TASTE_MAX_SERIES)
    .map(([tag]) => tag);
  const series = kept
    .map(tag => ({
      tag,
      counts: years.map(year => byYear.get(year)?.get(tag) ?? 0),
    }))
    .sort((a, b) => {
      const total = (s: TasteSeries) => s.counts.reduce((x, y) => x + y, 0);
      return total(b) - total(a) || a.tag.localeCompare(b.tag);
    });
  return {series, top, rising, falling, tags};
}

/** A year's highest-scored upload. */
export interface TasteBestPost {
  id: number;
  score: number;
}

/** What the taste timeline draws (`getTasteTimeline`). */
export interface TasteTimeline {
  /** Years with uploads, oldest first. */
  years: string[];
  /** Each year's uploads. */
  posts: number[];
  /** Each year's highest-scored upload, the earliest on a tie. */
  best: Array<TasteBestPost | null>;
  copyright: TasteKind;
  character: TasteKind;
}

/**
 * Each year's highest-scored upload from the scan's points and their day
 * keys (`days[i]` is `points[i]`'s, `YYYY-MM-DD` as stored).
 */
export function bestPostByYear(
  years: readonly string[],
  points: ReadonlyArray<{id: number; d: number; s: number}>,
  days: readonly string[],
): Array<TasteBestPost | null> {
  const best = new Map<string, {id: number; d: number; s: number}>();
  points.forEach((p, i) => {
    const year = days[i]?.slice(0, 4);
    if (!year) return;
    const held = best.get(year);
    if (!held || p.s > held.s || (p.s === held.s && p.d < held.d)) {
      best.set(year, p);
    }
  });
  return years.map(year => {
    const p = best.get(year);
    return p ? {id: p.id, score: p.s} : null;
  });
}
