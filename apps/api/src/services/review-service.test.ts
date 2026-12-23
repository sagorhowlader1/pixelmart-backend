import type {
  AuthenticatedUser,
  ReviewCreateData,
  ReviewModerationData,
  ReviewUpdateData,
} from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";

import type { OrderRecord } from "../repositories/order-repository.js";
import type { ProductRecord } from "../repositories/product-repository.js";
import type { ReviewListResult, ReviewRecord } from "../repositories/review-repository.js";
import { createReviewService, type ReviewServiceDependencies } from "./review-service.js";

const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const sellerId = "507f1f77bcf86cd799439019";
const adminId = "507f1f77bcf86cd799439021";
const productId = "507f1f77bcf86cd799439020";
const otherProductId = "507f1f77bcf86cd799439022";
const reviewId = "507f1f77bcf86cd799439099";

function buyer(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: buyerId,
    name: "Buyer",
    email: "buyer@example.com",
    role: "buyer",
    blocked: false,
    ...overrides,
  };
}

function seller(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: sellerId,
    name: "Seller",
    email: "seller@example.com",
    role: "seller",
    blocked: false,
    ...overrides,
  };
}

function admin(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: adminId,
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    blocked: false,
    ...overrides,
  };
}

function product(overrides: Partial<ProductRecord> = {}): ProductRecord {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: productId,
    sellerId,
    categoryId: "507f1f77bcf86cd799439030",
    name: "Pro Creator Bundle",
    slug: "pro-creator-bundle",
    shortDescription: "A creator bundle",
    fullDescription: "A complete creator bundle.",
    thumbnail: {
      url: "https://example.com/thumb.png",
      storageKey: "imgbb/thumb",
      mimeType: "image/png",
      size: 1024,
    },
    previewImages: [],
    digitalFile: {
      storageKey: "private/products/bundle.zip",
      size: 1024,
    },
    regularPrice: 49,
    discountPrice: 39,
    tags: ["bundle"],
    fileType: "ZIP",
    fileSize: 1024,
    status: "PUBLISHED",
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function qualifyingOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  const now = new Date("2026-01-02T00:00:00.000Z");
  return {
    id: "507f1f77bcf86cd799439040",
    buyerId,
    items: [
      {
        productId,
        name: "Pro Creator Bundle",
        slug: "pro-creator-bundle",
        thumbnail: { url: "https://example.com/thumb.png" },
        fileType: "ZIP",
        quantity: 1,
        regularPrice: 49,
        discountPrice: 39,
        unitPrice: 39,
        lineTotal: 39,
      },
    ],
    itemCount: 1,
    subtotal: 49,
    discount: 10,
    total: 39,
    currency: "BDT",
    orderStatus: "COMPLETED",
    paymentStatus: "PAID",
    idempotencyKeyHash: "hash",
    createdAt: now,
    updatedAt: now,
    ...overrides,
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

function emptyList(): ReviewListResult {
  return { reviews: [], total: 0, averageRating: null };
}

function createData(overrides: Partial<ReviewCreateData> = {}): ReviewCreateData {
  return {
    productId,
    rating: 5,
    comment: "Excellent digital product.",
    ...overrides,
  };
}

function createDependencies(
  overrides: {
    reviewRepository?: Partial<ReviewServiceDependencies["reviewRepository"]>;
    orderRepository?: Partial<ReviewServiceDependencies["orderRepository"]>;
    productRepository?: Partial<ReviewServiceDependencies["productRepository"]>;
  } = {},
) {
  const reviewRepository: ReviewServiceDependencies["reviewRepository"] = {
    create: vi.fn(async (data) =>
      review({
        buyerId: data.buyerId,
        productId: data.productId,
        sellerId: data.sellerId,
        rating: data.rating,
        comment: data.comment,
      }),
    ),
    findById: vi.fn(async () => null),
    findByBuyerAndProduct: vi.fn(async () => null),
    updateByBuyerId: vi.fn(async () => null),
    deleteByBuyerId: vi.fn(async () => false),
    listByBuyerId: vi.fn(async () => emptyList()),
    countByBuyerId: vi.fn(async () => 0),
    listActiveByProduct: vi.fn(async () => emptyList()),
    listRecentActive: vi.fn(async () => []),
    listBySeller: vi.fn(async () => emptyList()),
    listAll: vi.fn(async () => emptyList()),
    removeByAdmin: vi.fn(async () => null),
    upsertReply: vi.fn(async () => null),
    ...overrides.reviewRepository,
  };

  const orderRepository: ReviewServiceDependencies["orderRepository"] = {
    findPaidCompletedByBuyerAndProduct: vi.fn(async () => qualifyingOrder()),
    ...overrides.orderRepository,
  };

  const productRepository: ReviewServiceDependencies["productRepository"] = {
    findById: vi.fn(async () => product()),
    ...overrides.productRepository,
  };

  return {
    dependencies: { reviewRepository, orderRepository, productRepository },
  };
}

describe("review service", () => {
  it("creates a review for a successful paid completed purchase", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    const result = await service.create(buyer(), createData());

    expect(result).toMatchObject({ buyerId, productId, sellerId, rating: 5 });
    expect(dependencies.orderRepository.findPaidCompletedByBuyerAndProduct).toHaveBeenCalledWith(
      buyerId,
      productId,
    );
  });

  it("rejects creation without a qualifying purchase", async () => {
    const { dependencies } = createDependencies({
      orderRepository: {
        findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      statusCode: 409,
      code: "PURCHASE_NOT_VERIFIED",
    });
  });

  it("rejects unpaid orders", async () => {
    const { dependencies } = createDependencies({
      orderRepository: {
        findPaidCompletedByBuyerAndProduct: vi.fn(async () =>
          qualifyingOrder({ paymentStatus: "UNPAID" }),
        ),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      code: "PURCHASE_NOT_VERIFIED",
    });
  });

  it("rejects incomplete orders", async () => {
    const { dependencies } = createDependencies({
      orderRepository: {
        findPaidCompletedByBuyerAndProduct: vi.fn(async () =>
          qualifyingOrder({ orderStatus: "PENDING_PAYMENT" }),
        ),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      code: "PURCHASE_NOT_VERIFIED",
    });
  });

  it("rejects orders belonging to another buyer", async () => {
    const { dependencies } = createDependencies({
      orderRepository: {
        findPaidCompletedByBuyerAndProduct: vi.fn(async () =>
          qualifyingOrder({ buyerId: otherBuyerId }),
        ),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      code: "PURCHASE_NOT_VERIFIED",
    });
  });

  it("rejects orders that do not contain the product", async () => {
    const { dependencies } = createDependencies({
      orderRepository: {
        findPaidCompletedByBuyerAndProduct: vi.fn(async () =>
          qualifyingOrder({
            items: [
              {
                ...qualifyingOrder().items[0]!,
                productId: otherProductId,
              },
            ],
          }),
        ),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      code: "PURCHASE_NOT_VERIFIED",
    });
  });

  it("rejects sellers reviewing their own product", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    await expect(service.create(buyer({ id: sellerId }), createData())).rejects.toMatchObject({
      statusCode: 403,
      code: "SELLER_CANNOT_REVIEW_OWN_PRODUCT",
    });
  });

  it("rejects reviews for nonexistent products", async () => {
    const { dependencies } = createDependencies({
      productRepository: { findById: vi.fn(async () => null) },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      statusCode: 404,
      code: "PRODUCT_NOT_FOUND",
    });
  });

  it("rejects duplicate buyer/product reviews", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findByBuyerAndProduct: vi.fn(async () => review()),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.create(buyer(), createData())).rejects.toMatchObject({
      statusCode: 409,
      code: "REVIEW_ALREADY_EXISTS",
    });
  });

  it("allows a buyer to update their own active review", async () => {
    const updated = review({ rating: 4, comment: "Updated review comment." });
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => review()),
        updateByBuyerId: vi.fn(async () => updated),
      },
    });
    const service = createReviewService(dependencies);
    const data: ReviewUpdateData = { rating: 4, comment: "Updated review comment." };

    await expect(service.update(buyer(), reviewId, data)).resolves.toMatchObject({
      rating: 4,
      comment: "Updated review comment.",
    });
  });

  it("rejects updating another buyer's review", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => review({ buyerId: otherBuyerId })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(
      service.update(buyer(), reviewId, { rating: 4, comment: "Updated review comment." }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("allows a buyer to delete their own active review", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => review()),
        deleteByBuyerId: vi.fn(async () => true),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.delete(buyer(), reviewId)).resolves.toEqual({ deleted: true });
  });

  it("rejects deleting another buyer's review", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => review({ buyerId: otherBuyerId })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.delete(buyer(), reviewId)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
  });

  it("allows a seller to read only their own product reviews", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        listBySeller: vi.fn(async () => ({
          reviews: [review()],
          total: 1,
          averageRating: 5,
        })),
      },
      productRepository: {
        findById: vi.fn(async () => product({ sellerId: sellerId })),
      },
    });
    const service = createReviewService(dependencies);

    const result = await service.listBySeller(seller(), { productId });
    expect(result.reviews).toHaveLength(1);
  });

  it("rejects a seller reading another seller's product reviews", async () => {
    const { dependencies } = createDependencies({
      productRepository: {
        findById: vi.fn(async () => product({ sellerId: "507f1f77bcf86cd799439031" })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.listBySeller(seller(), { productId })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
  });

  it("rejects seller moderation", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    await expect(
      service.removeByAdmin(seller(), reviewId, {
        reason: "The review contains prohibited content.",
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("preserves database-resolved display names in admin list results", async () => {
    const setup = createDependencies({
      reviewRepository: {
        listAll: vi.fn(async () => ({
          reviews: [review({ buyerName: "Ava Maker", productName: "Pro Creator Bundle" })],
          total: 1,
          averageRating: 5,
        })),
      },
    });
    const { dependencies } = setup;
    const service = createReviewService(dependencies);

    const result = await service.listAll(admin());
    expect(result.reviews[0]).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
    });
  });

  it("allows admin to remove a review with a valid reason", async () => {
    const removed = review({
      status: "REMOVED",
      moderationReason: "The review contains prohibited content.",
      moderatedBy: adminId,
    });
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => review()),
        removeByAdmin: vi.fn(async () => removed),
      },
    });
    const service = createReviewService(dependencies);

    await expect(
      service.removeByAdmin(admin(), reviewId, {
        reason: "The review contains prohibited content.",
      }),
    ).resolves.toMatchObject({
      status: "REMOVED",
      moderationReason: "The review contains prohibited content.",
    });
  });

  it("rejects admin moderation with an invalid or missing reason", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: { findById: vi.fn(async () => review()) },
    });
    const service = createReviewService(dependencies);

    await expect(
      service.removeByAdmin(admin(), reviewId, { reason: "short" } as ReviewModerationData),
    ).rejects.toBeInstanceOf(Error);
  });

  it("public product reviews exclude removed reviews", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        listActiveByProduct: vi.fn(async () => ({
          reviews: [review({ status: "ACTIVE" })],
          total: 1,
          averageRating: 5,
        })),
      },
    });
    const service = createReviewService(dependencies);

    const result = await service.listActiveByProduct(productId);
    expect(result.reviews.every((item) => item.status === "ACTIVE")).toBe(true);
  });

  it("lists the authenticated buyer's own reviews and pagination count", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        listByBuyerId: vi.fn(async () => ({
          reviews: [review()],
          total: 1,
          averageRating: 5,
        })),
        countByBuyerId: vi.fn(async () => 1),
      },
    });
    const service = createReviewService(dependencies);

    const result = await service.listByBuyer(buyer(), { page: 1, limit: 12 });
    expect(result.reviews).toHaveLength(1);
    expect(result.total).toBe(1);
  });

  it("returns the active review summary and average rating", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        listActiveByProduct: vi.fn(async () => ({
          reviews: [review()],
          total: 1,
          averageRating: 5,
        })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.getProductReviewSummary(productId)).resolves.toEqual({
      averageRating: 5,
      total: 1,
    });
  });

  it("uses the default and custom limits for recent public reviews", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    await expect(service.listRecentActive()).resolves.toEqual([]);
    expect(dependencies.reviewRepository.listRecentActive).toHaveBeenCalledWith(4);

    await service.listRecentActive(2);
    expect(dependencies.reviewRepository.listRecentActive).toHaveBeenLastCalledWith(2);
  });

  it("rejects invalid recent-review limits", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    for (const limit of [0, 21, 1.5]) {
      await expect(service.listRecentActive(limit)).rejects.toMatchObject({
        statusCode: 400,
        code: "VALIDATION_ERROR",
      });
    }
    expect(dependencies.reviewRepository.listRecentActive).not.toHaveBeenCalled();
  });

  it("rejects non-buyer create, update, and delete operations", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    await expect(service.create(seller(), createData())).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects removed reviews for update and delete", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => review({ status: "REMOVED" })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(
      service.update(buyer(), reviewId, { rating: 4, comment: "Updated review comment." }),
    ).rejects.toMatchObject({ code: "REVIEW_REMOVED" });
    await expect(service.delete(buyer(), reviewId)).rejects.toMatchObject({
      code: "REVIEW_REMOVED",
    });
  });
});

