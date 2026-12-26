/**
 * The profile card's badges. From the user's signature character
 * (`core/signature-tags.ts`): whether that character is a major one (and
 * whether the user made it one), how many uploads of it the user has, and how
 * many signature characters they have; the last two climb the same seven
 * tiers, a character for every hundred uploads. And one of its own, with a
 * signature character or without: original works are a large part of the
 * user's uploads. Pure: `ui/card-badges.ts` draws them.
 */

/** A character of this many posts on Danbooru is a major one. */
export const MAJOR_MIN_POSTS = 10_000;
/**
 * A major character is self-made when the user uploaded this share of its
 * posts: Signature Characters' "almost all theirs".
 */
export const SELF_MADE_SHARE = 0.5;
/**
 * The original badge: this many uploads of the copyright `original` that are
 * this share of all of the user's. The share is more than twice what
 * original works are of Danbooru's uploads (11.6% in the upload archive's
 * year to 2026-12-17, when 32 uploaders met both within the year).
 */
export const ORIGINAL_MIN_UPLOADS = 1000;
export const ORIGINAL_MIN_SHARE = 0.25;

export type BadgeTier =
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'emerald'
  | 'diamond'
  | 'master';

/** The tiers from the lowest, each with the signature characters it takes. */
const TIERS: ReadonlyArray<readonly [tier: BadgeTier, characters: number]> = [
  ['bronze', 5],
  ['silver', 10],
  ['gold', 20],
  ['platinum', 30],
  ['emerald', 50],
  ['diamond', 70],
  ['master', 100],
];
/** Uploads of one character a tier takes for each character it takes. */
const UPLOADS_PER_CHARACTER = 100;

/** What the badges are given for. */
export interface BadgeSignature {
  /** The user's uploads of the signature character. */
  uploads: number;
  /** The character's posts on Danbooru. */
  posts: number;
  /** The user's signature characters; undefined when not known. */
  characters?: number;
}

/** The user's uploads of original works, and all of their uploads. */
export interface BadgeOriginal {
  uploads: number;
  total: number;
}

export type CardBadge =
  | {kind: 'original'}
  | {
      kind: 'major';
      /** Half or more of the character's posts are the user's. */
      selfMade: boolean;
    }
  | {
      kind: 'uploads' | 'characters';
      tier: BadgeTier;
      count: number;
      /** What the tier takes. */
      from: number;
      /** The tier above and what it takes, null at the top. */
      next: {tier: BadgeTier; from: number} | null;
    };

function tiered(
  kind: 'uploads' | 'characters',
  count: number,
  unit: number,
): CardBadge[] {
  const at = TIERS.findLastIndex(([, from]) => count >= from * unit);
  if (at < 0) return [];
  const above = TIERS[at + 1];
  return [
    {
      kind,
      tier: TIERS[at][0],
      count,
      from: TIERS[at][1] * unit,
      next: above ? {tier: above[0], from: above[1] * unit} : null,
    },
  ];
}

function isOriginal({uploads, total}: BadgeOriginal): boolean {
  return (
    uploads >= ORIGINAL_MIN_UPLOADS && uploads >= total * ORIGINAL_MIN_SHARE
  );
}

const NO_SIGNATURE: BadgeSignature = {uploads: 0, posts: 0};

/** The badges earned, in the order they are shown. */
export function cardBadges(
  signature: BadgeSignature = NO_SIGNATURE,
  original?: BadgeOriginal,
): CardBadge[] {
  const {uploads, posts, characters = 0} = signature;
  return [
    ...(posts >= MAJOR_MIN_POSTS
      ? [{kind: 'major', selfMade: uploads >= posts * SELF_MADE_SHARE} as const]
      : []),
    ...(original && isOriginal(original) ? [{kind: 'original'} as const] : []),
    ...tiered('uploads', uploads, UPLOADS_PER_CHARACTER),
    ...tiered('characters', characters, 1),
  ];
}
