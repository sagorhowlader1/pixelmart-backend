import {
  RECENT_REVIEW_DEFAULT_LIMIT,
  RECENT_REVIEW_MAX_LIMIT,
  REVIEW_RATING_MAX,
  REVIEW_RATING_MIN,
  isReviewStatus,
  type PublicProductSummary,
  type PublicProductThumbnail,
  type ReviewStatus,
} from "@pixelmart/shared";
import {
  MongoServerError,
  ObjectId,
  type Collection,
  type Document,
  type Filter,
  type Sort,
} from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { ProductDocument } from "../types/product-documents.js";
import type { ReviewDocument } from "../types/review-documents.js";

const REVIEW_COLLECTION = "reviews";

export interface ReviewRecord {
  id: string;
  buyerId: string;
  productId: string;
  sellerId: string;
  buyerName: string | null;
  productName: string | null;
  rating: number;
  comment: string;
  status: ReviewStatus;
  /** Seller response for ACTIVE reviews; null otherwise (e.g., REMOVED). */
  sellerReply: { authorId: string; text: string; createdAt: Date; updatedAt: Date } | null;
  createdAt: Date;
  updatedAt: Date;
  moderationReason: string | null;
  moderatedBy: string | null;
  moderatedAt: Date | null;
}

/** Review paired with the safe public product summary needed by homepage review cards. */
export interface RecentReviewRecord extends ReviewRecord {
  product: PublicProductSummary;
}

/** Product fields projected from the products collection for a recent review card. */
type RecentProductProjection = Pick<
  ProductDocument,
  | "_id"
  | "categoryId"
  | "name"
  | "slug"
  | "shortDescription"
  | "regularPrice"
  | "discountPrice"
  | "tags"
  | "fileType"
  | "createdAt"
> & { thumbnail: PublicProductThumbnail };

interface AggregatedRecentReview extends ReviewDocument {
  product: RecentProductProjection;
}

export interface ReviewCreateRecord {
  buyerId: string;
  productId: string;
  sellerId: string;
  rating: number;
  comment: string;
}

export interface ReviewUpdateRecord {
  rating: number;
  comment: string;
}

export interface ReviewModerationRecord {
  reason: string;
  moderatedBy: string;
  moderatedAt?: Date;
}

export interface ReviewListOptions {
  skip?: number;
  limit?: number;
  rating?: number;
  status?: ReviewStatus;
  productId?: string;
}

export interface ReviewListResult {
  reviews: ReviewRecord[];
  total: number;
  averageRating: number | null;
}

export interface ReviewRepositoryDependencies {
  reviews?: () => Collection<ReviewDocument>;
  users?: () => Collection<{ _id: ObjectId; name?: unknown }>;
  products?: () => Collection<ProductDocument>;
}

export interface ReviewRepository {
  ensureIndexes(): Promise<void>;
  create(data: ReviewCreateRecord): Promise<ReviewRecord>;
  findById(id: string): Promise<ReviewRecord | null>;
  findByBuyerAndProduct(buyerId: string, productId: string): Promise<ReviewRecord | null>;
  updateByBuyerId(
    id: string,
    buyerId: string,
    data: ReviewUpdateRecord,
  ): Promise<ReviewRecord | null>;
  deleteByBuyerId(id: string, buyerId: string): Promise<boolean>;
  listByBuyerId(buyerId: string, options?: ReviewListOptions): Promise<ReviewListResult>;
  countByBuyerId(buyerId: string): Promise<number>;
  listActiveByProduct(productId: string, options?: ReviewListOptions): Promise<ReviewListResult>;
  /** Newest ACTIVE reviews on PUBLISHED products, across all products. */
  listRecentActive(limit: number): Promise<RecentReviewRecord[]>;
  listBySeller(sellerId: string, options?: ReviewListOptions): Promise<ReviewListResult>;
  listAll(options?: ReviewListOptions): Promise<ReviewListResult>;
  removeByAdmin(
    id: string,
    moderatedBy: string,
    data: ReviewModerationRecord,
  ): Promise<ReviewRecord | null>;
  upsertReply(reviewId: string, sellerId: string, text: string): Promise<ReviewRecord | null>;
}

