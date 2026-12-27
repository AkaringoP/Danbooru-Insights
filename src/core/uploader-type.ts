/**
 * Uploader Type: how an account uploads, not what. Its uploads are
 * two kinds, each with a plane of its own:
 *
 * - **franchise works** (uploads without the `original` copyright): *focus* is
 *   the share that has the most uploaded copyright, *rare* the share of those
 *   with a character that have one of fewer than {@link RARE_POSTS} posts;
 * - **original works**, where a copyright and a character say nothing:
 *   *focus* is the share by the most uploaded artist, *rare* the share by an
 *   artist of fewer than {@link RARE_ARTIST_POSTS} posts.
 *
 * The account is placed among the uploaders of the sample's year
 * (`uploader-type-sample.ts`) by its own uploads of that year, but the deleted
 * and the banned ones (the archive the others are counted from holds
 * neither): counted over all time, it stood elsewhere on its own chart than
 * on everybody else's, and the uploaders similar to it did not find it
 * similar to them. With too few uploads that year it is placed by all of
 * them. On each plane the middle uploader on each measure cuts four types. A
 * plane needs {@link PLANE_MIN_UPLOADS} uploads of its kind; the one with
 * more uploads is the account's first. Pure:
 * `AnalyticsDataManager.getUploaderType` brings the rows and the post counts.
 */
import {
  eachRow,
  NOT_AN_ARTIST,
  signatureCounts,
  type SignatureKind,
  type SignatureRows,
} from './signature-tags';
import {
  hasRareCharacter,
  PLANE_MIN_UPLOADS,
  RARE_ARTIST_POSTS,
  RARE_POSTS,
} from './uploader-type-rules';
import {UPLOADER_TYPE_SAMPLE} from './uploader-type-sample';

/**
 * Uploads of a kind whose tags are looked up, spread over all of them: the
 * share is then within about 3 points, for up to a dozen requests a kind
 * (a median of 5 for the two) instead of a hundred on a large account.
 */
const SAMPLED_UPLOADS = 1000;
/** Nearer than this to the middle uploader, a measure is about the middle. */
const ABOUT_MIDDLE = 0.08;

export type UploaderTypeName = 'Explorer' | 'Archivist' | 'Curator' | 'Devotee';
export type TypePlaneName = 'works' | 'original';

/** A measure and its place among the sample: 0 the least, 1 the most. */
export interface TypeMeasure {
  share: number;
  place: number;
  /** The middle uploader's share. */
  typical: number;
}

/** One kind of the account's uploads on its plane. */
export interface TypePlane {
  plane: TypePlaneName;
  /** The uploads of this kind. */
  uploads: number;
  type: UploaderTypeName;
  /**
   * The types the account is near, in the plane's order: its own alone, the
   * two of a line it is close to, or all four in the middle of the plane.
   */
  near: UploaderTypeName[];
  /** The most uploaded copyright (or artist), null without one. */
  tag: string | null;
  focus: TypeMeasure;
  rare: TypeMeasure;
}

/** The uploads an account is placed by: the sample's year's, or all. */
type TypePeriod = 'year' | 'all';

export interface UploaderType {
  /** `all` for an account with too few uploads in the sample's year. */
  period: TypePeriod;
  /** The uploads counted: those of the period neither deleted nor banned. */
  uploads: number;
  /**
   * The planes the account has the uploads for, the larger kind first. None
   * when neither kind has {@link PLANE_MIN_UPLOADS}.
   */
  planes: TypePlane[];
  /**
   * The original works have the uploads for a plane, but the rows do not
   * hold their artists yet (before fields version 4): without a plane, that
   * is no account with too few uploads.
   */
  unread?: boolean;
}

/** The tag kind a plane is read by. */
const RARE_KIND: Readonly<Record<TypePlaneName, SignatureKind>> = {
  works: 'character',
  original: 'artist',
};
const RARE_BELOW: Readonly<Record<TypePlaneName, number>> = {
  works: RARE_POSTS,
  original: RARE_ARTIST_POSTS,
};

/** An account's measures in the sample, on each plane it is on. */
type OwnEntries = Partial<Record<TypePlaneName, {focus: number; rare: number}>>;

/**
 * What everybody else's chart draws the account by. A tag's post count goes
 * on growing after the sample is made, so counting its uploads again could
 * put it beside its own dot.
 */
