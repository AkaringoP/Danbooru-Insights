/**
 * Uploader Type (a trial): how an account uploads, not what. Two measures,
 * each placed among other uploaders:
 *
 * - **focus**: the share of the uploads that have the most uploaded
 *   copyright (`original` aside: it is no work to be focused on);
 * - **rare**: the share of the uploads with a character of fewer than
 *   {@link RARE_POSTS} posts on Danbooru.
 *
 * The middle uploader of {@link UPLOADER_TYPE_SAMPLE} on each measure cuts
 * the plane in four types. Pure: `AnalyticsDataManager.getUploaderType`
 * brings the rows and the characters' post counts.
 */
import {eachRow, signatureCounts, type SignatureRows} from './signature-tags';
import {UPLOADER_TYPE_SAMPLE} from './uploader-type-sample';

export const RARE_POSTS = 100;
/**
 * Uploads whose characters are looked up, spread evenly over all of them:
 * the share is then within about 3 points, for a dozen requests instead of
 * a hundred on a large account.
 */
const SAMPLED_UPLOADS = 1000;
/** Nearer than this to the middle uploader, a type is a close call. */
const CLOSE_CALL = 0.08;

export type UploaderTypeName = 'Explorer' | 'Archivist' | 'Curator' | 'Devotee';

/** A measure and its place among the sample: 0 the least, 1 the most. */
export interface TypeMeasure {
  share: number;
  place: number;
  /** The middle uploader's share. */
  typical: number;
}

export interface UploaderType {
  uploads: number;
  type: UploaderTypeName;
  /** The type across the line the account is close to. */
  closeTo: UploaderTypeName | null;
  /** The most uploaded copyright but `original`, null without one. */
  copyright: string | null;
  focus: TypeMeasure;
  rare: TypeMeasure;
}

/** The uploads looked at for rare characters. */
export interface UploaderTypeSample {
  /** Their rows in the scan. */
  rows: Set<number>;
  /** Uploads per character, over all the rows. */
  counts: Map<string, number>;
  /** Their characters whose post counts have to be asked. */
  unsized: string[];
}

/** Every k-th upload, and the characters on them that may be rare. */
export function uploaderTypeSample(rows: SignatureRows): UploaderTypeSample {
  const total = rows.postIds.length;
  const size = Math.min(total, SAMPLED_UPLOADS);
  const picked = new Set<number>();
  for (let i = 0; i < size; i++) picked.add(Math.floor((i * total) / size));
  const counts = signatureCounts(rows, 'character');
  const unsized = new Set<string>();
  eachRow(rows, 'character', (row, from, to) => {
    if (!picked.has(row)) return;
    for (let k = from; k < to; k++) {
      const name = rows.names[rows.tagIds[k]];
      // The account's own uploads already make it a tag that is not rare.
      if ((counts.get(name) ?? 0) < RARE_POSTS) unsized.add(name);
    }
  });
  return {rows: picked, counts, unsized: [...unsized]};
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

const FOCUS = UPLOADER_TYPE_SAMPLE.map(p => p[1]);
const RARE = UPLOADER_TYPE_SAMPLE.map(p => p[2]);
const UPLOADS = UPLOADER_TYPE_SAMPLE.map(p => p[0]);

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

/** Null without uploads. */
export function buildUploaderType(
  rows: SignatureRows,
  sample: UploaderTypeSample,
  sizes: ReadonlyMap<string, number>,
): UploaderType | null {
  const uploads = rows.postIds.length;
  if (uploads === 0) return null;
  let copyright: string | null = null;
  let most = 0;
  for (const [name, count] of signatureCounts(rows, 'copyright')) {
    if (name !== 'original' && count > most) {
      copyright = name;
      most = count;
    }
  }
  // A tag Danbooru gave no count for (renamed since) is not called rare.
  const postsOf = (tag: string) =>
    Math.max(sample.counts.get(tag) ?? 0, sizes.get(tag) ?? RARE_POSTS);
  let rareUploads = 0;
  eachRow(rows, 'character', (row, from, to) => {
    if (!sample.rows.has(row)) return;
    const tags = rows.tagIds.slice(from, to).map(n => rows.names[n]);
    if (hasRareCharacter(tags, postsOf)) rareUploads++;
  });
  const focus = measure(FOCUS, most / uploads);
  const rare = measure(RARE, rareUploads / sample.rows.size);
  return {
    uploads,
    type: typeAt(focus.place, rare.place),
    closeTo: closeCall(focus.place, rare.place),
    copyright,
    focus,
    rare,
  };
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

/** The compared uploaders, the largest first (the small ones lie on top). */
export function sampleDots(): TypeDot[] {
  return UPLOADER_TYPE_SAMPLE.map(([uploads, focusShare, rareShare, level]) => {
    const x = placeOf(FOCUS, focusShare);
    const y = placeOf(RARE, rareShare);
    const r = dotRadius(uploads);
    const type = typeAt(x, y);
    return {type, level, uploads, focusShare, rareShare, x, y, r};
  }).sort((a, b) => b.uploads - a.uploads);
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
