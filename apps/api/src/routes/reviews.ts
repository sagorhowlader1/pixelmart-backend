import {
  API_ROUTES,
  RECENT_REVIEW_DEFAULT_LIMIT,
  RECENT_REVIEW_MAX_LIMIT,
  isReviewStatus,
  reviewCreateSchema,
  reviewModerationSchema,
  reviewProductIdSchema,
  reviewUpdateSchema,
  sellerReplySchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
  type RecentReviewView,
  type ReviewAdminView,
  type ReviewStatus,
  type ReviewView,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyAdmin, verifyBuyer, verifySeller } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { orderRepository } from "../repositories/order-repository.js";
import { productRepository } from "../repositories/product-repository.js";
import { createReviewRepository } from "../repositories/review-repository.js";
import type { RecentReviewRecord, ReviewRecord } from "../repositories/review-repository.js";
import {
  createReviewService,
  REVIEW_DEFAULT_LIMIT,
  REVIEW_DEFAULT_PAGE,
  REVIEW_MAX_LIMIT,
  type ReviewPaginationQuery,
  type ReviewService,
} from "../services/review-service.js";

export const REVIEW_API_ROUTES = {
  PUBLIC_PRODUCT: "/api/reviews/products/:productId",
  PUBLIC_SUMMARY: "/api/reviews/products/:productId/summary",
  RECENT: API_ROUTES.REVIEWS.RECENT,
  BASE: "/api/reviews",
  BY_ID: "/api/reviews/:reviewId",
  BUYER_MINE: "/api/reviews/buyer/me",
  SELLER_MINE: "/api/reviews/seller/me",
  ADMIN_LIST: "/api/reviews/admin",
  ADMIN_REMOVE: "/api/reviews/admin/:reviewId/remove",
  SELLER_REPLY: "/api/reviews/:reviewId/reply",
} as const;

interface ReviewsRouterDependencies {
  verifyToken?: RequestHandler;
  verifyBuyer?: RequestHandler;
  verifySeller?: RequestHandler;
  verifyAdmin?: RequestHandler;
  service?: ReviewService;
}

function currentUser(request: Request): AuthenticatedUser {
  if (!request.authUser) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
  }
  return request.authUser;
}

function param(request: Request, name: string): string {
  const value = request.params[name];
  if (!value || Array.isArray(value)) {
    throw new ApiError(400, "INVALID_ID", `${name} is required.`);
  }
  return value;
}

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

function objectIdParam(request: Request, name: string): string {
  const value = param(request, name);
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${name} is not a valid MongoDB ObjectId.`);
  }
  return value;
}

function send(response: Response, data: unknown, statusCode = 200): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(statusCode).json(payload);
}

function toReviewView(record: ReviewRecord): ReviewView {
  return {
    id: record.id,
    productId: record.productId,
    buyerName: record.buyerName,
    productName: record.productName,
    rating: record.rating,
    comment: record.comment,
    status: record.status,
    sellerReply: record.sellerReply
      ? {
          text: record.sellerReply.text,
          createdAt: record.sellerReply.createdAt.toISOString(),
          updatedAt: record.sellerReply.updatedAt.toISOString(),
        }
      : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toRecentReviewView(record: RecentReviewRecord): RecentReviewView {
  return { ...toReviewView(record), product: record.product };
}

function toReviewAdminView(record: ReviewRecord): ReviewAdminView {
  return {
    ...toReviewView(record),
    moderationReason: record.moderationReason,
    moderatedAt: record.moderatedAt?.toISOString() ?? null,
  };
}

function singleQueryValue(request: Request, name: string): string | undefined {
  const value = request.query[name];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Query parameter "${name}" must be a single value.`,
    );
  }
  return value;
}

function rejectUnknownQueryKeys(request: Request, allowed: readonly string[]): void {
  const unknown = Object.keys(request.query).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new ApiError(400, "VALIDATION_ERROR", `Unknown query parameter "${unknown[0]}".`);
  }
}

