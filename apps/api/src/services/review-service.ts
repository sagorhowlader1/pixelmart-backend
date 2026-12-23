import {
  RECENT_REVIEW_DEFAULT_LIMIT,
  RECENT_REVIEW_MAX_LIMIT,
  reviewCreateSchema,
  reviewModerationSchema,
  reviewUpdateSchema,
  isReviewStatus,
  type AuthenticatedUser,
  type ReviewCreateData,
  type ReviewModerationData,
  type ReviewStatus,
  type ReviewUpdateData,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { OrderRecord, OrderRepository } from "../repositories/order-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import type {
  RecentReviewRecord,
  ReviewRecord,
  ReviewRepository,
  ReviewListResult,
} from "../repositories/review-repository.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
export const REVIEW_DEFAULT_PAGE = 1;
export const REVIEW_DEFAULT_LIMIT = 12;
export const REVIEW_MAX_LIMIT = 100;

export interface ReviewPaginationQuery {
  page?: number;
  limit?: number;
  rating?: number;
  status?: ReviewStatus;
  productId?: string;
}

export interface ReviewPageResult extends ReviewListResult {
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReviewSummary {
  averageRating: number | null;
  total: number;
}

export interface ReviewService {
  create(buyer: AuthenticatedUser, input: ReviewCreateData): Promise<ReviewRecord>;
  update(buyer: AuthenticatedUser, id: string, input: ReviewUpdateData): Promise<ReviewRecord>;
  delete(buyer: AuthenticatedUser, id: string): Promise<{ deleted: true }>;
  listActiveByProduct(productId: string, query?: ReviewPaginationQuery): Promise<ReviewPageResult>;
  /** Public recent reviews across PUBLISHED products; no authentication is required. */
  listRecentActive(limit?: number): Promise<RecentReviewRecord[]>;
  listBySeller(seller: AuthenticatedUser, query?: ReviewPaginationQuery): Promise<ReviewPageResult>;
  /** Seller upsert (create-or-edit) of their single reply to a review of their own product. */
  upsertReply(
    seller: AuthenticatedUser,
    reviewId: string,
    input: { text: string },
  ): Promise<ReviewRecord>;
  listAll(admin: AuthenticatedUser, query?: ReviewPaginationQuery): Promise<ReviewPageResult>;
  removeByAdmin(
    admin: AuthenticatedUser,
    id: string,
    input: ReviewModerationData,
  ): Promise<ReviewRecord>;
  listByBuyer(buyer: AuthenticatedUser, query?: ReviewPaginationQuery): Promise<ReviewPageResult>;
  getProductReviewSummary(productId: string): Promise<ReviewSummary>;
}

export interface ReviewServiceDependencies {
  reviewRepository: Pick<
    ReviewRepository,
    | "create"
    | "findById"
    | "findByBuyerAndProduct"
    | "updateByBuyerId"
    | "deleteByBuyerId"
    | "listByBuyerId"
    | "countByBuyerId"
    | "listActiveByProduct"
    | "listRecentActive"
    | "listBySeller"
    | "listAll"
    | "removeByAdmin"
    | "upsertReply"
  >;
  orderRepository: Pick<OrderRepository, "findPaidCompletedByBuyerAndProduct">;
  productRepository: Pick<ProductRepository, "findById">;
}

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }
  return value;
}

function assertActiveUser(user: AuthenticatedUser): void {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }
}

function assertBuyer(user: AuthenticatedUser): string {
  assertActiveUser(user);
  if (user.role !== "buyer") {
    throw new ApiError(403, "FORBIDDEN", "Only Buyer accounts can manage their reviews.");
  }
  return assertObjectId(user.id, "Buyer ID");
}

function assertSeller(user: AuthenticatedUser): string {
  assertActiveUser(user);
  if (user.role !== "seller") {
    throw new ApiError(403, "FORBIDDEN", "Only Seller accounts can view seller reviews.");
  }
  return assertObjectId(user.id, "Seller ID");
}

function assertAdmin(user: AuthenticatedUser): string {
  assertActiveUser(user);
  if (user.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only Admin accounts can moderate reviews.");
  }
  return assertObjectId(user.id, "Admin ID");
}

function normalizePagination(query: ReviewPaginationQuery = {}): {
  page: number;
  limit: number;
  skip: number;
  rating?: number;
  status?: ReviewStatus;
  productId?: string;
} {
  const page = query.page === undefined ? REVIEW_DEFAULT_PAGE : query.page;
  const limit = query.limit === undefined ? REVIEW_DEFAULT_LIMIT : query.limit;

  if (!Number.isInteger(page) || page < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Page must be a positive integer.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > REVIEW_MAX_LIMIT) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Limit must be an integer between 1 and ${REVIEW_MAX_LIMIT}.`,
    );
  }
  if (
    query.rating !== undefined &&
    (!Number.isInteger(query.rating) || query.rating < 1 || query.rating > 5)
  ) {
    throw new ApiError(400, "VALIDATION_ERROR", "Rating filter is invalid.");
  }
  if (query.status !== undefined && !isReviewStatus(query.status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Review status is invalid.");
  }

  const productId =
    query.productId === undefined ? undefined : assertObjectId(query.productId, "Product ID");

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    ...(query.rating !== undefined ? { rating: query.rating } : {}),
    ...(query.status !== undefined ? { status: query.status } : {}),
    ...(productId !== undefined ? { productId } : {}),
  };
}

function normalizeRecentLimit(limit: number = RECENT_REVIEW_DEFAULT_LIMIT): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > RECENT_REVIEW_MAX_LIMIT) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Limit must be an integer between 1 and ${RECENT_REVIEW_MAX_LIMIT}.`,
    );
  }
  return limit;
}

