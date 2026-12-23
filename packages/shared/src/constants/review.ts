export const REVIEW_RATING_MIN = 1;
export const REVIEW_RATING_MAX = 5;

export const REVIEW_COMMENT_MIN_LENGTH = 10;
export const REVIEW_COMMENT_MAX_LENGTH = 1000;
export const REVIEW_MODERATION_REASON_MIN_LENGTH = 10;
export const REVIEW_MODERATION_REASON_MAX_LENGTH = 1000;
export const REVIEW_REPLY_MIN_LENGTH = 1;
export const REVIEW_REPLY_MAX_LENGTH = 500;

/** Public homepage recent-reviews feed: a small, bounded number of cards. */
export const RECENT_REVIEW_DEFAULT_LIMIT = 4;
export const RECENT_REVIEW_MAX_LIMIT = 20;

export const REVIEW_STATUSES = ["ACTIVE", "REMOVED"] as const;

export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  ACTIVE: "Active",
  REMOVED: "Removed",
};

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return typeof value === "string" && (REVIEW_STATUSES as readonly string[]).includes(value);
}