describe("review service seller reply", () => {
  function replyReview(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
    return review({ sellerReply: null, ...overrides });
  }

  it("lets the owning seller create a reply", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => replyReview()),
        upsertReply: vi.fn(async (_id, _seller, text) =>
          replyReview({
            sellerReply: {
              authorId: sellerId,
              text,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          }),
        ),
      },
    });
    const service = createReviewService(dependencies);

    const result = await service.upsertReply(seller(), reviewId, {
      text: "Thanks for the purchase!",
    });

    expect(result.sellerReply).toMatchObject({
      authorId: sellerId,
      text: "Thanks for the purchase!",
    });
    expect(dependencies.reviewRepository.upsertReply).toHaveBeenCalledWith(
      reviewId,
      sellerId,
      "Thanks for the purchase!",
    );
  });

  it("lets the owning seller edit their existing reply", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () =>
          replyReview({
            sellerReply: {
              authorId: sellerId,
              text: "Original reply",
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          }),
        ),
        upsertReply: vi.fn(async (_id, _seller, text) =>
          replyReview({
            sellerReply: {
              authorId: sellerId,
              text,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          }),
        ),
      },
    });
    const service = createReviewService(dependencies);

    const result = await service.upsertReply(seller(), reviewId, { text: "Edited reply" });

    expect(result.sellerReply?.text).toBe("Edited reply");
    expect(dependencies.reviewRepository.upsertReply).toHaveBeenCalledWith(
      reviewId,
      sellerId,
      "Edited reply",
    );
  });

  it("rejects a seller replying to another seller's product review", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => replyReview()),
      },
      productRepository: {
        findById: vi.fn(async () => product({ sellerId: "507f1f77bcf86cd799439031" })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.upsertReply(seller(), reviewId, { text: "Hi" })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(dependencies.reviewRepository.upsertReply).not.toHaveBeenCalled();
  });

  it("rejects editing a reply that belongs to another author", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () =>
          replyReview({
            sellerReply: {
              authorId: "507f1f77bcf86cd799439032",
              text: "Other seller reply",
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          }),
        ),
        upsertReply: vi.fn(async () => replyReview()),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.upsertReply(seller(), reviewId, { text: "Nope" })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(dependencies.reviewRepository.upsertReply).not.toHaveBeenCalled();
  });

  it("rejects replies on removed reviews", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => replyReview({ status: "REMOVED" })),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.upsertReply(seller(), reviewId, { text: "Hi" })).rejects.toMatchObject({
      code: "REVIEW_REMOVED",
    });
    expect(dependencies.reviewRepository.upsertReply).not.toHaveBeenCalled();
  });

  it("returns a conflict when the upsert loses the race to another author", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => replyReview()),
        upsertReply: vi.fn(async () => null),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.upsertReply(seller(), reviewId, { text: "Hi" })).rejects.toMatchObject({
      code: "REVIEW_REPLY_CONFLICT",
    });
  });

  it("rejects non-seller reply attempts", async () => {
    const { dependencies } = createDependencies();
    const service = createReviewService(dependencies);

    await expect(service.upsertReply(buyer(), reviewId, { text: "Hi" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(service.upsertReply(admin(), reviewId, { text: "Hi" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects blank or oversized reply text at the service boundary", async () => {
    const { dependencies } = createDependencies({
      reviewRepository: {
        findById: vi.fn(async () => replyReview()),
      },
    });
    const service = createReviewService(dependencies);

    await expect(service.upsertReply(seller(), reviewId, { text: "   " })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(
      service.upsertReply(seller(), reviewId, { text: "x".repeat(501) }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(dependencies.reviewRepository.upsertReply).not.toHaveBeenCalled();
  });
});