function toPageResult(result: ReviewListResult, page: number, limit: number): ReviewPageResult {
  const totalPages = Math.ceil(result.total / limit);
  return {
    ...result,
    page,
    limit,
    totalPages,
  };
}

function qualifyingOrder(
  order: OrderRecord | null,
  buyerId: string,
  productId: string,
): order is OrderRecord {
  return Boolean(
    order &&
    order.buyerId === buyerId &&
    order.paymentStatus === "PAID" &&
    order.orderStatus === "COMPLETED" &&
    order.items.some((item) => item.productId === productId),
  );
}

function reviewNotFound(): ApiError {
  return new ApiError(404, "REVIEW_NOT_FOUND", "Review not found.");
}

export function createReviewService(dependencies: ReviewServiceDependencies): ReviewService {
  const reviewRepository = dependencies.reviewRepository;
  const orderRepository = dependencies.orderRepository;
  const productRepository = dependencies.productRepository;

  async function assertProduct(productId: string): Promise<ProductRecord> {
    const product = await productRepository.findById(productId);
    if (!product) {
      throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }
    return product;
  }

  return {
    async create(buyer, input) {
      const buyerId = assertBuyer(buyer);
      const data = reviewCreateSchema.parse(input) as ReviewCreateData;
      const productId = assertObjectId(data.productId, "Product ID");
      const product = await assertProduct(productId);

      if (product.sellerId === buyerId) {
        throw new ApiError(
          403,
          "SELLER_CANNOT_REVIEW_OWN_PRODUCT",
          "Sellers cannot review their own products.",
        );
      }

      const order = await orderRepository.findPaidCompletedByBuyerAndProduct(buyerId, productId);
      if (!qualifyingOrder(order, buyerId, productId)) {
        throw new ApiError(
          409,
          "PURCHASE_NOT_VERIFIED",
          "You can review only a paid, completed purchase containing this product.",
        );
      }

      const existing = await reviewRepository.findByBuyerAndProduct(buyerId, productId);
      if (existing) {
        throw new ApiError(409, "REVIEW_ALREADY_EXISTS", "You have already reviewed this product.");
      }

      return reviewRepository.create({
        buyerId,
        productId,
        sellerId: product.sellerId,
        rating: data.rating,
        comment: data.comment,
      });
    },

    async update(buyer, id, input) {
      const buyerId = assertBuyer(buyer);
      const reviewId = assertObjectId(id, "Review ID");
      const data = reviewUpdateSchema.parse(input) as ReviewUpdateData;
      const existing = await reviewRepository.findById(reviewId);

      if (!existing) {
        throw reviewNotFound();
      }
      if (existing.buyerId !== buyerId) {
        throw new ApiError(403, "FORBIDDEN", "You can only update your own reviews.");
      }
      if (existing.status === "REMOVED") {
        throw new ApiError(409, "REVIEW_REMOVED", "Removed reviews cannot be updated.");
      }

      const updated = await reviewRepository.updateByBuyerId(reviewId, buyerId, data);
      if (!updated) {
        throw reviewNotFound();
      }
      return updated;
    },

    async delete(buyer, id) {
      const buyerId = assertBuyer(buyer);
      const reviewId = assertObjectId(id, "Review ID");
      const existing = await reviewRepository.findById(reviewId);

      if (!existing) {
        throw reviewNotFound();
      }
      if (existing.buyerId !== buyerId) {
        throw new ApiError(403, "FORBIDDEN", "You can only delete your own reviews.");
      }
      if (existing.status === "REMOVED") {
        throw new ApiError(409, "REVIEW_REMOVED", "Removed reviews cannot be deleted.");
      }

      const deleted = await reviewRepository.deleteByBuyerId(reviewId, buyerId);
      if (!deleted) {
        throw reviewNotFound();
      }
      return { deleted: true };
    },

    async listActiveByProduct(productId, query) {
      const parsedProductId = assertObjectId(productId, "Product ID");
      await assertProduct(parsedProductId);
      const normalized = normalizePagination(query);
      const result = await reviewRepository.listActiveByProduct(parsedProductId, {
        skip: normalized.skip,
        limit: normalized.limit,
        ...(normalized.rating !== undefined ? { rating: normalized.rating } : {}),
      });
      return toPageResult(result, normalized.page, normalized.limit);
    },

    async listRecentActive(limit = RECENT_REVIEW_DEFAULT_LIMIT) {
      return reviewRepository.listRecentActive(normalizeRecentLimit(limit));
    },

    async listBySeller(seller, query) {
      const sellerId = assertSeller(seller);
      const normalized = normalizePagination(query);

      if (normalized.productId !== undefined) {
        const product = await assertProduct(normalized.productId);
        if (product.sellerId !== sellerId) {
          throw new ApiError(403, "FORBIDDEN", "You can view reviews only for your own products.");
        }
      }

      const result = await reviewRepository.listBySeller(sellerId, {
        skip: normalized.skip,
        limit: normalized.limit,
        ...(normalized.rating !== undefined ? { rating: normalized.rating } : {}),
        ...(normalized.status !== undefined ? { status: normalized.status } : {}),
        ...(normalized.productId !== undefined ? { productId: normalized.productId } : {}),
      });
      return toPageResult(result, normalized.page, normalized.limit);
    },

    async listAll(admin, query) {
      assertAdmin(admin);
      const normalized = normalizePagination(query);
      const result = await reviewRepository.listAll({
        skip: normalized.skip,
        limit: normalized.limit,
        ...(normalized.rating !== undefined ? { rating: normalized.rating } : {}),
        ...(normalized.status !== undefined ? { status: normalized.status } : {}),
        ...(normalized.productId !== undefined ? { productId: normalized.productId } : {}),
      });
      return toPageResult(result, normalized.page, normalized.limit);
    },

    async removeByAdmin(admin, id, input) {
      const adminId = assertAdmin(admin);
      const reviewId = assertObjectId(id, "Review ID");
      const data = reviewModerationSchema.parse(input) as ReviewModerationData;
      const existing = await reviewRepository.findById(reviewId);

      if (!existing) {
        throw reviewNotFound();
      }
      if (existing.status === "REMOVED") {
        throw new ApiError(409, "REVIEW_ALREADY_REMOVED", "This review is already removed.");
      }

      const removed = await reviewRepository.removeByAdmin(reviewId, adminId, {
        reason: data.reason,
        moderatedBy: adminId,
      });
      if (!removed) {
        throw reviewNotFound();
      }
      return removed;
    },

    async upsertReply(seller, reviewId, input) {
      const sellerId = assertSeller(seller);
      const reviewIdHex = assertObjectId(reviewId, "Review ID");
      const text = input.text.trim();

      if (text.length === 0) {
        throw new ApiError(400, "VALIDATION_ERROR", "Reply text is required.");
      }
      if (text.length > 500) {
        throw new ApiError(400, "VALIDATION_ERROR", "Reply text must be at most 500 characters.");
      }

      const existing = await reviewRepository.findById(reviewIdHex);
      if (!existing) {
        throw reviewNotFound();
      }
      if (existing.status === "REMOVED") {
        throw new ApiError(409, "REVIEW_REMOVED", "Removed reviews cannot receive replies.");
      }

      // The reviewed product must belong to the authenticated seller.
      const product = await productRepository.findById(existing.productId);
      if (!product || product.sellerId !== sellerId) {
        throw new ApiError(403, "FORBIDDEN", "You can reply only to reviews of your own products.");
      }

      // An existing reply must belong to this seller before it can be updated.
      if (existing.sellerReply && existing.sellerReply.authorId !== sellerId) {
        throw new ApiError(403, "FORBIDDEN", "You can only edit your own reply.");
      }

      const updated = await reviewRepository.upsertReply(reviewIdHex, sellerId, text);
      if (!updated) {
        // Race lost (e.g., removed or reply now owned by another author).
        const current = await reviewRepository.findById(reviewIdHex);
        if (!current) {
          throw reviewNotFound();
        }
        if (current.status === "REMOVED") {
          throw new ApiError(409, "REVIEW_REMOVED", "Removed reviews cannot receive replies.");
        }
        if (current.sellerReply && current.sellerReply.authorId !== sellerId) {
          throw new ApiError(403, "FORBIDDEN", "You can only edit your own reply.");
        }
        throw new ApiError(409, "REVIEW_REPLY_CONFLICT", "The review reply could not be updated.");
      }
      return updated;
    },

    async listByBuyer(buyer, query) {
      const buyerId = assertBuyer(buyer);
      const normalized = normalizePagination(query);
      const [result, count] = await Promise.all([
        reviewRepository.listByBuyerId(buyerId, {
          skip: normalized.skip,
          limit: normalized.limit,
          ...(normalized.rating !== undefined ? { rating: normalized.rating } : {}),
          ...(normalized.status !== undefined ? { status: normalized.status } : {}),
          ...(normalized.productId !== undefined ? { productId: normalized.productId } : {}),
        }),
        reviewRepository.countByBuyerId(buyerId),
      ]);
      return toPageResult({ ...result, total: count }, normalized.page, normalized.limit);
    },

    async getProductReviewSummary(productId) {
      const parsedProductId = assertObjectId(productId, "Product ID");
      await assertProduct(parsedProductId);
      const result = await reviewRepository.listActiveByProduct(parsedProductId, {
        skip: 0,
        limit: 1,
      });
      return {
        averageRating: result.averageRating,
        total: result.total,
      };
    },
  };
}