function ownEntries(own: number): OwnEntries {
  const found: OwnEntries = {};
  for (const plane of ['works', 'original'] as const) {
    const entry = UPLOADER_TYPE_SAMPLE[plane].entries.find(
      ([id]) => id === own,
    );
    if (entry) found[plane] = {focus: entry[2], rare: entry[3]};
  }
  return found;
}

/** The uploads of one kind looked at for rare tags. */
interface PlaneRows {
  /** Every row of the kind. */
  all: number[];
  /** Those whose tags are looked up. */
  picked: Set<number>;
}

/** What the post counts are asked for, and of which rows. */
export interface UploaderTypeSample {
  period: TypePeriod;
  works: PlaneRows;
  /** Null when the rows hold no artist tags (before fields version 4). */
  original: PlaneRows | null;
  /** The original works there are, read or not. */
  originals: number;
  /** The account's own two measures on the planes it is a dot of. */
  own: OwnEntries;
  /** Uploads per character and per artist, over all the rows. */
  counts: Map<string, number>;
  /** The characters and artists whose post counts have to be asked. */
  unsized: string[];
}

/** Whether each row is an original work. */
function originalRows(rows: SignatureRows): boolean[] {
  const original = rows.names.indexOf('original');
  const flags: boolean[] = [];
  eachRow(rows, 'copyright', (row, from, to) => {
    let found = false;
    for (let k = from; k < to && !found; k++) {
      found = rows.tagIds[k] === original;
    }
    flags[row] = found;
  });
  return flags;
}

