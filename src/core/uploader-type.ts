/**
 * Uploader Type (a trial): how an account uploads, not what. Its uploads are
 * two kinds, each with a plane of its own:
 *
 * - **other works** (uploads without the `original` copyright): *focus* is
 *   the share that has the most uploaded copyright, *rare* the share of those
 *   with a character that have one of fewer than {@link RARE_POSTS} posts;
 * - **original works**, where a copyright and a character say nothing:
 *   *focus* is the share by the most uploaded artist, *rare* the share by an
 *   artist of fewer than {@link RARE_ARTIST_POSTS} posts.
 *
 * On each plane the middle uploader of the sample on each measure cuts four
 * types. A plane needs {@link PLANE_MIN_UPLOADS} uploads of its kind; the one
 * with more uploads is the account's first. Pure:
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
  UPLOADER_TYPE_ORIGINAL_SAMPLE,
  UPLOADER_TYPE_SAMPLE,
} from './uploader-type-sample';

export const RARE_POSTS = 100;
/**
 * Artist tags are smaller than character tags: of the sample's original
 * uploads, half are by an artist of under 170 posts.
 */
export const RARE_ARTIST_POSTS = 50;
/** Fewer uploads of a kind say little about a habit. */
const PLANE_MIN_UPLOADS = 100;
/**
 * Uploads of a kind whose tags are looked up, spread evenly over all of
 * them: the share is then within about 3 points, for a dozen requests
 * instead of a hundred on a large account.
 */
const SAMPLED_UPLOADS = 1000;
/** Nearer than this to the middle uploader, a type is a close call. */
const CLOSE_CALL = 0.08;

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
  /** The type across the line the account is close to. */
  closeTo: UploaderTypeName | null;
  /** The most uploaded copyright (or artist), null without one. */
  tag: string | null;
  focus: TypeMeasure;
  rare: TypeMeasure;
}

