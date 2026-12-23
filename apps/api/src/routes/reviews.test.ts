import { type AuthenticatedUser } from "@pixelmart/shared";
import express, { type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import type { RecentReviewRecord, ReviewRecord } from "../repositories/review-repository.js";
import { createVerifyRole } from "../middleware/verify-role.js";
import { type ReviewPageResult, type ReviewService } from "../services/review-service.js";
import { createReviewsRouter, REVIEW_API_ROUTES } from "./reviews.js";

const buyerId = "507f1f77bcf86cd799439017";
const sellerId = "507f1f77bcf86cd799439018";
const adminId = "507f1f77bcf86cd799439019";
const productId = "507f1f77bcf86cd799439020";
const reviewId = "507f1f77bcf86cd799439099";

function authUser(role: AuthenticatedUser["role"], id: string): AuthenticatedUser {
  return {
    id,
    name: "Test User",
    email: "test@example.com",
    role,
    blocked: false,
  };
}

function review(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
  const now = new Date("2026-01-03T00:00:00.000Z");
  return {
    id: reviewId,
    buyerId,
    productId,
    sellerId,
    buyerName: "Ava Maker",
    productName: "Pro Creator Bundle",
    rating: 5,
    comment: "Excellent digital product.",
    status: "ACTIVE",
    sellerReply: null,
    createdAt: now,
    updatedAt: now,
    moderationReason: null,
    moderatedBy: null,
    moderatedAt: null,
    ...overrides,
  };
}

function recentReview(overrides: Partial<RecentReviewRecord> = {}): RecentReviewRecord {
  return {
    ...review(),
    product: {
      id: productId,
      categoryId: "507f1f77bcf86cd799439030",
      name: "Pro Creator Bundle",
      slug: "pro-creator-bundle",
      shortDescription: "A creator bundle",
      thumbnail: { url: "https://example.com/thumb.png" },
      regularPrice: 49,
      discountPrice: 39,
      tags: ["bundle"],
      fileType: "ZIP",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    ...overrides,
  };
}

function page(overrides: Partial<ReviewPageResult> = {}): ReviewPageResult {
  return {
    reviews: [],
    total: 0,
    averageRating: null,
    page: 1,
    limit: 12,
    totalPages: 0,
    ...overrides,
  };
}

function mockService(overrides: Partial<ReviewService> = {}): ReviewService {
  return {
    create: vi.fn(async (_buyer, input) => {
      return review({
        buyerId: _buyer.id,
        productId: input.productId,
        rating: input.rating,
        comment: input.comment,
      });
    }),
    update: vi.fn(async (_buyer, _id, input) =>
      review({ rating: input.rating, comment: input.comment }),
    ),
    delete: vi.fn(async () => ({ deleted: true as const })),
    listActiveByProduct: vi.fn(async () => page()),
    listRecentActive: vi.fn(async () => []),
    listBySeller: vi.fn(async () => page()),
    listAll: vi.fn(async () => page()),
    removeByAdmin: vi.fn(async (_admin, _id, input) =>
      review({
        status: "REMOVED",
        moderationReason: input.reason,
        moderatedBy: _admin.id,
      }),
    ),
    listByBuyer: vi.fn(async () => page()),
    getProductReviewSummary: vi.fn(async () => ({ averageRating: 5, total: 1 })),
    upsertReply: vi.fn(async (_seller, _id, input) =>
      review({
        sellerReply: {
          authorId: _seller.id,
          text: input.text,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }),
    ),
    ...overrides,
  };
}

function createTestApp(service: ReviewService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    const id = req.header("x-test-user-id");
    if (role === "buyer" || role === "seller" || role === "admin") {
      req.authUser = authUser(
        role,
        id ?? (role === "buyer" ? buyerId : role === "seller" ? sellerId : adminId),
      );
    }
    next();
  });

  const verifyToken: RequestHandler = (req, _res, next) => {
    if (!req.authUser) {
      next(new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint."));
      return;
    }
    next();
  };

  app.use(
    createReviewsRouter({
      verifyToken,
      verifyBuyer: createVerifyRole("buyer"),
      verifySeller: createVerifyRole("seller"),
      verifyAdmin: createVerifyRole("admin"),
      service,
    }),
  );
  app.use(errorHandler);
  return app;
}

describe("review routes", () => {
  it("lists active public product reviews", async () => {
    const service = mockService({
      listActiveByProduct: vi.fn(async () =>
        page({
          reviews: [review({ buyerName: "Ava Maker", productName: "Pro Creator Bundle" })],
          total: 1,
          averageRating: 5,
          totalPages: 1,
        }),
      ),
    });
    const app = createTestApp(service);

    const response = await request(app).get(
      `${REVIEW_API_ROUTES.PUBLIC_PRODUCT.replace(":productId", productId)}?page=1&limit=12`,
    );

    expect(response.status).toBe(200);
    expect(response.body.data.reviews).toHaveLength(1);
    expect(response.body.data.reviews[0]).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
    });
    expect(JSON.stringify(response.body)).not.toContain("email");
    expect(JSON.stringify(response.body)).not.toContain("buyerId");
    expect(JSON.stringify(response.body)).not.toContain("sellerId");
    expect(JSON.stringify(response.body)).not.toContain("moderatedBy");
  });

  it("returns the public product review summary", async () => {
    const service = mockService();
    const app = createTestApp(service);

    const response = await request(app).get(
      REVIEW_API_ROUTES.PUBLIC_SUMMARY.replace(":productId", productId),
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ averageRating: 5, total: 1 });
  });

  it("serves recent reviews publicly with the default limit and safe fields", async () => {
    const service = mockService({
      listRecentActive: vi.fn(async () => [recentReview()]),
    });

    const response = await request(createTestApp(service)).get(REVIEW_API_ROUTES.RECENT);

    expect(response.status).toBe(200);
    expect(service.listRecentActive).toHaveBeenCalledWith(4);
    expect(response.body.data.limit).toBe(4);
    expect(response.body.data.reviews).toHaveLength(1);
    expect(response.body.data.reviews[0]).toMatchObject({
      id: reviewId,
      productId,
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
      status: "ACTIVE",
      product: { id: productId, name: "Pro Creator Bundle", slug: "pro-creator-bundle" },
    });

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(buyerId);
    expect(serialized).not.toContain(sellerId);
    expect(serialized).not.toContain("test@example.com");
    expect(serialized).not.toContain("moderationReason");
    expect(serialized).not.toContain("storageKey");
  });

  it("accepts a custom recent limit and validates invalid limits", async () => {
    const service = mockService();
    const app = createTestApp(service);

    const custom = await request(app).get(`${REVIEW_API_ROUTES.RECENT}?limit=2`);
    expect(custom.status).toBe(200);
    expect(service.listRecentActive).toHaveBeenCalledWith(2);

    for (const query of ["limit=0", "limit=21", "limit=abc", `buyerId=${buyerId}`]) {
      const invalid = await request(app).get(`${REVIEW_API_ROUTES.RECENT}?${query}`);
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(service.listRecentActive).toHaveBeenCalledTimes(1);
  });

  it("returns an empty recent-review list when there are no matches", async () => {
    const response = await request(createTestApp(mockService())).get(REVIEW_API_ROUTES.RECENT);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ reviews: [], limit: 4 });
  });

  it("rejects invalid public pagination and unknown query parameters", async () => {
    const app = createTestApp(mockService());

    const invalid = await request(app).get(
      `${REVIEW_API_ROUTES.PUBLIC_PRODUCT.replace(":productId", productId)}?page=0`,
    );
    const unknown = await request(app).get(
      `${REVIEW_API_ROUTES.PUBLIC_PRODUCT.replace(":productId", productId)}?buyerId=${buyerId}`,
    );

    expect(invalid.status).toBe(400);
    expect(unknown.status).toBe(400);
  });

  it("creates a review for a Buyer and derives the Buyer identity", async () => {
    const service = mockService({
      create: vi.fn(async (_buyer, input) =>
        review({
          buyerId: _buyer.id,
          buyerName: "Ava Maker",
          productName: "Pro Creator Bundle",
          productId: input.productId,
          rating: input.rating,
          comment: input.comment,
        }),
      ),
    });
    const app = createTestApp(service);

    const response = await request(app)
      .post(REVIEW_API_ROUTES.BASE)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({ productId, rating: 5, comment: "Excellent digital product." });

    expect(response.status).toBe(201);
    expect(response.body.data.review).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
    });
    expect(JSON.stringify(response.body)).not.toContain("buyerId");
    expect(JSON.stringify(response.body)).not.toContain("sellerId");
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ id: buyerId, role: "buyer" }),
      expect.objectContaining({ productId, rating: 5 }),
    );
  });

  it("rejects ownership fields in Buyer creation payloads", async () => {
    const app = createTestApp(mockService());

    const response = await request(app)
      .post(REVIEW_API_ROUTES.BASE)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({
        productId,
        rating: 5,
        comment: "Excellent digital product.",
        buyerId,
        sellerId,
        orderId: "507f1f77bcf86cd799439040",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects buyerName and productName in Buyer create and update payloads", async () => {
    const app = createTestApp(mockService());

    const createResponse = await request(app)
      .post(REVIEW_API_ROUTES.BASE)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({
        productId,
        rating: 5,
        comment: "Excellent digital product.",
        buyerName: "Ava Maker",
        productName: "Pro Creator Bundle",
      });
    const updateResponse = await request(app)
      .patch(REVIEW_API_ROUTES.BY_ID.replace(":reviewId", reviewId))
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({
        rating: 4,
        comment: "Updated review comment.",
        buyerName: "Ava Maker",
        productName: "Pro Creator Bundle",
      });

    expect(createResponse.status).toBe(400);
    expect(createResponse.body.error.code).toBe("VALIDATION_ERROR");
    expect(updateResponse.status).toBe(400);
    expect(updateResponse.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects unauthenticated and Seller review creation", async () => {
    const app = createTestApp(mockService());

    const unauthenticated = await request(app).post(REVIEW_API_ROUTES.BASE).send({
      productId,
      rating: 5,
      comment: "Excellent digital product.",
    });
    const seller = await request(app)
      .post(REVIEW_API_ROUTES.BASE)
      .set("x-test-role", "seller")
      .set("x-test-user-id", sellerId)
      .send({ productId, rating: 5, comment: "Excellent digital product." });

    expect(unauthenticated.status).toBe(401);
    expect(seller.status).toBe(403);
  });

  it("updates and deletes a review for a Buyer", async () => {
    const service = mockService({
      update: vi.fn(async (_buyer, _id, input) =>
        review({
          buyerName: "Ava Maker",
          productName: "Pro Creator Bundle",
          rating: input.rating,
          comment: input.comment,
        }),
      ),
    });
    const app = createTestApp(service);
    const path = REVIEW_API_ROUTES.BY_ID.replace(":reviewId", reviewId);

    const patch = await request(app)
      .patch(path)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({ rating: 4, comment: "Updated review comment." });
    const remove = await request(app)
      .delete(path)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId);

    expect(patch.status).toBe(200);
    expect(remove.status).toBe(200);
    expect(patch.body.data.review).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
    });
    expect(JSON.stringify(patch.body)).not.toContain("buyerId");
    expect(JSON.stringify(patch.body)).not.toContain("sellerId");
  });

  it("lists only Buyer-owned reviews for the Buyer endpoint", async () => {
    const service = mockService();
    const app = createTestApp(service);

    const response = await request(app)
      .get(`${REVIEW_API_ROUTES.BUYER_MINE}?page=1&limit=12`)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId);

    expect(response.status).toBe(200);
    expect(service.listByBuyer).toHaveBeenCalledWith(
      expect.objectContaining({ id: buyerId, role: "buyer" }),
      expect.objectContaining({ page: 1, limit: 12 }),
    );
  });

  it("allows a Seller to access seller reviews but not admin moderation", async () => {
    const service = mockService();
    const app = createTestApp(service);

    const sellerResponse = await request(app)
      .get(`${REVIEW_API_ROUTES.SELLER_MINE}?page=1&limit=12`)
      .set("x-test-role", "seller")
      .set("x-test-user-id", sellerId);
    const adminResponse = await request(app)
      .get(REVIEW_API_ROUTES.ADMIN_LIST)
      .set("x-test-role", "seller")
      .set("x-test-user-id", sellerId);

    expect(sellerResponse.status).toBe(200);
    expect(adminResponse.status).toBe(403);
  });

  it("prevents a Buyer from accessing seller and admin endpoints", async () => {
    const app = createTestApp(mockService());

    const sellerResponse = await request(app)
      .get(REVIEW_API_ROUTES.SELLER_MINE)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId);
    const adminResponse = await request(app)
      .get(REVIEW_API_ROUTES.ADMIN_LIST)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId);

    expect(sellerResponse.status).toBe(403);
    expect(adminResponse.status).toBe(403);
  });

  it("allows an Admin to list reviews", async () => {
    const service = mockService();
    const app = createTestApp(service);

    const response = await request(app)
      .get(`${REVIEW_API_ROUTES.ADMIN_LIST}?status=REMOVED&page=1&limit=12`)
      .set("x-test-role", "admin")
      .set("x-test-user-id", adminId);

    expect(response.status).toBe(200);
    expect(service.listAll).toHaveBeenCalled();
  });

  it("allows an Admin to remove a review and derives moderator identity", async () => {
    const service = mockService({
      removeByAdmin: vi.fn(async (_admin, _id, input) =>
        review({
          buyerName: "Ava Maker",
          productName: "Pro Creator Bundle",
          status: "REMOVED",
          moderationReason: input.reason,
          moderatedBy: _admin.id,
          moderatedAt: new Date("2026-01-04T00:00:00.000Z"),
        }),
      ),
    });
    const app = createTestApp(service);

    const response = await request(app)
      .patch(REVIEW_API_ROUTES.ADMIN_REMOVE.replace(":reviewId", reviewId))
      .set("x-test-role", "admin")
      .set("x-test-user-id", adminId)
      .send({ reason: "The review contains prohibited content." });

    expect(response.status).toBe(200);
    expect(service.removeByAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ id: adminId, role: "admin" }),
      reviewId,
      expect.objectContaining({ reason: "The review contains prohibited content." }),
    );
    expect(JSON.stringify(response.body)).not.toContain("buyerId");
    expect(JSON.stringify(response.body)).not.toContain("sellerId");
    expect(JSON.stringify(response.body)).not.toContain("moderatedBy");
    expect(response.body.data.review).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
      status: "REMOVED",
      moderationReason: "The review contains prohibited content.",
    });
  });

  it("rejects missing moderation reason and moderator identity fields", async () => {
    const app = createTestApp(mockService());
    const path = REVIEW_API_ROUTES.ADMIN_REMOVE.replace(":reviewId", reviewId);

    const missing = await request(app)
      .patch(path)
      .set("x-test-role", "admin")
      .set("x-test-user-id", adminId)
      .send({});
    const clientModerator = await request(app)
      .patch(path)
      .set("x-test-role", "admin")
      .set("x-test-user-id", adminId)
      .send({
        reason: "The review contains prohibited content.",
        moderatedBy: buyerId,
      });

    expect(missing.status).toBe(400);
    expect(clientModerator.status).toBe(400);
  });

  it("rejects invalid review and product ObjectIds", async () => {
    const app = createTestApp(mockService());

    const publicResponse = await request(app).get(
      REVIEW_API_ROUTES.PUBLIC_PRODUCT.replace(":productId", "bad-id"),
    );
    const updateResponse = await request(app)
      .patch(REVIEW_API_ROUTES.BY_ID.replace(":reviewId", "bad-id"))
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({ rating: 4, comment: "Updated review comment." });

    expect(publicResponse.status).toBe(400);
    expect(updateResponse.status).toBe(400);
  });

  it("maps service errors through the existing error handler", async () => {
    const service = mockService({
      create: vi.fn(async () => {
        throw new ApiError(409, "PURCHASE_NOT_VERIFIED", "Purchase not verified.");
      }),
    });
    const app = createTestApp(service);

    const response = await request(app)
      .post(REVIEW_API_ROUTES.BASE)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", buyerId)
      .send({
        productId,
        rating: 5,
        comment: "Excellent digital product.",
      });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: "PURCHASE_NOT_VERIFIED",
        message: "Purchase not verified.",
      },
    });
  });

  describe("seller reply endpoint", () => {
    const replyPath = REVIEW_API_ROUTES.SELLER_REPLY.replace(":reviewId", reviewId);

    it("allows the owning seller to upsert a reply using JWT identity", async () => {
      const service = mockService({
        upsertReply: vi.fn(async (_seller, _id, input) =>
          review({
            sellerReply: {
              authorId: _seller.id,
              text: input.text,
              createdAt: new Date("2026-01-05T00:00:00.000Z"),
              updatedAt: new Date("2026-01-05T00:00:00.000Z"),
            },
          }),
        ),
      });
      const app = createTestApp(service);

      const response = await request(app)
        .put(replyPath)
        .set("x-test-role", "seller")
        .set("x-test-user-id", sellerId)
        .send({ text: "Thanks for your purchase!" });

      expect(response.status).toBe(200);
      expect(service.upsertReply).toHaveBeenCalledWith(
        expect.objectContaining({ id: sellerId, role: "seller" }),
        reviewId,
        expect.objectContaining({ text: "Thanks for your purchase!" }),
      );
      expect(response.body.data.review.sellerReply).toMatchObject({
        text: "Thanks for your purchase!",
      });
      expect(response.body.data.review.sellerReply.authorId).toBeUndefined();
      // Internal authorId is preserved in MongoDB but must not leak in the public/seller response.
      expect(JSON.stringify(response.body)).not.toContain("authorId");
      // sellerId/buyerId/moderatedBy must not leak
      expect(JSON.stringify(response.body)).not.toContain("buyerId");
      expect(JSON.stringify(response.body)).not.toContain("sellerId");
      expect(JSON.stringify(response.body)).not.toContain("moderatedBy");
    });

    it("rejects a buyer and an admin from the reply endpoint", async () => {
      const app = createTestApp(mockService());

      const buyerResponse = await request(app)
        .put(replyPath)
        .set("x-test-role", "buyer")
        .set("x-test-user-id", buyerId)
        .send({ text: "Hi" });
      const adminResponse = await request(app)
        .put(replyPath)
        .set("x-test-role", "admin")
        .set("x-test-user-id", adminId)
        .send({ text: "Hi" });

      expect(buyerResponse.status).toBe(403);
      expect(adminResponse.status).toBe(403);
    });

    it("returns 401 when unauthenticated", async () => {
      const app = createTestApp(mockService());

      const response = await request(app).put(replyPath).send({ text: "Hi" });

      expect(response.status).toBe(401);
    });

    it("rejects blank, whitespace-only, oversized, and unknown-property bodies", async () => {
      const service = mockService();
      const app = createTestApp(service);

      for (const body of [
        { text: "   " },
        { text: "x".repeat(501) },
        { text: "ok", sellerId: buyerId },
      ]) {
        const response = await request(app)
          .put(replyPath)
          .set("x-test-role", "seller")
          .set("x-test-user-id", sellerId)
          .send(body);
        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }
      expect(service.upsertReply).not.toHaveBeenCalled();
    });

    it("maps a removed review to 409 and a cross-author conflict to 409", async () => {
      const removedService = mockService({
        upsertReply: vi.fn(async () => {
          throw new ApiError(409, "REVIEW_REMOVED", "Removed reviews cannot receive replies.");
        }),
      });
      const removed = await request(createTestApp(removedService))
        .put(replyPath)
        .set("x-test-role", "seller")
        .set("x-test-user-id", sellerId)
        .send({ text: "Hi" });
      expect(removed.status).toBe(409);

      const conflictService = mockService({
        upsertReply: vi.fn(async () => {
          throw new ApiError(
            409,
            "REVIEW_REPLY_CONFLICT",
            "The review reply could not be updated.",
          );
        }),
      });
      const conflict = await request(createTestApp(conflictService))
        .put(replyPath)
        .set("x-test-role", "seller")
        .set("x-test-user-id", sellerId)
        .send({ text: "Hi" });
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe("REVIEW_REPLY_CONFLICT");
    });
  });
});
