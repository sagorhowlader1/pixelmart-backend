import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { ReviewDocument } from "../types/review-documents.js";
import {
  createReviewRepository,
  type ReviewCreateRecord,
  type ReviewUpdateRecord,
} from "./review-repository.js";

const buyerId = "507f1f77bcf86cd799439017";
const sellerId = "507f1f77bcf86cd799439018";
const productId = "507f1f77bcf86cd799439020";
const reviewId = "507f1f77bcf86cd799439099";
const moderatorId = "507f1f77bcf86cd799439021";

function createRecord(overrides: Partial<ReviewCreateRecord> = {}): ReviewCreateRecord {
  return {
    buyerId,
    productId,
    sellerId,
    rating: 5,
    comment: "Excellent digital product.",
    ...overrides,
  };
}

function storedDocument(overrides: Partial<ReviewDocument> = {}): ReviewDocument {
  const now = new Date("2026-01-03T01:00:00.000Z");
  return {
    _id: new ObjectId(reviewId),
    buyerId: new ObjectId(buyerId),
    productId: new ObjectId(productId),
    sellerId: new ObjectId(sellerId),
    rating: 5,
    comment: "Excellent digital product.",
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now,
    moderationReason: null,
    moderatedBy: null,
    moderatedAt: null,
    ...overrides,
  };
}

function fakeReviews(documents: ReviewDocument[] = []) {
  const cursor = {
    sort: vi.fn(() => cursor),
    skip: vi.fn(() => cursor),
    limit: vi.fn(() => cursor),
    toArray: vi.fn(async (): Promise<ReviewDocument[]> => documents),
  };

  const aggregateCursor = {
    limit: vi.fn(() => aggregateCursor),
    next: vi.fn(async (): Promise<{ _id: null; averageRating: number } | null> => {
      if (documents.length === 0) {
        return null;
      }
      const total = documents.reduce((sum, document) => sum + document.rating, 0);
      return { _id: null, averageRating: total / documents.length };
    }),
  };

  const stubs = {
    createIndexes: vi.fn(async (): Promise<void> => undefined),
    insertOne: vi.fn(async (_document?: unknown): Promise<{ insertedId: ObjectId }> => ({
      insertedId: new ObjectId(),
    })),
    findOne: vi.fn(async (): Promise<ReviewDocument | null> => null),
    find: vi.fn((_filter?: unknown) => cursor),
    countDocuments: vi.fn(async (_filter?: unknown): Promise<number> => documents.length),
    aggregate: vi.fn(() => aggregateCursor),
    findOneAndUpdate: vi.fn(
      async (
        _filter?: unknown,
        _update?: unknown,
        _options?: unknown,
      ): Promise<ReviewDocument | null> => null,
    ),
    deleteOne: vi.fn(async (): Promise<{ deletedCount: number }> => ({ deletedCount: 0 })),
  };

  const users = {
    find: vi.fn(() => ({
      toArray: vi.fn(async () => [
        { _id: new ObjectId(buyerId), name: "Ava Maker", email: "private@example.com" },
      ]),
    })),
  };
  const products = {
    find: vi.fn(() => ({
      toArray: vi.fn(async () => [{ _id: new ObjectId(productId), name: "Pro Creator Bundle" }]),
    })),
  };

  return {
    collection: stubs as unknown as Collection<ReviewDocument>,
    usersCollection: users as unknown as Collection<{ _id: ObjectId; name?: unknown }>,
    productsCollection: products as unknown as Collection<{ _id: ObjectId; name?: unknown }>,
    stubs,
  };
}

