import { z } from "zod";

import {
  REVIEW_COMMENT_MAX_LENGTH,
  REVIEW_COMMENT_MIN_LENGTH,
  REVIEW_MODERATION_REASON_MAX_LENGTH,
  REVIEW_MODERATION_REASON_MIN_LENGTH,
  REVIEW_RATING_MAX,
  REVIEW_RATING_MIN,
  REVIEW_REPLY_MAX_LENGTH,
  REVIEW_REPLY_MIN_LENGTH,
} from "../constants/review.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export const reviewProductIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Product ID must be a valid MongoDB ObjectId");

export const reviewRatingSchema = z
  .number()
  .int("Rating must be a whole number.")
  .min(REVIEW_RATING_MIN, `Rating must be at least ${REVIEW_RATING_MIN}.`)
  .max(REVIEW_RATING_MAX, `Rating must be at most ${REVIEW_RATING_MAX}.`);

export const reviewCommentSchema = z
  .string()
  .trim()
  .min(REVIEW_COMMENT_MIN_LENGTH, "Review comment is too short.")
  .max(REVIEW_COMMENT_MAX_LENGTH, "Review comment is too long.");

export const reviewModerationReasonSchema = z
  .string()
  .trim()
  .min(REVIEW_MODERATION_REASON_MIN_LENGTH, "Moderation reason is too short.")
  .max(REVIEW_MODERATION_REASON_MAX_LENGTH, "Moderation reason is too long.");

/** Seller reply text: trimmed, non-empty, max 500 characters, server-owned identity only. */
export const sellerReplySchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(REVIEW_REPLY_MIN_LENGTH, "Reply text is required.")
      .max(
        REVIEW_REPLY_MAX_LENGTH,
        `Reply text must be at most ${REVIEW_REPLY_MAX_LENGTH} characters.`,
      ),
  })
  .strict();

/** Buyer identity, seller identity, order, status, and moderation fields are server-owned. */
export const reviewCreateSchema = z
  .object({
    productId: reviewProductIdSchema,
    rating: reviewRatingSchema,
    comment: reviewCommentSchema,
  })
  .strict();

/** Buyer can change only review content. Product and ownership fields remain server-owned. */
export const reviewUpdateSchema = z
  .object({
    rating: reviewRatingSchema,
    comment: reviewCommentSchema,
  })
  .strict();

/** Admin removal requires a server-reviewed moderation reason. */
export const reviewModerationSchema = z
  .object({
    reason: reviewModerationReasonSchema,
  })
  .strict();

export type ReviewCreateInput = z.input<typeof reviewCreateSchema>;
export type ReviewCreateData = z.output<typeof reviewCreateSchema>;
export type ReviewUpdateInput = z.input<typeof reviewUpdateSchema>;
export type ReviewUpdateData = z.output<typeof reviewUpdateSchema>;
export type ReviewModerationInput = z.input<typeof reviewModerationSchema>;
export type ReviewModerationData = z.output<typeof reviewModerationSchema>;
export type SellerReplyInput = z.input<typeof sellerReplySchema>;
export type SellerReplyData = z.output<typeof sellerReplySchema>;