/** A post id's place in a fixed shuffle of every id. */
function shuffled(id: number): number {
  let h = Math.imul(id ^ (id >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * At most {@link SAMPLED_UPLOADS} of `all`, chosen by their post ids: the
 * first of a fixed shuffle of the ids. So the choice is spread over all of
 * the uploads, and a new upload replaces one row at most, where every k-th
 * row moved with the total (ten new uploads replaced 824 of the 1,000, the
 * share moved by 2 to 5 points between two opens and the saved post counts
 * were asked again).
 */
function spreadOver(all: number[], postIds: readonly number[]): PlaneRows {
  if (all.length <= SAMPLED_UPLOADS) return {all, picked: new Set(all)};
  const order = all
    .map(row => ({row, at: shuffled(postIds[row])}))
    .sort((a, b) => a.at - b.at || a.row - b.row);
  return {
    all,
    picked: new Set(order.slice(0, SAMPLED_UPLOADS).map(o => o.row)),
  };
}

/** The rows that count, by kind: of the sample's year, or of all time. */
function rowsByKind(rows: SignatureRows): {
  period: TypePeriod;
  works: number[];
  original: number[];
} {
  const isOriginal = originalRows(rows);
  const live = isOriginal.map((_, row) => row).filter(row => rows.live[row]);
  const split = (of: number[]) => ({
    works: of.filter(row => !isOriginal[row]),
    original: of.filter(row => isOriginal[row]),
  });
  // The sample's days are UTC ones, the last one whole.
  const from = Date.parse(UPLOADER_TYPE_SAMPLE.period.from);
  const until = Date.parse(UPLOADER_TYPE_SAMPLE.period.to) + 86_400_000;
  const year = split(
    live.filter(row => rows.times[row] >= from && rows.times[row] < until),
  );
  return Math.max(year.works.length, year.original.length) >= PLANE_MIN_UPLOADS
    ? {period: 'year', ...year}
    : {period: 'all', ...split(live)};
}

/**
 * The rows of each kind, those of them that are looked at, and the tags on
 * those that may be rare. `withArtists`: the rows hold their artist tags;
 * `own`: the account's user id.
 */
export function uploaderTypeSample(
  rows: SignatureRows,
  withArtists: boolean,
  own: number,
): UploaderTypeSample {
  const {period, works, original} = rowsByKind(rows);
  const sample: UploaderTypeSample = {
    period,
    works: spreadOver(works, rows.postIds),
    original: withArtists ? spreadOver(original, rows.postIds) : null,
    originals: original.length,
    own: period === 'year' ? ownEntries(own) : {},
    counts: new Map(),
    unsized: [],
  };
  const unsized = new Set<string>();
  for (const plane of ['works', 'original'] as const) {
    // A kind too small for a plane is not read: no count is asked for it.
    // Nor for one whose measures the sample has.
    const of = sample[plane];
    if (!of || of.all.length < PLANE_MIN_UPLOADS) continue;
    if (sample.own[plane]) continue;
    const {picked} = of;
    const counts = signatureCounts(rows, RARE_KIND[plane]);
    for (const [name, count] of counts) sample.counts.set(name, count);
    eachRow(rows, RARE_KIND[plane], (row, from, to) => {
      if (!picked.has(row)) return;
      for (let k = from; k < to; k++) {
        const name = rows.names[rows.tagIds[k]];
        // The account's own uploads already make it a tag that is not rare.
        if (counts.has(name) && counts.get(name)! < RARE_BELOW[plane]) {
          unsized.add(name);
        }
      }
    });
  }
  sample.unsized = [...unsized];
  return sample;
}

/** The part of `values` below `x`, those equal counted half. */
function placeOf(values: readonly number[], x: number): number {
  let below = 0;
  for (const v of values) below += v < x ? 1 : v === x ? 0.5 : 0;
  return below / values.length;
}

function measure(values: readonly number[], share: number): TypeMeasure {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    share,
    place: placeOf(values, share),
    typical: sorted[Math.floor(sorted.length / 2)],
  };
}

export function typeAt(focus: number, rare: number): UploaderTypeName {
  if (rare > 0.5) return focus > 0.5 ? 'Archivist' : 'Explorer';
  return focus > 0.5 ? 'Devotee' : 'Curator';
}

export type MeasureSide = 'low' | 'middle' | 'high';

/** The side of the middle uploader a place is on, or about the middle. */
export function sideOf(place: number): MeasureSide {
  if (Math.abs(place - 0.5) < ABOUT_MIDDLE) return 'middle';
  return place > 0.5 ? 'high' : 'low';
}

/** The types on each side of the lines a place is close to. */
export function typesNear(focus: number, rare: number): UploaderTypeName[] {
  const both = (place: number, sides: number[]) =>
    sideOf(place) === 'middle' ? sides : [place];
  return both(rare, [1, 0]).flatMap(r =>
    both(focus, [0, 1]).map(f => typeAt(f, r)),
  );
}

/** The most uploaded tag of `kind` among `all`, and its uploads. */
function mostUploaded(
  rows: SignatureRows,
  kind: SignatureKind,
  all: number[],
): {tag: string | null; uploads: number} {
  const wanted = new Set(all);
  const counts = new Map<number, number>();
  eachRow(rows, kind, (row, from, to) => {
    if (!wanted.has(row)) return;
    for (let k = from; k < to; k++) {
      const n = rows.tagIds[k];
      counts.set(n, (counts.get(n) ?? 0) + 1);
    }
  });
  let tag: string | null = null;
  let uploads = 0;
  for (const [n, count] of counts) {
    const name = rows.names[n];
    if (count > uploads && !NOT_AN_ARTIST.has(name)) {
      tag = name;
      uploads = count;
    }
  }
  return {tag, uploads};
}

/**
 * The share of the looked-up rows with a rare tag: of those with a
 * character for the works, of all of them for the original works.
 */
function rareShare(
  rows: SignatureRows,
  plane: TypePlaneName,
  picked: Set<number>,
  postsOf: (tag: string) => number,
): number {
  let rare = 0;
  let withCharacter = 0;
  eachRow(rows, RARE_KIND[plane], (row, from, to) => {
    if (!picked.has(row)) return;
    const tags = rows.tagIds.slice(from, to).map(n => rows.names[n]);
    if (plane === 'works') {
      if (tags.length) withCharacter++;
      if (hasRareCharacter(tags, tag => postsOf(tag) < RARE_POSTS)) rare++;
    } else if (
      tags.some(
        tag => !NOT_AN_ARTIST.has(tag) && postsOf(tag) < RARE_ARTIST_POSTS,
      )
    ) {
      rare++;
    }
  });
  const of = plane === 'works' ? withCharacter : picked.size;
  return of ? rare / of : 0;
}

function buildPlane(
  rows: SignatureRows,
  plane: TypePlaneName,
  of: PlaneRows,
  postsOf: (tag: string) => number,
  own?: {focus: number; rare: number},
): TypePlane {
  const kind = plane === 'works' ? 'copyright' : 'artist';
  const most = mostUploaded(rows, kind, of.all);
  const among = UPLOADER_TYPE_SAMPLE[plane];
  const focus = measure(
    among.focus,
    own?.focus ?? most.uploads / of.all.length,
  );
  const rare = measure(
    among.rare,
    own?.rare ?? rareShare(rows, plane, of.picked, postsOf),
  );
  return {
    plane,
    uploads: of.all.length,
    type: typeAt(focus.place, rare.place),
    near: typesNear(focus.place, rare.place),
    tag: most.tag,
    focus,
    rare,
  };
}

/** Without a kind of {@link PLANE_MIN_UPLOADS} uploads, no plane. */
export function buildUploaderType(
  rows: SignatureRows,
  sample: UploaderTypeSample,
  sizes: ReadonlyMap<string, number>,
): UploaderType {
  const {period} = sample;
  const uploads = sample.works.all.length + sample.originals;
  const planes: TypePlane[] = [];
  for (const plane of ['works', 'original'] as const) {
    const of = sample[plane];
    if (!of || of.all.length < PLANE_MIN_UPLOADS) continue;
    // A tag without a count, or with one of 0 (renamed since: Danbooru
    // keeps the old name, emptied), is not called rare.
    const postsOf = (tag: string) =>
      Math.max(
        sample.counts.get(tag) ?? 0,
        sizes.get(tag) || RARE_BELOW[plane],
      );
    planes.push(buildPlane(rows, plane, of, postsOf, sample.own[plane]));
  }
  planes.sort((a, b) => b.uploads - a.uploads);
  const unread =
    sample.original === null && sample.originals >= PLANE_MIN_UPLOADS;
  return unread ? {period, uploads, planes, unread} : {period, uploads, planes};
}

/** A dot of the chart: both places, and the size its uploads give it. */
export interface TypeDot {
  /** The user id. */
  id: number;
  type: UploaderTypeName;
  /** The user level (`Contributor`). */
  level: string;
  /** In the sample's year. */
  uploads: number;
  focusShare: number;
  rareShare: number;
  x: number;
  y: number;
  r: number;
}

/** A dot's radius, 3 to 12 px by where its uploads rank among the sample's. */
const dotRadius = (uploads: number) =>
  3 + 9 * placeOf(UPLOADER_TYPE_SAMPLE.uploads, uploads) ** 2;

/** Uploaders drawn on a plane. */
const DOTS = 120;

/** Every compared uploader of a plane but the account itself (`own`). */
function everybody(plane: TypePlaneName, own: number): TypeDot[] {
  const {focus, rare, entries} = UPLOADER_TYPE_SAMPLE[plane];
  return entries
    .filter(([id]) => id !== own)
    .map(([id, uploads, focusShare, rareShare, level]) => {
      const x = placeOf(focus, focusShare);
      const y = placeOf(rare, rareShare);
      const r = dotRadius(uploads);
      const type = typeAt(x, y);
      return {id, type, level, uploads, focusShare, rareShare, x, y, r};
    });
}

/** As near as this on the plane (places), an uploader uploads alike. */
const SIMILAR_REACH = 0.08;
const SIMILAR_MOST = 3;

/**
 * The compared uploaders nearest to the account on its plane, the nearest
 * first: of its own type only, within `SIMILAR_REACH`, three at most. From
 * everybody, not from the dots drawn, so they are the same at every open.
 */
export function similarUploaders(plane: TypePlane, own: number): TypeDot[] {
  const away = (dot: TypeDot) =>
    Math.hypot(dot.x - plane.focus.place, dot.y - plane.rare.place);
  return everybody(plane.plane, own)
    .filter(dot => dot.type === plane.type && away(dot) <= SIMILAR_REACH)
    .sort((a, b) => away(a) - away(b) || a.id - b.id)
    .slice(0, SIMILAR_MOST);
}

/** How many uploaders stand near a place on a plane, against the usual. */
export interface TypeCrowd {
  /** The compared uploaders within `SIMILAR_REACH`, of any type. */
  near: number;
  /** As many as the middle uploader of the plane has near them. */
  usual: number;
  /** Against the middle half of the plane's uploaders. */
  side: MeasureSide;
}

/** The plane's uploaders' own crowds, sorted: the sample never changes. */
const crowdsOf = new Map<TypePlaneName, number[]>();

function planeCrowds(plane: TypePlaneName): number[] {
  let crowds = crowdsOf.get(plane);
  if (!crowds) {
    const all = everybody(plane, -1);
    crowds = all
      .map(
        a =>
          all.filter(
            b => b !== a && Math.hypot(a.x - b.x, a.y - b.y) <= SIMILAR_REACH,
          ).length,
      )
      .sort((a, b) => a - b);
    crowdsOf.set(plane, crowds);
  }
  return crowds;
}

/**
 * How crowded the account's place on its plane is: the compared uploaders
 * as near as a similar one, whatever their type (the line between two types
 * cuts no crowd), and whether that is more or fewer than around the middle
 * half of them. From everybody, as the similar uploaders are.
 */
export function crowdAround(plane: TypePlane, own: number): TypeCrowd {
  const near = everybody(plane.plane, own).filter(
    dot =>
      Math.hypot(dot.x - plane.focus.place, dot.y - plane.rare.place) <=
      SIMILAR_REACH,
  ).length;
  const crowds = planeCrowds(plane.plane);
  const at = (part: number) => crowds[Math.floor(part * (crowds.length - 1))];
  const side = near < at(0.25) ? 'low' : near > at(0.75) ? 'high' : 'middle';
  return {near, usual: at(0.5), side};
}

/**
 * Some of a plane's compared uploaders, drawn at random: one out of each
 * run of the list by quarter and then uploads, so that each quarter and each
 * size is there in proportion. The largest come first (the small ones lie on
 * top). The account itself (`own`) has a dot of its own, and is left out.
 */
export function drawDots(
  plane: TypePlaneName,
  own: number,
  random: () => number = Math.random,
): TypeDot[] {
  const all = everybody(plane, own).sort(
    (a, b) =>
      a.type.localeCompare(b.type) || a.uploads - b.uploads || a.id - b.id,
  );
  const n = Math.min(DOTS, all.length);
  const startOf = (run: number) => Math.floor((run * all.length) / n);
  return Array.from({length: n}, (_, run) => {
    const start = startOf(run);
    return all[start + Math.floor(random() * (startOf(run + 1) - start))];
  }).sort((a, b) => b.uploads - a.uploads);
}

/**
 * How many of a plane's compared uploaders have each user level, the
 * account itself (`own`) left out, as `drawDots` leaves it.
 */
export function countLevels(
  plane: TypePlaneName,
  own: number,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [id, , , , level] of UPLOADER_TYPE_SAMPLE[plane].entries) {
    if (id !== own) counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return counts;
}

/** A circle on the chart, and the box its centre has to stay in. */
export interface SpreadCircle {
  cx: number;
  cy: number;
  r: number;
  box: {left: number; right: number; top: number; bottom: number};
}

/** Two dots may still cover each other by this part of their radii. */
const OVERLAP_KEPT = 0.25;

/**
 * Moves circles lying on each other apart, each by at most `reach` px and
 * not out of its box, so that none hides another. `fixed` (the account's
 * dot) pushes and is not moved. The same circles always end the same way.
 */
export function spreadCircles<T extends SpreadCircle>(
  circles: readonly T[],
  fixed: {cx: number; cy: number; r: number},
  reach: number,
): T[] {
  const at = circles.map(c => ({...c}));
  const push = (i: number, from: typeof fixed, share: number) => {
    const c = at[i];
    const dx = c.cx - from.cx;
    const dy = c.cy - from.cy;
    const d = Math.hypot(dx, dy);
    const lack = (c.r + from.r) * (1 - OVERLAP_KEPT) - d;
    if (lack <= 0) return null;
    // Two on one spot part along a direction of their own.
    const angle = d > 0 ? Math.atan2(dy, dx) : i * 2.4;
    return {
      x: Math.cos(angle) * lack * share,
      y: Math.sin(angle) * lack * share,
    };
  };
  const move = (i: number, x: number, y: number) => {
    const c = at[i];
    const home = circles[i];
    const dx = c.cx + x - home.cx;
    const dy = c.cy + y - home.cy;
    const back = Math.min(1, reach / (Math.hypot(dx, dy) || 1));
    const {left, right, top, bottom} = c.box;
    c.cx = Math.max(left, Math.min(right, home.cx + dx * back));
    c.cy = Math.max(top, Math.min(bottom, home.cy + dy * back));
  };
  for (let round = 0; round < 30; round++) {
    for (let i = 0; i < at.length; i++) {
      const own = push(i, fixed, 1);
      if (own) move(i, own.x, own.y);
      for (let k = i + 1; k < at.length; k++) {
        const by = push(i, at[k], 0.5);
        if (!by) continue;
        move(i, by.x, by.y);
        move(k, -by.x, -by.y);
      }
    }
  }
  return at;
}