describe("review repository", () => {
  it("creates buyer/product uniqueness and listing indexes", async () => {
    const reviews = fakeReviews();
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    await repository.ensureIndexes();

    expect(reviews.stubs.createIndexes).toHaveBeenCalledWith([
      {
        key: { buyerId: 1, productId: 1 },
        name: "review_buyer_product_unique",
        unique: true,
      },
      {
        key: { productId: 1, status: 1, createdAt: -1, _id: -1 },
        name: "review_product_status_created_at",
      },
      {
        key: { sellerId: 1, productId: 1, rating: 1, createdAt: -1 },
        name: "review_seller_product_rating_created_at",
      },
      {
        key: { status: 1, createdAt: -1, _id: -1 },
        name: "review_status_created_at",
      },
      {
        key: { buyerId: 1, createdAt: -1, _id: -1 },
        name: "review_buyer_created_at",
      },
    ]);
  });

  it("creates an active review with server timestamps and ownership ids", async () => {
    const reviews = fakeReviews();
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    const record = await repository.create(createRecord());

    const inserted = reviews.stubs.insertOne.mock.calls[0]?.[0] as ReviewDocument;
    expect(inserted.buyerId).toBeInstanceOf(ObjectId);
    expect(inserted.productId.toHexString()).toBe(productId);
    expect(inserted.sellerId.toHexString()).toBe(sellerId);
    expect(inserted.status).toBe("ACTIVE");
    expect(inserted.createdAt).toBeInstanceOf(Date);
    expect(inserted.updatedAt).toBeInstanceOf(Date);
    expect(record).toMatchObject({
      buyerId,
      productId,
      sellerId,
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
      rating: 5,
      comment: "Excellent digital product.",
      status: "ACTIVE",
    });
  });

  it("maps duplicate buyer/product inserts to a 409 error", async () => {
    const reviews = fakeReviews();
    reviews.stubs.insertOne.mockRejectedValue(
      new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 }),
    );
    const repository = createReviewRepository({ reviews: () => reviews.collection });

    await expect(repository.create(createRecord())).rejects.toMatchObject({
      statusCode: 409,
      code: "REVIEW_ALREADY_EXISTS",
    });
  });

  it("finds reviews by id and by buyer/product", async () => {
    const document = storedDocument();
    const reviews = fakeReviews([document]);
    reviews.stubs.findOne.mockResolvedValue(document);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    await expect(repository.findById(reviewId)).resolves.toMatchObject({
      id: reviewId,
      status: "ACTIVE",
    });
    await expect(repository.findByBuyerAndProduct(buyerId, productId)).resolves.toMatchObject({
      buyerId,
      productId,
    });

    expect(reviews.stubs.findOne).toHaveBeenNthCalledWith(1, { _id: new ObjectId(reviewId) });
    expect(reviews.stubs.findOne).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        buyerId: new ObjectId(buyerId),
        productId: new ObjectId(productId),
      }),
    );
  });

  it("updates only an active review owned by the explicit buyer", async () => {
    const updated = storedDocument({ rating: 4, comment: "Updated review comment." });
    const reviews = fakeReviews([updated]);
    reviews.stubs.findOneAndUpdate.mockResolvedValue(updated);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });
    const data: ReviewUpdateRecord = {
      rating: 4,
      comment: "Updated review comment.",
    };

    const result = await repository.updateByBuyerId(reviewId, buyerId, data);
    expect(result).toMatchObject({
      rating: 4,
      comment: "Updated review comment.",
    });

    const [filter, update] = reviews.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toEqual({
      _id: new ObjectId(reviewId),
      buyerId: new ObjectId(buyerId),
      status: "ACTIVE",
    });
    expect((update.$set as Record<string, unknown>).rating).toBe(4);
    expect(result).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
    });
  });

  it("deletes only a review owned by the explicit buyer", async () => {
    const reviews = fakeReviews();
    reviews.stubs.deleteOne.mockResolvedValue({ deletedCount: 1 });
    const repository = createReviewRepository({ reviews: () => reviews.collection });

    await expect(repository.deleteByBuyerId(reviewId, buyerId)).resolves.toBe(true);
    expect(reviews.stubs.deleteOne).toHaveBeenCalledWith({
      _id: new ObjectId(reviewId),
      buyerId: new ObjectId(buyerId),
    });
  });

  it("lists active public reviews for a product with pagination and average rating", async () => {
    const document = storedDocument();
    const reviews = fakeReviews([document]);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    const result = await repository.listActiveByProduct(productId, {
      skip: 12,
      limit: 12,
      rating: 5,
    });

    expect(result.reviews).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.averageRating).toBe(5);
    expect(result.reviews[0]?.buyerName).toBe("Ava Maker");
    expect(result.reviews[0]?.productName).toBe("Pro Creator Bundle");
    expect(reviews.stubs.find).toHaveBeenCalled();
  });

  it("uses honest null fallbacks and exposes no private user fields", async () => {
    const document = storedDocument();
    const reviews = fakeReviews([document]);
    reviews.usersCollection = {
      find: vi.fn(() => ({
        toArray: vi.fn(async () => []),
      })),
    } as unknown as typeof reviews.usersCollection;
    reviews.productsCollection = {
      find: vi.fn(() => ({
        toArray: vi.fn(async () => []),
      })),
    } as unknown as typeof reviews.productsCollection;
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    const result = await repository.listActiveByProduct(productId);

    expect(result.reviews[0]?.buyerName).toBeNull();
    expect(result.reviews[0]?.productName).toBeNull();
    expect(JSON.stringify(result.reviews[0])).not.toContain("private@example.com");
  });

  it("limits seller listings to the explicit seller and supports rating filters", async () => {
    const document = storedDocument();
    const reviews = fakeReviews([document]);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    const result = await repository.listBySeller(sellerId, {
      rating: 5,
      productId,
      skip: 0,
      limit: 20,
    });

    expect(reviews.stubs.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        sellerId: new ObjectId(sellerId),
        productId: new ObjectId(productId),
        rating: 5,
      }),
    );
    expect(result.reviews[0]?.buyerName).toBe("Ava Maker");
    expect(result.reviews[0]?.productName).toBe("Pro Creator Bundle");
  });

  it("supports admin listings and status/rating filters", async () => {
    const document = storedDocument({ status: "REMOVED" });
    const reviews = fakeReviews([document]);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    await repository.listAll({ status: "REMOVED", rating: 1, skip: 0, limit: 10 });

    expect(reviews.stubs.countDocuments).toHaveBeenCalledWith({
      status: "REMOVED",
      rating: 1,
    });
  });

  it("lists only the requested buyer's reviews with pagination", async () => {
    const ownDocument = storedDocument({ buyerId: new ObjectId(buyerId) });
    const reviews = fakeReviews([ownDocument]);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    const result = await repository.listByBuyerId(buyerId, { skip: 12, limit: 12 });

    expect(reviews.stubs.find).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
    });
    expect(reviews.stubs.countDocuments).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
    });
    expect(result.reviews).toHaveLength(1);
    expect(result.reviews[0]?.buyerId).toBe(buyerId);
    expect(result.reviews[0]?.buyerName).toBe("Ava Maker");
    expect(result.reviews[0]?.productName).toBe("Pro Creator Bundle");
  });

  it("counts only the requested buyer's reviews", async () => {
    const reviews = fakeReviews([storedDocument()]);
    reviews.stubs.countDocuments.mockResolvedValue(3);
    const repository = createReviewRepository({ reviews: () => reviews.collection });

    await expect(repository.countByBuyerId(buyerId)).resolves.toBe(3);
    expect(reviews.stubs.countDocuments).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
    });
  });

  it("removes a review softly and records moderation metadata", async () => {
    const moderatedAt = new Date("2026-01-04T01:00:00.000Z");
    const removed = storedDocument({
      status: "REMOVED",
      moderationReason: "Prohibited content.",
      moderatedBy: new ObjectId(moderatorId),
      moderatedAt,
    });
    const reviews = fakeReviews([removed]);
    reviews.stubs.findOneAndUpdate.mockResolvedValue(removed);
    const repository = createReviewRepository({
      reviews: () => reviews.collection,
      users: () => reviews.usersCollection,
      products: () => reviews.productsCollection,
    });

    const result = await repository.removeByAdmin(reviewId, moderatorId, {
      reason: "Prohibited content.",
      moderatedBy: moderatorId,
      moderatedAt,
    });

    expect(result).toMatchObject({
      status: "REMOVED",
      moderationReason: "Prohibited content.",
      moderatedBy: moderatorId,
      moderatedAt,
    });

    const [filter, update] = reviews.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toEqual({
      _id: new ObjectId(reviewId),
      status: "ACTIVE",
    });
    expect((update.$set as Record<string, unknown>).moderatedBy).toEqual(new ObjectId(moderatorId));
    expect(result).toMatchObject({
      buyerName: "Ava Maker",
      productName: "Pro Creator Bundle",
    });
  });

  it("rejects invalid ObjectIds before repository queries", async () => {
    const reviews = fakeReviews();
    const repository = createReviewRepository({ reviews: () => reviews.collection });

    await expect(repository.findById("bad-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
  });
});
