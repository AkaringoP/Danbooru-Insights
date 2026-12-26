import type {PostRecord, DanbooruPost} from '../../types';

/**
 * What the user dashboard's data loaders answer with.
 */

/** Danbooru's four ratings, as a post's `rating` writes them. */
export type PostRating = 'g' | 's' | 'q' | 'e';

export const POST_RATINGS: readonly PostRating[] = ['g', 's', 'q', 'e'];

/** One post for each rating: the Popular Posts card's three choices. */
export interface PostsByRating {
  g: DanbooruPost | null;
  s: DanbooruPost | null;
  q: DanbooruPost | null;
  e: DanbooruPost | null;
  /** Some request failed: a `null` may be a post that was not got. */
  failed?: boolean;
}

/** Summary statistics for a user's upload history. */
export interface SummaryStats {
  maxUploads: number;
  maxDate: string;
  firstUploadDate: Date | null;
  lastUploadDate: Date | null;
  count1Year: number;
  maxUploads1Year: number;
  maxDate1Year: string;
  maxStreak: number;
  maxStreakStart: string | null;
  maxStreakEnd: string | null;
  activeDays: number;
}

/** A milestone post entry. */
export interface MilestoneEntry {
  type: string;
  post: PostRecord;
  milestone: number;
}

/** Monthly upload count entry. */
export interface MonthlyStatEntry {
  date: string;
  count: number;
  label: string;
  /** The month's uploads by rating (a row of another rating is in none). */
  ratings: {g: number; s: number; q: number; e: number};
}

/** A user promotion event parsed from feedbacks. */
export interface PromotionEvent {
  date: Date;
  role: string;
  rawBody: string;
}

/** A user level change event parsed from mod_actions. */
export interface LevelChangeEvent {
  date: Date;
  fromLevel: string;
  toLevel: string;
  isPromotion: boolean;
}

/** A lightweight milestone entry for the timeline (date only, no thumbnail). */
export interface TimelineMilestone {
  index: number;
  date: Date;
}
