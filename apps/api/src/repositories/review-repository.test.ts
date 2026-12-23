import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { ProductDocument } from "../types/product-documents.js";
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
    productsCollection: products as unknown as Collection<ProductDocument>,
    stubs,
  };
}

function productStub(overrides: Partial<ProductDocument> = {}): ProductDocument {
  return {
    _id: new ObjectId(productId),
    sellerId: new ObjectId(sellerId),
    categoryId: new ObjectId("507f1f77bcf86cd799439030"),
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
    digitalFile: { storageKey: "private/products/bundle.zip" },
    regularPrice: 49,
    discountPrice: 39,
    tags: ["bundle"],
    fileType: "ZIP",
    fileSize: 1024,
    status: "PUBLISHED",
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  } as ProductDocument;
}

function datedReview(
  id: string,
  isoDate: string,
  status: ReviewDocument["status"] = "ACTIVE",
): ReviewDocument {
  const date = new Date(isoDate);
  return storedDocument({ _id: new ObjectId(id), createdAt: date, updatedAt: date, status });
}

/** Applies an aggregation $project, including dotted paths, to an in-memory document. */
function projectDocument(source: Record<string, unknown>, projection: Record<string, number>) {
  const result: Record<string, unknown> = {};
  for (const [key, include] of Object.entries(projection)) {
    if (!include) {
      continue;
    }
    const parts = key.split(".");
    let value: unknown = source;
    for (const part of parts) {
      if (value && typeof value === "object") {
        value = (value as Record<string, unknown>)[part];
      } else {
        value = undefined;
        break;
      }
    }
    if (value === undefined) {
      continue;
    }

    let target = result;
    for (const part of parts.slice(0, -1)) {
      if (typeof target[part] !== "object" || target[part] === null) {
        target[part] = {};
      }
      target = target[part] as Record<string, unknown>;
    }
    target[parts.at(-1)!] = value;
  }
  return result;
}