export interface UploaderType {
  uploads: number;
  /** The share of the uploads that are original works. */
  original: TypeMeasure;
  /** The planes the account has the uploads for, the larger kind first. */
  planes: TypePlane[];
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

/** The uploads of one kind looked at for rare tags. */
interface PlaneRows {
  /** Every row of the kind. */
  all: number[];
  /** Those whose tags are looked up. */
  picked: Set<number>;
}

/** What the post counts are asked for, and of which rows. */
export interface UploaderTypeSample {
  works: PlaneRows;
  /** Null when the rows hold no artist tags (before fields version 4). */
  original: PlaneRows | null;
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

/** Every k-th of `all`, at most {@link SAMPLED_UPLOADS}. */
function spreadOver(all: number[]): PlaneRows {
  const size = Math.min(all.length, SAMPLED_UPLOADS);
  const picked = new Set<number>();
  for (let i = 0; i < size; i++) {
    picked.add(all[Math.floor((i * all.length) / size)]);
  }
  return {all, picked};
}

/**
 * The rows of each kind, every k-th of them, and the tags on those that may
 * be rare. `withArtists`: the rows hold their artist tags.
 */
export function uploaderTypeSample(
  rows: SignatureRows,
  withArtists: boolean,
): UploaderTypeSample {
  const isOriginal = originalRows(rows);
  const works: number[] = [];
  const original: number[] = [];
  isOriginal.forEach((flag, row) => (flag ? original : works).push(row));
  const sample: UploaderTypeSample = {
    works: spreadOver(works),
    original: withArtists ? spreadOver(original) : null,
    counts: new Map(),
    unsized: [],
  };
  const unsized = new Set<string>();
  for (const plane of ['works', 'original'] as const) {
    const picked = sample[plane]?.picked;
    if (!picked?.size) continue;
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

/** A character tag without its qualifiers: `x_(swimsuit)_(fate)` → `x`. */
const baseName = (tag: string) => tag.split('_(')[0];

/**
 * Whether an upload has a rare character. A costume of a character that is
 * not rare (`x_(swimsuit)` beside `x`) is not one.
 */
export function hasRareCharacter(
  tags: string[],
  postsOf: (tag: string) => number,
): boolean {
  return tags.some(
    tag =>
      postsOf(tag) < RARE_POSTS &&
      !tags.some(
        other =>
          other !== tag &&
          baseName(other) === baseName(tag) &&
          postsOf(other) >= RARE_POSTS,
      ),
  );
}

/** The part of `values` below `x`, those equal counted half. */
function placeOf(values: number[], x: number): number {
  let below = 0;
  for (const v of values) below += v < x ? 1 : v === x ? 0.5 : 0;
  return below / values.length;
}

const SAMPLES = {
  works: UPLOADER_TYPE_SAMPLE,
  original: UPLOADER_TYPE_ORIGINAL_SAMPLE,
} as const;
const FOCUS: Readonly<Record<TypePlaneName, number[]>> = {
  works: UPLOADER_TYPE_SAMPLE.map(p => p[1]),
  original: UPLOADER_TYPE_ORIGINAL_SAMPLE.map(p => p[1]),
};
const RARE: Readonly<Record<TypePlaneName, number[]>> = {
  works: UPLOADER_TYPE_SAMPLE.map(p => p[2]),
  original: UPLOADER_TYPE_ORIGINAL_SAMPLE.map(p => p[2]),
};
const UPLOADS = UPLOADER_TYPE_SAMPLE.map(p => p[0]);
const ORIGINAL = UPLOADER_TYPE_SAMPLE.map(p => p[4]);

function measure(values: number[], share: number): TypeMeasure {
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

/** The type across the nearer line, when the place is close to it. */
function closeCall(focus: number, rare: number): UploaderTypeName | null {
  const f = Math.abs(focus - 0.5);
  const r = Math.abs(rare - 0.5);
  if (Math.min(f, r) >= CLOSE_CALL) return null;
  return f <= r
    ? typeAt(focus > 0.5 ? 0 : 1, rare)
    : typeAt(focus, rare > 0.5 ? 0 : 1);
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
      if (hasRareCharacter(tags, postsOf)) rare++;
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
): TypePlane {
  const kind = plane === 'works' ? 'copyright' : 'artist';
  const most = mostUploaded(rows, kind, of.all);
  const focus = measure(FOCUS[plane], most.uploads / of.all.length);
  const rare = measure(RARE[plane], rareShare(rows, plane, of.picked, postsOf));
  return {
    plane,
    uploads: of.all.length,
    type: typeAt(focus.place, rare.place),
    closeTo: closeCall(focus.place, rare.place),
    tag: most.tag,
    focus,
    rare,
  };
}

/** Null without a kind of {@link PLANE_MIN_UPLOADS} uploads. */
export function buildUploaderType(
  rows: SignatureRows,
  sample: UploaderTypeSample,
  sizes: ReadonlyMap<string, number>,
): UploaderType | null {
  const uploads = rows.postIds.length;
  const planes: TypePlane[] = [];
  for (const plane of ['works', 'original'] as const) {
    const of = sample[plane];
    if (!of || of.all.length < PLANE_MIN_UPLOADS) continue;
    // A tag Danbooru gave no count for (renamed since) is not called rare.
    const postsOf = (tag: string) =>
      Math.max(
        sample.counts.get(tag) ?? 0,
        sizes.get(tag) ?? RARE_BELOW[plane],
      );
    planes.push(buildPlane(rows, plane, of, postsOf));
  }
  if (planes.length === 0) return null;
  planes.sort((a, b) => b.uploads - a.uploads);
  const originals = uploads - sample.works.all.length;
  return {uploads, original: measure(ORIGINAL, originals / uploads), planes};
}

/** A dot of the chart: both places, and the size its uploads give it. */
export interface TypeDot {
  type: UploaderTypeName;
  /** The user level (`Contributor`). */
  level: string;
  uploads: number;
  focusShare: number;
  rareShare: number;
  x: number;
  y: number;
  r: number;
}

/**
 * A dot's radius, 3 to 12 px by where its uploads rank among the sample's:
 * an account of 290,000 uploads is as large as the scale goes.
 */
export const dotRadius = (uploads: number) =>
  3 + 9 * placeOf(UPLOADS, uploads) ** 2;

/** A plane's compared uploaders, the largest first (the small ones lie on top). */
export function sampleDots(plane: TypePlaneName): TypeDot[] {
  return SAMPLES[plane]
    .map(([uploads, focusShare, rareShare, level]) => {
      const x = placeOf(FOCUS[plane], focusShare);
      const y = placeOf(RARE[plane], rareShare);
      const r = dotRadius(uploads);
      const type = typeAt(x, y);
      return {type, level, uploads, focusShare, rareShare, x, y, r};
    })
    .sort((a, b) => b.uploads - a.uploads);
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
