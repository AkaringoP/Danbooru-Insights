import type {PostVariant, DanbooruPost} from './types';

/* --- Helper: HTML Escaping --- */
/**
 * Escapes HTML special characters, quotes included, for text written into
 * innerHTML as content or as an attribute's value.
 * @param {string} text The text to escape.
 * @return {string} The escaped HTML-safe string.
 */
export function escapeHtml(text: string): string {
  const el = document.createElement('div');
  el.textContent = text;
  // The serialiser leaves quotes alone, and the result is also written
  // inside attribute values (`title="…"`).
  return el.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* --- Helper: dates and numbers as text --- */
/** `YYYY-MM-DD` in the browser's calendar: the one way a date is written. */
export function localDateString(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** "1st", "2nd", "11th", "10,000th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n.toLocaleString('en-US')}${suffix}`;
}

/* --- Helper: Large-array safe min / max / replace --- */
/*
 * Why loops instead of `Math.min(...xs)` / `xs.push(...ys)`: spreading an
 * array into a call passes every element as an argument, which throws
 * RangeError past roughly 124k elements in Chrome (and at 65,536 in Safari).
 * Per-post arrays of big uploaders reach that, and the "At a glance" card
 * would silently vanish for them.
 */

/**
 * Smallest and largest of `values`. Empty input gives
 * `{min: Infinity, max: -Infinity}`, the same as `Math.min()` / `Math.max()`.
 */
export function numericExtent(values: Iterable<number>): {
  min: number;
  max: number;
} {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {min, max};
}

/** Replaces the contents of `target` with `source`, keeping its identity. */
export function replaceArrayContents<T>(
  target: T[],
  source: readonly T[],
): void {
  target.length = 0;
  for (const item of source) target.push(item);
}

/* --- Helper: Tag Utility --- */
/**
 * Returns the CSS class name for a Danbooru user level string.
 * Maps level strings (e.g., "Gold", "Moderator") to Danbooru's user-* CSS classes.
 */
export function getLevelClass(level: string | null): string {
  if (!level) return 'user-member';
  const l = level.toLowerCase();
  if (l.includes('admin') || l.includes('owner')) return 'user-admin';
  if (l.includes('moderator')) return 'user-moderator';
  if (
    l.includes('builder') ||
    l.includes('contributor') ||
    l.includes('approver')
  )
    return 'user-builder';
  if (l.includes('platinum')) return 'user-platinum';
  if (l.includes('gold')) return 'user-gold';
  if (l.includes('janitor')) return 'user-janitor';
  if (l.includes('member')) return 'user-member';
  return 'user-member';
}

/**
 * Returns the best available thumbnail URL from a Danbooru post object.
 * Priority: 720x720 webp > 360x360 webp > other variants > preview > file.
 * The variants come from `media_asset.variants` (asked as
 * `media_asset[variants]` on the few single-post requests) or a
 * stored row's `variants`; without them it is the 180×180 preview.
 */
export function getBestThumbnailUrl(
  post:
    | Pick<
        DanbooruPost,
        | 'media_asset'
        | 'variants'
        | 'preview_file_url'
        | 'file_url'
        | 'large_file_url'
      >
    | null
    | undefined,
): string {
  if (!post) return '';

  // 1. Try the sizes Danbooru made
  const variants = post.media_asset?.variants ?? post.variants;
  const fromVariants =
    Array.isArray(variants) && variants.length > 0
      ? pickVariantUrl(variants)
      : '';

  // 2. Fallback to legacy fields
  return (
    fromVariants ||
    post.preview_file_url ||
    post.file_url ||
    post.large_file_url ||
    ''
  );
}

/** 720 then 360 in webp, then in any format, then the first variant. */
function pickVariantUrl(variants: PostVariant[]): string {
  const preferredTypes = ['720x720', '360x360'];
  for (const type of preferredTypes) {
    const variant = variants.find(
      v => v.type === type && v.file_ext === 'webp',
    );
    if (variant) return variant.url;
  }
  for (const type of preferredTypes) {
    const variant = variants.find(v => v.type === type);
    if (variant) return variant.url;
  }
  return variants[0]?.url ?? '';
}

/**
 * A character's tag as a name: `haru_haru_(koikoko)` → "Haru Haru
 * (koikoko)". Danbooru writes tags in lower case; what is in brackets says
 * which one of that name it is (a copyright, an artist or a costume) and is
 * left so. Takes a tag with its underscores already spaces too.
 */
export function characterLabel(tag: string): string {
  const words = tag.replace(/_/g, ' ');
  const bracket = words.indexOf(' (');
  const end = bracket > 0 ? bracket : words.length;
  return (
    words
      .slice(0, end)
      .replace(/(^|[ .])\p{Ll}/gu, letter => letter.toUpperCase()) +
    words.slice(end)
  );
}

/** A tag as read: `fate_(series)` → `fate (series)`. */
export const tagText = (tag: string): string => tag.replace(/_/g, ' ');

/** A tag as read, a character's name with capitals. */
export const tagLabel = (tag: string, category: string): string =>
  category === 'character' ? characterLabel(tag) : tagText(tag);

/** 12345 → "12,345", whatever the browser's language. */
export const formatCount = (n: number): string => n.toLocaleString('en-US');

/** "1 upload", "8,000 uploads": `noun` is the singular. */
export const counted = (n: number, noun: string): string =>
  `${formatCount(n)} ${noun}${n === 1 ? '' : 's'}`;

/** A share to the tenth of a percent, for a column of them that adds up. */
export function tenthsPercent(share: number): string {
  return share > 0 && share < 0.001 ? '<0.1%' : `${(share * 100).toFixed(1)}%`;
}

/**
 * A share as a percentage: whole from 10%, one decimal below, never rounded
 * up, so 100% is all of it.
 */
export function sharePercent(share: number): string {
  // 57 / 100 * 100 is 56.99999999999999.
  const p = share * 100 + 1e-9;
  if (share > 0 && p < 0.1) return '<0.1%';
  if (p >= 10) return `${Math.floor(p)}%`;
  return `${Math.floor(p * 10) / 10}%`;
}
