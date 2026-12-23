import { describe, expect, it } from "vitest";

import {
  isReviewStatus,
  REVIEW_COMMENT_MAX_LENGTH,
  REVIEW_MODERATION_REASON_MAX_LENGTH,
  REVIEW_RATING_MAX,
  REVIEW_RATING_MIN,
} from "../constants/review.js";
import {
  reviewCreateSchema,
  reviewModerationSchema,
  reviewUpdateSchema,
  sellerReplySchema,
} from "./review.js";

const PRODUCT_ID = "507f1f77bcf86cd799439011";
const VALID_COMMENT = "Excellent product and a very smooth purchase.";
const VALID_REASON = "The review contains prohibited content.";

describe("review schemas", () => {
  it("accepts valid create input and trims values", () => {
    expect(
      reviewCreateSchema.parse({
        productId: `  ${PRODUCT_ID}  `,
        rating: 5,
        comment: `  ${VALID_COMMENT}  `,
      }),
    ).toEqual({
      productId: PRODUCT_ID,
      rating: 5,
      comment: VALID_COMMENT,
    });
  });

  it("rejects invalid rating, productId, comment, and unknown create fields", () => {
    expect(
      reviewCreateSchema.safeParse({ productId: "bad", rating: 5, comment: VALID_COMMENT }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({
        productId: PRODUCT_ID,
        rating: REVIEW_RATING_MIN - 1,
        comment: VALID_COMMENT,
      }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({
        productId: PRODUCT_ID,
        rating: REVIEW_RATING_MAX + 1,
        comment: VALID_COMMENT,
      }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({ productId: PRODUCT_ID, rating: 3.5, comment: VALID_COMMENT })
        .success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({ productId: PRODUCT_ID, rating: 5, comment: "short" }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({
        productId: PRODUCT_ID,
        rating: 5,
        comment: "x".repeat(REVIEW_COMMENT_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({
        productId: PRODUCT_ID,
        rating: 5,
        comment: VALID_COMMENT,
        buyerId: "507f1f77bcf86cd799439012",
      }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({
        productId: PRODUCT_ID,
        rating: 5,
        comment: VALID_COMMENT,
        buyerName: "Ava Maker",
      }).success,
    ).toBe(false);
    expect(
      reviewCreateSchema.safeParse({
        productId: PRODUCT_ID,
        rating: 5,
        comment: VALID_COMMENT,
        productName: "Pro Creator Bundle",
      }).success,
    ).toBe(false);
  });

  it("requires both rating and comment for update", () => {
    expect(reviewUpdateSchema.safeParse({ rating: 4, comment: VALID_COMMENT }).success).toBe(true);
    expect(reviewUpdateSchema.safeParse({ rating: 4 }).success).toBe(false);
    expect(reviewUpdateSchema.safeParse({ comment: VALID_COMMENT }).success).toBe(false);
    expect(
      reviewUpdateSchema.safeParse({ rating: 4, comment: VALID_COMMENT, productId: PRODUCT_ID })
        .success,
    ).toBe(false);
    expect(
      reviewUpdateSchema.safeParse({
        rating: 4,
        comment: VALID_COMMENT,
        buyerName: "Ava Maker",
        productName: "Pro Creator Bundle",
      }).success,
    ).toBe(false);
  });

  it("requires and normalizes an admin moderation reason", () => {
    expect(reviewModerationSchema.parse({ reason: `  ${VALID_REASON}  ` })).toEqual({
      reason: VALID_REASON,
    });
    expect(reviewModerationSchema.safeParse({ reason: "short" }).success).toBe(false);
    expect(
      reviewModerationSchema.safeParse({
        reason: "x".repeat(REVIEW_MODERATION_REASON_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      reviewModerationSchema.safeParse({
        reason: VALID_REASON,
        reviewerId: "507f1f77bcf86cd799439012",
      }).success,
    ).toBe(false);
  });

  it("defines active and removed review states", () => {
    expect(isReviewStatus("ACTIVE")).toBe(true);
    expect(isReviewStatus("REMOVED")).toBe(true);
    expect(isReviewStatus("PUBLISHED")).toBe(false);
  });
});

describe("sellerReplySchema", () => {
  it("accepts and trims a valid reply", () => {
    expect(sellerReplySchema.parse({ text: "  Thanks for the purchase!  " })).toEqual({
      text: "Thanks for the purchase!",
    });
  });

  it("accepts a reply of exactly 500 characters", () => {
    const result = sellerReplySchema.safeParse({ text: "x".repeat(500) });
    expect(result.success).toBe(true);
  });

  it("rejects empty and whitespace-only text", () => {
    expect(sellerReplySchema.safeParse({ text: "" }).success).toBe(false);
    expect(sellerReplySchema.safeParse({ text: "   " }).success).toBe(false);
  });

  it("rejects replies longer than 500 characters", () => {
    expect(sellerReplySchema.safeParse({ text: "x".repeat(501) }).success).toBe(false);
  });

  it("rejects unknown properties such as sellerId and authorId", () => {
    expect(
      sellerReplySchema.safeParse({ text: "hello", sellerId: "507f1f77bcf86cd799439018" }).success,
    ).toBe(false);
    expect(
      sellerReplySchema.safeParse({
        text: "hello",
        authorId: "507f1f77bcf86cd799439018",
      }).success,
    ).toBe(false);
  });
});