function toObjectId(id: string, label: string): ObjectId {
  if (!ObjectId.isValid(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }
  return new ObjectId(id);
}

function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

function invalidStoredDocument(): never {
  throw new ApiError(500, "INVALID_REVIEW", "Stored review data is invalid.");
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function toReviewRecord(document: ReviewDocument | null): ReviewRecord | null {
  if (!document) {
    return null;
  }

  if (
    !(document._id instanceof ObjectId) ||
    !(document.buyerId instanceof ObjectId) ||
    !(document.productId instanceof ObjectId) ||
    !(document.sellerId instanceof ObjectId) ||
    !Number.isInteger(document.rating) ||
    document.rating < REVIEW_RATING_MIN ||
    document.rating > REVIEW_RATING_MAX ||
    !isNonEmptyString(document.comment) ||
    !isReviewStatus(document.status) ||
    !(document.createdAt instanceof Date) ||
    !(document.updatedAt instanceof Date) ||
    !(
      document.moderationReason === null ||
      document.moderationReason === undefined ||
      isNonEmptyString(document.moderationReason)
    ) ||
    !(
      document.moderatedBy === null ||
      document.moderatedBy === undefined ||
      document.moderatedBy instanceof ObjectId
    ) ||
    !(
      document.moderatedAt === null ||
      document.moderatedAt === undefined ||
      document.moderatedAt instanceof Date
    ) ||
    !(
      document.sellerReply === null ||
      document.sellerReply === undefined ||
      (document.sellerReply.authorId instanceof ObjectId &&
        typeof document.sellerReply.text === "string" &&
        document.sellerReply.text.trim() !== "" &&
        document.sellerReply.createdAt instanceof Date &&
        document.sellerReply.updatedAt instanceof Date)
    )
  ) {
    invalidStoredDocument();
  }

  const sellerReply =
    document.status === "ACTIVE" && document.sellerReply
      ? {
          authorId: document.sellerReply.authorId.toHexString(),
          text: document.sellerReply.text,
          createdAt: document.sellerReply.createdAt,
          updatedAt: document.sellerReply.updatedAt,
        }
      : null;

  return {
    id: document._id.toHexString(),
    buyerId: document.buyerId.toHexString(),
    productId: document.productId.toHexString(),
    sellerId: document.sellerId.toHexString(),
    buyerName: null,
    productName: null,
    rating: document.rating,
    comment: document.comment,
    status: document.status,
    sellerReply,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    moderationReason: document.moderationReason ?? null,
    moderatedBy: document.moderatedBy?.toHexString() ?? null,
    moderatedAt: document.moderatedAt ?? null,
  };
}

/** Maps a stored product to the safe public fields attached to a recent review card. */
function toRecentProductSummary(document: RecentProductProjection): PublicProductSummary {
  if (
    !(document._id instanceof ObjectId) ||
    !(document.categoryId instanceof ObjectId) ||
    !isNonEmptyString(document.name) ||
    !isNonEmptyString(document.slug) ||
    !isNonEmptyString(document.thumbnail?.url)
  ) {
    invalidStoredDocument();
  }

  const source = document.thumbnail;
  const thumbnail: PublicProductThumbnail = { url: source.url };
  const alt = source.alt?.trim();
  if (alt) {
    thumbnail.alt = alt;
  }
  if (source.width !== undefined) {
    thumbnail.width = source.width;
  }
  if (source.height !== undefined) {
    thumbnail.height = source.height;
  }

  return {
    id: document._id.toHexString(),
    categoryId: document.categoryId.toHexString(),
    name: document.name,
    slug: document.slug,
    shortDescription: document.shortDescription,
    thumbnail,
    regularPrice: document.regularPrice,
    discountPrice: document.discountPrice ?? null,
    tags: document.tags ?? [],
    fileType: document.fileType,
    createdAt: document.createdAt.toISOString(),
  };
}

function normalizeListOptions(options: ReviewListOptions = {}): {
  skip: number;
  limit: number;
  rating?: number;
  status?: ReviewStatus;
  productId?: string;
} {
  const skip = Math.max(0, Math.trunc(options.skip ?? 0));
  const limit = Math.max(1, Math.trunc(options.limit ?? 12));

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ApiError(400, "VALIDATION_ERROR", "Limit must be an integer between 1 and 100.");
  }

  if (
    options.rating !== undefined &&
    (!Number.isInteger(options.rating) ||
      options.rating < REVIEW_RATING_MIN ||
      options.rating > REVIEW_RATING_MAX)
  ) {
    throw new ApiError(400, "VALIDATION_ERROR", "Rating filter is invalid.");
  }

  if (options.status !== undefined && !isReviewStatus(options.status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Review status is invalid.");
  }

  return {
    skip,
    limit,
    ...(options.rating !== undefined ? { rating: options.rating } : {}),
    ...(options.status !== undefined ? { status: options.status } : {}),
    ...(options.productId ? { productId: options.productId } : {}),
  };
}

export function createReviewRepository(
  dependencies: ReviewRepositoryDependencies = {},
): ReviewRepository {
  const reviews = dependencies.reviews ?? (() => getCollection<ReviewDocument>(REVIEW_COLLECTION));
  const users =
    dependencies.users ?? (() => getCollection<{ _id: ObjectId; name?: unknown }>("user"));
  const products = dependencies.products ?? (() => getCollection<ProductDocument>("products"));

  async function hydrateDisplayNames(records: ReviewRecord[]): Promise<ReviewRecord[]> {
    if (records.length === 0) {
      return records;
    }

    const buyerIds = [...new Set(records.map((record) => record.buyerId))].map(
      (id) => new ObjectId(id),
    );
    const productIds = [...new Set(records.map((record) => record.productId))].map(
      (id) => new ObjectId(id),
    );

    let userDocuments: Array<{ _id: ObjectId; name?: unknown }> = [];
    let productDocuments: ProductDocument[] = [];
    try {
      [userDocuments, productDocuments] = await Promise.all([
        users()
          .find({ _id: { $in: buyerIds } }, { projection: { name: 1 } })
          .toArray(),
        products()
          .find({ _id: { $in: productIds } }, { projection: { name: 1 } })
          .toArray(),
      ]);
    } catch {
      return records.map((record) => ({
        ...record,
        buyerName: null,
        productName: null,
      }));
    }

    const buyerNames = new Map(
      userDocuments.map((document) => [
        document._id.toHexString(),
        typeof document.name === "string" && document.name.trim() !== ""
          ? document.name.trim()
          : null,
      ]),
    );
    const productNames = new Map(
      productDocuments.map((document) => [
        document._id.toHexString(),
        typeof document.name === "string" && document.name.trim() !== ""
          ? document.name.trim()
          : null,
      ]),
    );

    return records.map((record) => ({
      ...record,
      buyerName: buyerNames.get(record.buyerId) ?? null,
      productName: productNames.get(record.productId) ?? null,
    }));
  }

  async function list(
    filter: Filter<ReviewDocument>,
    options: ReviewListOptions = {},
  ): Promise<ReviewListResult> {
    const normalized = normalizeListOptions(options);
    const finalFilter: Filter<ReviewDocument> = { ...filter };

    if (normalized.rating !== undefined) {
      finalFilter.rating = normalized.rating;
    }
    if (normalized.status !== undefined) {
      finalFilter.status = normalized.status;
    }
    if (normalized.productId !== undefined) {
      finalFilter.productId = toObjectId(normalized.productId, "Product ID");
    }

    const sort: Sort = { createdAt: -1, _id: -1 };
    const [documents, total, average] = await Promise.all([
      reviews()
        .find(finalFilter)
        .sort(sort)
        .skip(normalized.skip)
        .limit(normalized.limit)
        .toArray(),
      reviews().countDocuments(finalFilter),
      reviews()
        .aggregate<{ _id: null; averageRating: number }>([
          { $match: finalFilter },
          { $group: { _id: null, averageRating: { $avg: "$rating" } } },
        ])
        .limit(1)
        .next(),
    ]);

    return {
      reviews: await hydrateDisplayNames(
        documents.map((document) => toReviewRecord(document) as ReviewRecord),
      ),
      total,
      averageRating:
        average && Number.isFinite(average.averageRating)
          ? Math.round(average.averageRating * 100) / 100
          : null,
    };
  }

  return {
    async ensureIndexes(): Promise<void> {
      await reviews().createIndexes([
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
    },

    async create(data: ReviewCreateRecord): Promise<ReviewRecord> {
      const now = new Date();
      const document: ReviewDocument = {
        _id: new ObjectId(),
        buyerId: toObjectId(data.buyerId, "Buyer ID"),
        productId: toObjectId(data.productId, "Product ID"),
        sellerId: toObjectId(data.sellerId, "Seller ID"),
        rating: data.rating,
        comment: data.comment,
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
        moderationReason: null,
        moderatedBy: null,
        moderatedAt: null,
      };

      try {
        await reviews().insertOne(document);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new ApiError(
            409,
            "REVIEW_ALREADY_EXISTS",
            "You have already reviewed this product.",
          );
        }
        throw error;
      }

      const record = toReviewRecord(document);
      if (!record) {
        invalidStoredDocument();
      }
      return (await hydrateDisplayNames([record]))[0] as ReviewRecord;
    },

    async findById(id: string): Promise<ReviewRecord | null> {
      const document = await reviews().findOne({ _id: toObjectId(id, "Review ID") });
      const record = toReviewRecord(document);
      return record ? ((await hydrateDisplayNames([record]))[0] ?? null) : null;
    },

    async findByBuyerAndProduct(buyerId: string, productId: string): Promise<ReviewRecord | null> {
      const document = await reviews().findOne({
        buyerId: toObjectId(buyerId, "Buyer ID"),
        productId: toObjectId(productId, "Product ID"),
      });
      const record = toReviewRecord(document);
      return record ? ((await hydrateDisplayNames([record]))[0] ?? null) : null;
    },

    async updateByBuyerId(
      id: string,
      buyerId: string,
      data: ReviewUpdateRecord,
    ): Promise<ReviewRecord | null> {
      const now = new Date();
      const document = await reviews().findOneAndUpdate(
        {
          _id: toObjectId(id, "Review ID"),
          buyerId: toObjectId(buyerId, "Buyer ID"),
          status: "ACTIVE",
        },
        {
          $set: {
            rating: data.rating,
            comment: data.comment,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      const record = toReviewRecord(document);
      return record ? ((await hydrateDisplayNames([record]))[0] ?? null) : null;
    },

    async deleteByBuyerId(id: string, buyerId: string): Promise<boolean> {
      const result = await reviews().deleteOne({
        _id: toObjectId(id, "Review ID"),
        buyerId: toObjectId(buyerId, "Buyer ID"),
      });
      return result.deletedCount === 1;
    },

    async listByBuyerId(
      buyerId: string,
      options: ReviewListOptions = {},
    ): Promise<ReviewListResult> {
      return list(
        {
          buyerId: toObjectId(buyerId, "Buyer ID"),
        },
        options,
      );
    },

    async countByBuyerId(buyerId: string): Promise<number> {
      return reviews().countDocuments({
        buyerId: toObjectId(buyerId, "Buyer ID"),
      });
    },

    async listActiveByProduct(
      productId: string,
      options: ReviewListOptions = {},
    ): Promise<ReviewListResult> {
      return list(
        {
          productId: toObjectId(productId, "Product ID"),
          status: "ACTIVE",
        },
        options,
      );
    },

    async listRecentActive(limit) {
      const safeLimit = Number.isFinite(limit)
        ? Math.max(1, Math.min(RECENT_REVIEW_MAX_LIMIT, Math.trunc(limit)))
        : RECENT_REVIEW_DEFAULT_LIMIT;

      // $match + $sort are served by the existing review_status_created_at index.
      // The lookup filters products inside MongoDB, so no unbounded product-ID list
      // is materialized in Node.js and non-published reviews never consume a card slot.
      const pipeline: Document[] = [
        { $match: { status: "ACTIVE" } },
        { $sort: { createdAt: -1, _id: -1 } },
        {
          $lookup: {
            from: products().collectionName,
            localField: "productId",
            foreignField: "_id",
            as: "product",
            pipeline: [
              { $match: { status: "PUBLISHED" } },
              {
                $project: {
                  _id: 1,
                  categoryId: 1,
                  name: 1,
                  slug: 1,
                  shortDescription: 1,
                  "thumbnail.url": 1,
                  "thumbnail.alt": 1,
                  "thumbnail.width": 1,
                  "thumbnail.height": 1,
                  regularPrice: 1,
                  discountPrice: 1,
                  tags: 1,
                  fileType: 1,
                  createdAt: 1,
                },
              },
            ],
          },
        },
        { $unwind: "$product" },
        { $limit: safeLimit },
      ];

      const documents = await reviews().aggregate<AggregatedRecentReview>(pipeline).toArray();
      if (documents.length === 0) {
        return [];
      }

      const hydrated = await hydrateDisplayNames(
        documents.map((document) => toReviewRecord(document) as ReviewRecord),
      );
      const productsById = new Map(
        documents.map((document) => [document._id.toHexString(), document.product] as const),
      );

      return hydrated.flatMap((record) => {
        const product = productsById.get(record.id);
        return product ? [{ ...record, product: toRecentProductSummary(product) }] : [];
      });
    },

    async listBySeller(
      sellerId: string,
      options: ReviewListOptions = {},
    ): Promise<ReviewListResult> {
      return list(
        {
          sellerId: toObjectId(sellerId, "Seller ID"),
        },
        options,
      );
    },

    async listAll(options: ReviewListOptions = {}): Promise<ReviewListResult> {
      return list({}, options);
    },

    async removeByAdmin(
      id: string,
      moderatedBy: string,
      data: ReviewModerationRecord,
    ): Promise<ReviewRecord | null> {
      const now = data.moderatedAt ?? new Date();
      const document = await reviews().findOneAndUpdate(
        {
          _id: toObjectId(id, "Review ID"),
          status: "ACTIVE",
        },
        {
          $set: {
            status: "REMOVED",
            moderationReason: data.reason,
            moderatedBy: toObjectId(moderatedBy, "Moderator ID"),
            moderatedAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      const record = toReviewRecord(document);
      return record ? ((await hydrateDisplayNames([record]))[0] ?? null) : null;
    },

    async upsertReply(
      reviewId: string,
      sellerId: string,
      text: string,
    ): Promise<ReviewRecord | null> {
      const now = new Date();
      const reviewObjectId = toObjectId(reviewId, "Review ID");
      const sellerObjectId = toObjectId(sellerId, "Seller ID");

      // 1) Update the seller's own reply if it already exists.
      const updated = await reviews().findOneAndUpdate(
        {
          _id: reviewObjectId,
          status: "ACTIVE",
          sellerReply: { $exists: true, authorId: sellerObjectId },
        },
        {
          $set: {
            "sellerReply.text": text,
            "sellerReply.updatedAt": now,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );
      if (updated) {
        const record = toReviewRecord(updated);
        return record ? ((await hydrateDisplayNames([record]))[0] ?? null) : null;
      }

      // 2) Insert a reply only when the review is ACTIVE and has no reply yet.
      //    The `sellerReply: {$exists:false}` guard prevents overwriting a reply
      //    that belongs to another author (or a concurrent writer).
      const inserted = await reviews().findOneAndUpdate(
        {
          _id: reviewObjectId,
          status: "ACTIVE",
          sellerReply: { $exists: false },
        },
        {
          $set: {
            sellerReply: {
              authorId: sellerObjectId,
              text,
              createdAt: now,
              updatedAt: now,
            },
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );
      if (inserted) {
        const record = toReviewRecord(inserted);
        return record ? ((await hydrateDisplayNames([record]))[0] ?? null) : null;
      }

      // 3) No update and no insert: review is missing/REMOVED, or a reply owned by
      //    another author already exists. The service maps these to 404/409/403.
      return null;
    },
  };
}

export const reviewRepository = createReviewRepository();