function parsePositiveInteger(
  request: Request,
  name: "page" | "limit",
  maxLimit = REVIEW_MAX_LIMIT,
): number | undefined {
  const raw = singleQueryValue(request, name);
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", `${name} must be a positive integer.`);
  }
  if (name === "limit" && value > maxLimit) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Limit must be an integer between 1 and ${maxLimit}.`,
    );
  }
  return value;
}

function parseRating(request: Request): number | undefined {
  const raw = singleQueryValue(request, "rating");
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new ApiError(400, "VALIDATION_ERROR", "Rating filter is invalid.");
  }
  return value;
}

function parseStatus(request: Request): ReviewStatus | undefined {
  const raw = singleQueryValue(request, "status");
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  if (!isReviewStatus(raw)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Review status is invalid.");
  }
  return raw;
}

function parseProductFilter(request: Request): string | undefined {
  const raw = singleQueryValue(request, "productId");
  if (!raw || raw.trim() === "") {
    return undefined;
  }
  const parsed = reviewProductIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(400, "INVALID_ID", "Product ID is not a valid MongoDB ObjectId.");
  }
  return parsed.data;
}

function parseListQuery(request: Request, allowed: readonly string[]): ReviewPaginationQuery {
  rejectUnknownQueryKeys(request, allowed);
  const page = parsePositiveInteger(request, "page");
  const limit = parsePositiveInteger(request, "limit");
  const rating = parseRating(request);
  const status = allowed.includes("status") ? parseStatus(request) : undefined;
  const productId = allowed.includes("productId") ? parseProductFilter(request) : undefined;

  return {
    page: page ?? REVIEW_DEFAULT_PAGE,
    limit: limit ?? REVIEW_DEFAULT_LIMIT,
    ...(rating !== undefined ? { rating } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(productId !== undefined ? { productId } : {}),
  };
}

function defaultService(): ReviewService {
  return createReviewService({
    reviewRepository: createReviewRepository(),
    orderRepository,
    productRepository,
  });
}

export function createReviewsRouter(dependencies: ReviewsRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireBuyer = dependencies.verifyBuyer ?? verifyBuyer;
  const requireSeller = dependencies.verifySeller ?? verifySeller;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service = dependencies.service ?? defaultService();

  router.get(REVIEW_API_ROUTES.PUBLIC_PRODUCT, async (request: Request, response: Response) => {
    const productId = reviewProductIdSchema.parse(param(request, "productId"));
    const query = parseListQuery(request, ["page", "limit", "rating"]);
    const result = await service.listActiveByProduct(productId, query);
    send(response, {
      ...result,
      reviews: result.reviews.map(toReviewView),
    });
  });

  router.get(REVIEW_API_ROUTES.PUBLIC_SUMMARY, async (request: Request, response: Response) => {
    rejectUnknownQueryKeys(request, []);
    const productId = reviewProductIdSchema.parse(param(request, "productId"));
    const summary = await service.getProductReviewSummary(productId);
    send(response, summary);
  });

  // Public homepage feed: no auth, bounded limit, and only PUBLISHED products' ACTIVE reviews.
  router.get(REVIEW_API_ROUTES.RECENT, async (request: Request, response: Response) => {
    rejectUnknownQueryKeys(request, ["limit"]);
    const limit =
      parsePositiveInteger(request, "limit", RECENT_REVIEW_MAX_LIMIT) ??
      RECENT_REVIEW_DEFAULT_LIMIT;
    const reviews = await service.listRecentActive(limit);
    send(response, { reviews: reviews.map(toRecentReviewView), limit });
  });

  router.post(
    REVIEW_API_ROUTES.BASE,
    verifyAccessToken,
    requireBuyer,
    async (request: Request, response: Response) => {
      const data = reviewCreateSchema.parse(request.body);
      const review = await service.create(currentUser(request), data);
      send(response, { review: toReviewView(review) }, 201);
    },
  );

  router.patch(
    REVIEW_API_ROUTES.BY_ID,
    verifyAccessToken,
    requireBuyer,
    async (request: Request, response: Response) => {
      const data = reviewUpdateSchema.parse(request.body);
      const review = await service.update(
        currentUser(request),
        objectIdParam(request, "reviewId"),
        data,
      );
      send(response, { review: toReviewView(review) });
    },
  );

  router.delete(
    REVIEW_API_ROUTES.BY_ID,
    verifyAccessToken,
    requireBuyer,
    async (request: Request, response: Response) => {
      const result = await service.delete(currentUser(request), objectIdParam(request, "reviewId"));
      send(response, result);
    },
  );

  router.get(
    REVIEW_API_ROUTES.BUYER_MINE,
    verifyAccessToken,
    requireBuyer,
    async (request: Request, response: Response) => {
      const query = parseListQuery(request, ["page", "limit", "rating", "status", "productId"]);
      const result = await service.listByBuyer(currentUser(request), query);
      send(response, {
        ...result,
        reviews: result.reviews.map(toReviewView),
      });
    },
  );

  router.get(
    REVIEW_API_ROUTES.SELLER_MINE,
    verifyAccessToken,
    requireSeller,
    async (request: Request, response: Response) => {
      const query = parseListQuery(request, ["page", "limit", "rating", "status", "productId"]);
      const result = await service.listBySeller(currentUser(request), query);
      send(response, {
        ...result,
        reviews: result.reviews.map(toReviewView),
      });
    },
  );

  router.put(
    REVIEW_API_ROUTES.SELLER_REPLY,
    verifyAccessToken,
    requireSeller,
    async (request: Request, response: Response) => {
      const reviewId = objectIdParam(request, "reviewId");
      const data = sellerReplySchema.parse(request.body);
      const review = await service.upsertReply(currentUser(request), reviewId, data);
      send(response, { review: toReviewView(review) });
    },
  );

  router.get(
    REVIEW_API_ROUTES.ADMIN_LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const query = parseListQuery(request, ["page", "limit", "rating", "status", "productId"]);
      const result = await service.listAll(currentUser(request), query);
      send(response, {
        ...result,
        reviews: result.reviews.map(toReviewAdminView),
      });
    },
  );

  router.patch(
    REVIEW_API_ROUTES.ADMIN_REMOVE,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const data = reviewModerationSchema.parse(request.body);
      const review = await service.removeByAdmin(
        currentUser(request),
        objectIdParam(request, "reviewId"),
        data,
      );
      send(response, { review: toReviewAdminView(review) });
    },
  );

  return router;
}

export const reviewsRouter = createReviewsRouter();
