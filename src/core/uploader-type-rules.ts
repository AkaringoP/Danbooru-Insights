/**
 * What Uploader Type counts by, for the widget (`uploader-type.ts`) and for
 * the script that counts the uploaders it compares with
 * (`scripts/build-uploader-type-sample.ts`). Imports nothing, so that Node
 * can load it as it is.
 */

/** A character with fewer posts on Danbooru is rare. */
export const RARE_POSTS = 100;
/**
 * An artist with fewer posts is little known. Artist tags are smaller than
 * character tags.
 */
export const RARE_ARTIST_POSTS = 50;
/** Fewer uploads of a kind say little about a habit. */
export const PLANE_MIN_UPLOADS = 100;

/** A character tag without its qualifiers: `x_(swimsuit)_(fate)` → `x`. */
const baseName = (tag: string) => tag.split('_(')[0];

/**
 * Whether an upload has a rare character. A costume of a character that is
 * not rare (`x_(swimsuit)` beside `x`) is not one.
 */
export function hasRareCharacter(
  tags: string[],
  isRare: (tag: string) => boolean,
): boolean {
  return tags.some(
    tag =>
      isRare(tag) &&
      !tags.some(
        other =>
          other !== tag && baseName(other) === baseName(tag) && !isRare(other),
      ),
  );
}

/** A plane's compared uploaders. */
interface SamplePlane {
  uploaders: number;
  /** The 0th to the 100th percentile of each measure among all of them. */
  focus: readonly number[];
  rare: readonly number[];
  /**
   * Each of them by user id, but those who asked not to be shown; the
   * uploads are to two figures.
   */
  entries: ReadonlyArray<
    readonly [
      id: number,
      uploads: number,
      focus: number,
      rare: number,
      level: string,
    ]
  >;
}

/**
 * The uploaders an account is compared with: everybody with
 * `period.minUploads` uploads or more in the period, by those uploads.
 */
export interface UploaderTypeSampleData {
  /** First and last day, UTC. */
  period: {from: string; to: string; minUploads: number};
  /** Percentiles of the uploads, and of the share of original works. */
  uploads: readonly number[];
  originalShare: readonly number[];
  works: SamplePlane;
  original: SamplePlane;
}