/** In-memory stand-in that honors the exact stages the recent aggregation relies on. */
function recentReviewsHarness(products: ProductDocument[], documents: ReviewDocument[]) {
  function productResult(filter?: { status?: string; _id?: { $in: ObjectId[] } }) {
    let matches = products;
    if (filter?.status) {
      matches = matches.filter((product) => product.status === filter.status);
    }
    if (filter?._id?.$in) {
      const ids = new Set(filter._id.$in.map((id) => id.toHexString()));
      matches = matches.filter((product) => ids.has(product._id.toHexString()));
    }
    return { toArray: vi.fn(async () => matches) };
  }

  function reviewResult(items: ReviewDocument[]) {
    let current = items;
    const cursor = {
      sort: vi.fn((spec: Record<string, 1 | -1>) => {
        if (spec.createdAt === -1) {
          current = [...current].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        return cursor;
      }),
      skip: vi.fn(() => cursor),
      limit: vi.fn((count: number) => {
        current = current.slice(0, count);
        return cursor;
      }),
      toArray: vi.fn(async () => current),
    };
    return cursor;
  }

  function aggregateResult(pipeline: Array<Record<string, unknown>>) {
    let matches: Array<Record<string, unknown>> = documents.map((document) => ({ ...document }));

    for (const stage of pipeline) {
      if ("$match" in stage) {
        const filter = stage.$match as { status?: string };
        matches = matches.filter((document) => !filter.status || document.status === filter.status);
      } else if ("$sort" in stage) {
        const spec = stage.$sort as { createdAt?: number; _id?: number };
        matches = [...matches].sort((left, right) => {
          const byDate = (right.createdAt as Date).getTime() - (left.createdAt as Date).getTime();
          if (byDate !== 0) {
            return byDate;
          }
          const comparison = (left._id as ObjectId)
            .toHexString()
            .localeCompare((right._id as ObjectId).toHexString());
          return spec._id === -1 ? -comparison : comparison;
        });
      } else if ("$lookup" in stage) {
        const lookup = stage.$lookup as {
          localField: string;
          foreignField: string;
          as: string;
          pipeline?: Array<Record<string, unknown>>;
        };
        matches = matches.map((document) => {
          const local = document[lookup.localField] as ObjectId;
          let joined = products.filter(
            (product) =>
              (
                product[lookup.foreignField as keyof ProductDocument] as unknown as ObjectId
              ).toHexString() === local.toHexString(),
          );
          for (const subStage of lookup.pipeline ?? []) {
            if ("$match" in subStage) {
              const filter = subStage.$match as { status?: string };
              joined = joined.filter(
                (product) => !filter.status || product.status === filter.status,
              );
            }
            if ("$project" in subStage) {
              joined = joined.map(
                (product) =>
                  projectDocument(
                    product as unknown as Record<string, unknown>,
                    subStage.$project as Record<string, number>,
                  ) as unknown as ProductDocument,
              );
            }
          }
          return { ...document, [lookup.as]: joined };
        });
      } else if ("$unwind" in stage) {
        const path = String(stage.$unwind).replace(/^\$/, "");
        matches = matches.flatMap((document) => {
          const values = document[path];
          return Array.isArray(values)
            ? values.map((value) => ({ ...document, [path]: value }))
            : [];
        });
      } else if ("$limit" in stage) {
        matches = matches.slice(0, Number(stage.$limit));
      }
    }

    return { toArray: vi.fn(async () => matches) };
  }

  const reviewsStub = {
    find: vi.fn((filter?: { status?: string; productId?: { $in: ObjectId[] } }) => {
      let matches = documents;
      if (filter?.status) {
        matches = matches.filter((document) => document.status === filter.status);
      }
      if (filter?.productId?.$in) {
        const ids = new Set(filter.productId.$in.map((id) => id.toHexString()));
        matches = matches.filter((document) => ids.has(document.productId.toHexString()));
      }
      return reviewResult(matches);
    }),
    aggregate: vi.fn((pipeline: Array<Record<string, unknown>>) => aggregateResult(pipeline)),
  };
  const productsStub = {
    collectionName: "products",
    find: vi.fn((filter?: { status?: string; _id?: { $in: ObjectId[] } }) => productResult(filter)),
  };
  const usersStub = {
    find: vi.fn(() => ({
      toArray: vi.fn(async () => [{ _id: new ObjectId(buyerId), name: "Ava Maker" }]),
    })),
  };

  return {
    repository: createReviewRepository({
      reviews: () => reviewsStub as unknown as Collection<ReviewDocument>,
      users: () => usersStub as unknown as Collection<{ _id: ObjectId; name?: unknown }>,
      products: () => productsStub as unknown as Collection<ProductDocument>,
    }),
    reviewsStub,
    productsStub,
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

  describe("recent public reviews", () => {
    it("returns newest ACTIVE reviews with safe product details", async () => {
      const olderId = "507f1f77bcf86cd799439098";
      const newerId = "507f1f77bcf86cd799439097";
      const { repository, reviewsStub, productsStub } = recentReviewsHarness(
        [productStub()],
        [
          datedReview(olderId, "2026-01-01T00:00:00.000Z"),
          datedReview(newerId, "2026-01-05T00:00:00.000Z"),
        ],
      );

      const result = await repository.listRecentActive(4);

      expect(result.map((item) => item.id)).toEqual([newerId, olderId]);
      const pipeline = reviewsStub.aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
      expect(pipeline[0]).toEqual({ $match: { status: "ACTIVE" } });
      expect(pipeline[1]).toEqual({ $sort: { createdAt: -1, _id: -1 } });
      expect(pipeline.at(-1)).toEqual({ $limit: 4 });
      const lookupStage = pipeline.find((stage) => "$lookup" in stage)?.$lookup as {
        from: string;
        pipeline: Array<Record<string, unknown>>;
      };
      expect(lookupStage.from).toBe("products");
      expect(lookupStage.pipeline[0]).toEqual({ $match: { status: "PUBLISHED" } });
      const projection = lookupStage.pipeline[1]?.$project as Record<string, number>;
      expect(projection).not.toHaveProperty("digitalFile");
      expect(projection).not.toHaveProperty("thumbnail.storageKey");
      expect(productsStub.find).not.toHaveBeenCalledWith(
        { status: "PUBLISHED" },
        expect.anything(),
      );
      expect(result[0]).toMatchObject({
        buyerName: "Ava Maker",
        productName: "Pro Creator Bundle",
        status: "ACTIVE",
      });
      expect(result[0]?.product).toEqual({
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
      });
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain("imgbb/thumb");
      expect(serialized).not.toContain("private/products");
      expect(serialized).not.toContain("digitalFile");
    });

    it("excludes REMOVED reviews", async () => {
      const activeId = "507f1f77bcf86cd799439098";
      const removedId = "507f1f77bcf86cd799439097";
      const { repository } = recentReviewsHarness(
        [productStub()],
        [
          datedReview(removedId, "2026-01-06T00:00:00.000Z", "REMOVED"),
          datedReview(activeId, "2026-01-01T00:00:00.000Z"),
        ],
      );

      const result = await repository.listRecentActive(4);
      expect(result.map((item) => item.id)).toEqual([activeId]);
    });

    it("excludes reviews for non-PUBLISHED products", async () => {
      const archivedProductId = "507f1f77bcf86cd799439025";
      const publishedReviewId = "507f1f77bcf86cd799439098";
      const archivedReviewId = "507f1f77bcf86cd799439097";
      const { repository } = recentReviewsHarness(
        [
          productStub(),
          productStub({
            _id: new ObjectId(archivedProductId),
            status: "ARCHIVED",
            name: "Archived Bundle",
          }),
        ],
        [
          storedDocument({
            _id: new ObjectId(archivedReviewId),
            productId: new ObjectId(archivedProductId),
            createdAt: new Date("2026-01-06T00:00:00.000Z"),
          }),
          datedReview(publishedReviewId, "2026-01-01T00:00:00.000Z"),
        ],
      );

      const result = await repository.listRecentActive(4);
      expect(result.map((item) => item.id)).toEqual([publishedReviewId]);
    });

    it("returns an empty list when there are no published products or no reviews", async () => {
      const withArchivedProduct = recentReviewsHarness(
        [productStub({ status: "ARCHIVED" })],
        [datedReview("507f1f77bcf86cd799439098", "2026-01-01T00:00:00.000Z")],
      );
      await expect(withArchivedProduct.repository.listRecentActive(4)).resolves.toEqual([]);

      const withNoReviews = recentReviewsHarness([productStub()], []);
      await expect(withNoReviews.repository.listRecentActive(4)).resolves.toEqual([]);
    });

    it("caps the aggregation limit at 20", async () => {
      const { repository, reviewsStub } = recentReviewsHarness([productStub()], []);

      await repository.listRecentActive(100);

      const pipeline = reviewsStub.aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
      expect(pipeline.at(-1)).toEqual({ $limit: 20 });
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

  describe("seller reply upsert", () => {
    function replyDocument(overrides: Partial<ReviewDocument> = {}): ReviewDocument {
      return storedDocument({
        sellerReply: {
          authorId: new ObjectId(sellerId),
          text: "Thanks for your purchase!",
          createdAt: new Date("2026-01-05T00:00:00.000Z"),
          updatedAt: new Date("2026-01-05T00:00:00.000Z"),
        },
        ...overrides,
      });
    }

    it("updates the seller's own reply without touching createdAt and sets updatedAt", async () => {
      const reviews = fakeReviews([replyDocument()]);
      reviews.stubs.findOneAndUpdate.mockResolvedValue(null);
      const repository = createReviewRepository({
        reviews: () => reviews.collection,
        users: () => reviews.usersCollection,
        products: () => reviews.productsCollection,
      });

      // The update path targets the seller's existing reply; the $set must not
      // include createdAt (so the original creation time is preserved) and must
      // set updatedAt. Returning null exercises the insert fallback.
      await repository.upsertReply(reviewId, sellerId, "Edited reply");

      const [filter, update] = reviews.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
        Record<string, unknown>,
        { $set: Record<string, unknown> },
      ];
      expect(filter).toEqual({
        _id: new ObjectId(reviewId),
        status: "ACTIVE",
        sellerReply: { $exists: true, authorId: new ObjectId(sellerId) },
      });
      expect((update.$set as Record<string, unknown>)["sellerReply.text"]).toBe("Edited reply");
      expect((update.$set as Record<string, unknown>)["sellerReply.createdAt"]).toBeUndefined();
      expect((update.$set as Record<string, unknown>)["sellerReply.updatedAt"]).toEqual(
        expect.any(Date),
      );
      expect((update.$set as Record<string, unknown>).updatedAt).toEqual(expect.any(Date));
    });

    it("inserts a reply only when none exists, guarded by sellerReply $exists:false", async () => {
      const reviews = fakeReviews([replyDocument()]);
      reviews.stubs.findOneAndUpdate
        .mockResolvedValueOnce(null) // no existing reply to update
        .mockResolvedValueOnce(null); // insert also matches nothing (no overwrite)
      const repository = createReviewRepository({
        reviews: () => reviews.collection,
        users: () => reviews.usersCollection,
        products: () => reviews.productsCollection,
      });

      const result = await repository.upsertReply(reviewId, sellerId, "New reply");

      expect(result).toBeNull();
      expect(reviews.stubs.findOneAndUpdate).toHaveBeenCalledTimes(2);

      const [, insertUpdate] = reviews.stubs.findOneAndUpdate.mock.calls[1] as unknown as [
        Record<string, unknown>,
        { $set: Record<string, unknown> },
      ];
      expect(insertUpdate.$set.sellerReply).toMatchObject({
        authorId: new ObjectId(sellerId),
        text: "New reply",
      });
      expect((insertUpdate.$set.sellerReply as Record<string, unknown>).createdAt).toEqual(
        expect.any(Date),
      );
      expect((insertUpdate.$set.sellerReply as Record<string, unknown>).updatedAt).toEqual(
        expect.any(Date),
      );
      // The insert filter guards against overwriting an existing reply.
      expect(reviews.stubs.findOneAndUpdate.mock.calls[1][0]).toEqual({
        _id: new ObjectId(reviewId),
        status: "ACTIVE",
        sellerReply: { $exists: false },
      });
    });

    it("does not overwrite a reply belonging to another author and returns null", async () => {
      const reviews = fakeReviews([replyDocument()]);
      // First call (update own reply) and second (insert when none) both match nothing.
      reviews.stubs.findOneAndUpdate.mockResolvedValue(null);
      const repository = createReviewRepository({
        reviews: () => reviews.collection,
        users: () => reviews.usersCollection,
        products: () => reviews.productsCollection,
      });

      const result = await repository.upsertReply(reviewId, sellerId, "Sneaky reply");

      expect(result).toBeNull();
      expect(reviews.stubs.findOneAndUpdate).toHaveBeenCalledTimes(2);
      // The insert attempt must still carry the $exists:false guard (no overwrite).
      expect(reviews.stubs.findOneAndUpdate.mock.calls[1][0]).toEqual({
        _id: new ObjectId(reviewId),
        status: "ACTIVE",
        sellerReply: { $exists: false },
      });
    });

    it("does not expose the reply on REMOVED reviews", async () => {
      const removed = replyDocument({ status: "REMOVED" });
      const reviews = fakeReviews([removed]);
      reviews.stubs.findOneAndUpdate.mockResolvedValue(null);
      const repository = createReviewRepository({
        reviews: () => reviews.collection,
        users: () => reviews.usersCollection,
        products: () => reviews.productsCollection,
      });

      const result = await repository.upsertReply(reviewId, sellerId, "Hi");

      // upsertReply only matches ACTIVE reviews, so it returns null for a REMOVED review.
      expect(result).toBeNull();
      expect(reviews.stubs.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });
  });
});
