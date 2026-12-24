import {
  isProductStatus,
  type ProductDigitalFileMetadata,
  type ProductImageMetadata,
  type ProductStatus,
  type PublicProductSort,
} from "@pixelmart/shared";
import { MongoServerError, ObjectId, type Collection, type Document, type Filter } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { ProductDocument } from "../types/product-documents.js";

const PRODUCT_COLLECTION = "products";

export type ProductSortOrder = "newest" | "oldest";

/** Internal repository record. Includes private file metadata; map before returning to clients. */
export interface ProductRecord {
  id: string;
  sellerId: string;
  categoryId: string;
  name: string;
  slug: string;
  shortDescription: string;
  fullDescription: string;
  thumbnail: ProductImageMetadata;
  previewImages: ProductImageMetadata[];
  digitalFile: ProductDigitalFileMetadata;
  regularPrice: number;
  discountPrice: number | null;
  tags: string[];
  fileType: string;
  fileSize: number;
  status: ProductStatus;
  rejectionReason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  /** Seller display name, when the public query enriched it. */
  sellerName?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductCreateRecord {
  sellerId: string;
  categoryId: string;
  name: string;
  slug: string;
  shortDescription: string;
  fullDescription: string;
  thumbnail: ProductImageMetadata;
  previewImages: ProductImageMetadata[];
  digitalFile: ProductDigitalFileMetadata;
  regularPrice: number;
  discountPrice?: number | null;
  tags: string[];
  fileType: string;
  fileSize: number;
  status: ProductStatus;
  rejectionReason?: string | null;
}

export interface ProductUpdateRecord {
  name?: string;
  slug?: string;
  categoryId?: string;
  shortDescription?: string;
  fullDescription?: string;
  thumbnail?: ProductImageMetadata;
  previewImages?: ProductImageMetadata[];
  digitalFile?: ProductDigitalFileMetadata;
  regularPrice?: number;
  discountPrice?: number | null;
  tags?: string[];
  fileType?: string;
  fileSize?: number;
  status?: ProductStatus;
  rejectionReason?: string | null;
}

export interface ProductListOptions {
  status?: ProductStatus;
  skip?: number;
  limit?: number;
  sort?: ProductSortOrder;
}

export interface ProductReviewUpdateRecord {
  status: ProductStatus;
  rejectionReason: string | null;
  reviewedBy: string;
  reviewedAt: Date;
}

export interface PublicProductFilter {
  search?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
}

export interface PublicProductListOptions extends PublicProductFilter {
  skip?: number;
  limit?: number;
  sort?: PublicProductSort;
}

export interface ProductRepositoryDependencies {
  /** Lazy accessor keeps collection lookup out of module import time. */
  products?: () => Collection<ProductDocument>;
}

export interface ProductRepository {
  ensureIndexes(): Promise<void>;
  create(data: ProductCreateRecord): Promise<ProductRecord>;
  findById(id: string): Promise<ProductRecord | null>;
  findByIdAndSellerId(id: string, sellerId: string): Promise<ProductRecord | null>;
  findBySellerId(sellerId: string, options?: ProductListOptions): Promise<ProductRecord[]>;
  findByStatus(status: ProductStatus, options?: ProductListOptions): Promise<ProductRecord[]>;
  findPublic(options?: PublicProductListOptions): Promise<ProductRecord[]>;
  findPublicPage(options?: PublicProductListOptions): Promise<PublicProductPage>;
  countPublic(filter?: PublicProductFilter): Promise<number>;
  updateBySellerId(
    id: string,
    sellerId: string,
    data: ProductUpdateRecord,
  ): Promise<ProductRecord | null>;
  reviewById(
    id: string,
    expectedStatus: ProductStatus,
    data: ProductReviewUpdateRecord,
  ): Promise<ProductRecord | null>;
  archiveBySellerId(id: string, sellerId: string): Promise<ProductRecord | null>;
  countBySellerId(sellerId: string, status?: ProductStatus): Promise<number>;
  countByStatus(status: ProductStatus): Promise<number>;
  slugExists(slug: string, excludeId?: string): Promise<boolean>;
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

function duplicateSlugError(): ApiError {
  return new ApiError(
    409,
    "PRODUCT_SLUG_ALREADY_EXISTS",
    "A product with this slug already exists.",
  );
}

function invalidStoredDocument(): never {
  throw new ApiError(500, "INVALID_PRODUCT", "Stored product data is invalid.");
}

function toProductRecord(document: ProductDocument | null): ProductRecord | null {
  if (
    !document ||
    !isProductStatus(document.status) ||
    !(document.createdAt instanceof Date) ||
    !(document.updatedAt instanceof Date)
  ) {
    if (!document) {
      return null;
    }

    invalidStoredDocument();
  }

  return {
    id: document._id.toHexString(),
    sellerId: document.sellerId.toHexString(),
    categoryId: document.categoryId.toHexString(),
    name: document.name,
    slug: document.slug,
    shortDescription: document.shortDescription,
    fullDescription: document.fullDescription,
    thumbnail: document.thumbnail,
    previewImages: document.previewImages ?? [],
    digitalFile: document.digitalFile,
    regularPrice: document.regularPrice,
    discountPrice: document.discountPrice ?? null,
    tags: document.tags ?? [],
    fileType: document.fileType,
    fileSize: document.fileSize,
    status: document.status,
    rejectionReason: document.rejectionReason ?? null,
    reviewedBy: document.reviewedBy?.toHexString() ?? null,
    reviewedAt: document.reviewedAt ?? null,
    sellerName: document.sellerName ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function assertStatusOption(status: ProductStatus | undefined): void {
  if (status !== undefined && !isProductStatus(status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid product status filter.");
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Public catalog visibility is always enforced server-side. Archived products are excluded by
 * requiring the PUBLISHED status; client input can only narrow results with safe filters.
 */
function buildPublicFilter(filter: PublicProductFilter = {}): Filter<ProductDocument> {
  const query: Filter<ProductDocument> = { status: "PUBLISHED" };

  if (filter.categoryId !== undefined) {
    query.categoryId = toObjectId(filter.categoryId, "Category ID");
  }

  if (filter.minPrice !== undefined) {
    if (!Number.isFinite(filter.minPrice) || filter.minPrice < 0) {
      throw new ApiError(400, "VALIDATION_ERROR", "Minimum price must be a non-negative number.");
    }
  }

  if (filter.maxPrice !== undefined) {
    if (!Number.isFinite(filter.maxPrice) || filter.maxPrice < 0) {
      throw new ApiError(400, "VALIDATION_ERROR", "Maximum price must be a non-negative number.");
    }
  }

  if (
    filter.minPrice !== undefined &&
    filter.maxPrice !== undefined &&
    filter.maxPrice < filter.minPrice
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Maximum price must be greater than or equal to minimum price.",
    );
  }

  if (filter.minPrice !== undefined || filter.maxPrice !== undefined) {
    query.regularPrice = {
      ...(filter.minPrice !== undefined ? { $gte: filter.minPrice } : {}),
      ...(filter.maxPrice !== undefined ? { $lte: filter.maxPrice } : {}),
    };
  }

  const search = filter.search?.trim();
  if (search) {
    const pattern = new RegExp(escapeRegExp(search), "i");
    query.$or = [
      { name: pattern },
      { shortDescription: pattern },
      { fullDescription: pattern },
      { tags: pattern },
      { fileType: pattern },
    ];
  }

  return query;
}

/**
 * Public product page with seller-name search support.
 *
 * Extends the simple public filter with a `$lookup` into the `user` and
 * `sellerProfiles` collections so the search term can also match a creator's
 * display name or store name. Results and totals are produced by a single
 * `$facet` so pagination and `total` remain consistent. Only PUBLISHED
 * products are returned.
 */
export interface PublicProductPage {
  products: ProductRecord[];
  total: number;
}

function publicSortSpec(sort: PublicProductSort = "newest"): Record<string, 1 | -1> {
  switch (sort) {
    case "newest":
      return { createdAt: -1, _id: -1 };
    case "oldest":
      return { createdAt: 1, _id: 1 };
    case "price-asc":
      return { regularPrice: 1, createdAt: -1, _id: -1 };
    case "price-desc":
      return { regularPrice: -1, createdAt: -1, _id: -1 };
    default:
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid product sort option.");
  }
}

export function createProductRepository(
  dependencies: ProductRepositoryDependencies = {},
): ProductRepository {
  const products =
    dependencies.products ?? (() => getCollection<ProductDocument>(PRODUCT_COLLECTION));

  /**
   * Build the aggregation stage(s) that compute purchased quantity per product
   * from orders that are both PAID and COMPLETED, then match products to those
   * totals. The sales figure is used only for ordering and is removed before the
   * documents are mapped to public records, so it never leaks into the response.
   */
  function popularityStages(skip: number | undefined, limit: number | undefined): Document[] {
    const salesLookup = {
      $lookup: {
        from: "orders",
        let: { productId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: { $and: [{ $eq: ["$paymentStatus", "PAID"] }, { $eq: ["$orderStatus", "COMPLETED"] }] },
              items: { $elemMatch: { productId: "$$productId" } },
            },
          },
          { $unwind: "$items" },
          { $match: { "items.productId": "$$productId" } },
          { $group: { _id: null, totalQuantity: { $sum: "$items.quantity" } } },
        ],
        as: "sales",
      },
    };

    return [
      salesLookup,
      {
        $addFields: {
          totalSales: { $ifNull: [{ $arrayElemAt: ["$sales.totalQuantity", 0] }, 0] },
        },
      },
      { $sort: { totalSales: -1, createdAt: -1, _id: -1 } },
      ...(skip !== undefined ? [{ $skip: skip }] : []),
      ...(limit !== undefined ? [{ $limit: limit }] : []),
      // Remove the internal sales aggregate before returning public records.
      { $project: { sales: 0, totalSales: 0 } },
    ];
  }

  return {
    async ensureIndexes(): Promise<void> {
      // The category repository owns the sparse single-field categoryId index;
      // compound indexes below avoid duplicating that key pattern.
      await products().createIndexes([
        { key: { slug: 1 }, name: "product_slug_unique", unique: true },
        { key: { sellerId: 1, createdAt: -1 }, name: "product_seller_created_at" },
        {
          key: { sellerId: 1, status: 1, createdAt: -1 },
          name: "product_seller_status_created_at",
        },
        {
          key: { categoryId: 1, status: 1, createdAt: -1 },
          name: "product_category_status_created_at",
        },
        { key: { status: 1, createdAt: -1 }, name: "product_status_created_at" },
        {
          key: { status: 1, regularPrice: 1, createdAt: -1 },
          name: "product_status_price_asc",
        },
        {
          key: { status: 1, regularPrice: -1, createdAt: -1 },
          name: "product_status_price_desc",
        },
      ]);
    },

    async create(data: ProductCreateRecord): Promise<ProductRecord> {
      const now = new Date();
      const document: ProductDocument = {
        _id: new ObjectId(),
        sellerId: toObjectId(data.sellerId, "Seller ID"),
        categoryId: toObjectId(data.categoryId, "Category ID"),
        name: data.name,
        slug: data.slug,
        shortDescription: data.shortDescription,
        fullDescription: data.fullDescription,
        thumbnail: data.thumbnail,
        previewImages: data.previewImages,
        digitalFile: data.digitalFile,
        regularPrice: data.regularPrice,
        discountPrice: data.discountPrice ?? null,
        tags: data.tags,
        fileType: data.fileType,
        fileSize: data.fileSize,
        status: data.status,
        rejectionReason: data.rejectionReason ?? null,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await products().insertOne(document);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw duplicateSlugError();
        }

        throw error;
      }

      return toProductRecord(document) as ProductRecord;
    },

    async findById(id: string): Promise<ProductRecord | null> {
      const document = await products().findOne({ _id: toObjectId(id, "Product ID") });
      return toProductRecord(document);
    },

    async findByIdAndSellerId(id: string, sellerId: string): Promise<ProductRecord | null> {
      const document = await products().findOne({
        _id: toObjectId(id, "Product ID"),
        sellerId: toObjectId(sellerId, "Seller ID"),
      });

      return toProductRecord(document);
    },

    async findBySellerId(
      sellerId: string,
      options: ProductListOptions = {},
    ): Promise<ProductRecord[]> {
      assertStatusOption(options.status);
      const filter: Filter<ProductDocument> = {
        sellerId: toObjectId(sellerId, "Seller ID"),
        ...(options.status !== undefined ? { status: options.status } : {}),
      };
      let cursor = products()
        .find(filter)
        .sort({ createdAt: options.sort === "oldest" ? 1 : -1 });

      if (options.skip !== undefined) {
        cursor = cursor.skip(options.skip);
      }

      if (options.limit !== undefined) {
        cursor = cursor.limit(options.limit);
      }

      const documents = await cursor.toArray();
      return documents.map((document) => toProductRecord(document) as ProductRecord);
    },

    async findByStatus(
      status: ProductStatus,
      options: ProductListOptions = {},
    ): Promise<ProductRecord[]> {
      assertStatusOption(status);
      let cursor = products()
        .find({ status })
        .sort({ createdAt: options.sort === "oldest" ? 1 : -1 });

      if (options.skip !== undefined) {
        cursor = cursor.skip(options.skip);
      }

      if (options.limit !== undefined) {
        cursor = cursor.limit(options.limit);
      }

      const documents = await cursor.toArray();
      return documents.map((document) => toProductRecord(document) as ProductRecord);
    },

    async findPublic(options: PublicProductListOptions = {}): Promise<ProductRecord[]> {
      const filter = buildPublicFilter(options);

      if (options.sort === "popular") {
        const stages: Document[] = [
          { $match: filter },
          ...popularityStages(options.skip, options.limit),
          {
            $lookup: {
              from: "user",
              localField: "sellerId",
              foreignField: "_id",
              as: "seller",
              pipeline: [{ $project: { name: 1 } }],
            },
          },
          { $addFields: { sellerName: { $ifNull: [{ $arrayElemAt: ["$seller.name", 0] }, null] } } },
        ];

        const documents = await products().aggregate(stages).toArray();
        return documents.map((document) => toProductRecord(document as ProductDocument) as ProductRecord);
      }

      const sort = publicSortSpec(options.sort);

      const stages: Document[] = [
        { $match: filter },
        {
          $lookup: {
            from: "user",
            localField: "sellerId",
            foreignField: "_id",
            as: "seller",
            pipeline: [{ $project: { name: 1 } }],
          },
        },
        { $addFields: { sellerName: { $ifNull: [{ $arrayElemAt: ["$seller.name", 0] }, null] } } },
        { $sort: sort },
        ...(options.skip !== undefined ? [{ $skip: options.skip }] : []),
        ...(options.limit !== undefined ? [{ $limit: options.limit }] : []),
      ];

      const documents = await products().aggregate(stages).toArray();
      return documents.map((document) => toProductRecord(document as ProductDocument) as ProductRecord);
    },

    async countPublic(filter: PublicProductFilter = {}): Promise<number> {
      return products().countDocuments(buildPublicFilter(filter));
    },

    async findPublicPage(options: PublicProductListOptions = {}): Promise<PublicProductPage> {
      const search = options.search?.trim();
      const baseMatch: Record<string, unknown> = { status: "PUBLISHED" };

      if (options.categoryId !== undefined) {
        baseMatch.categoryId = toObjectId(options.categoryId, "Category ID");
      }
      if (options.minPrice !== undefined || options.maxPrice !== undefined) {
        const price: Record<string, number> = {};
        if (options.minPrice !== undefined) {
          if (!Number.isFinite(options.minPrice) || options.minPrice < 0) {
            throw new ApiError(400, "VALIDATION_ERROR", "Minimum price must be a non-negative number.");
          }
          price.$gte = options.minPrice;
        }
        if (options.maxPrice !== undefined) {
          if (!Number.isFinite(options.maxPrice) || options.maxPrice < 0) {
            throw new ApiError(400, "VALIDATION_ERROR", "Maximum price must be a non-negative number.");
          }
          price.$lte = options.maxPrice;
        }
        if (options.maxPrice !== undefined && options.minPrice !== undefined && options.maxPrice < options.minPrice) {
          throw new ApiError(400, "VALIDATION_ERROR", "Maximum price must be greater than or equal to minimum price.");
        }
        baseMatch.regularPrice = price;
      }

      const lookupSeller = {
        $lookup: {
          from: "user",
          localField: "sellerId",
          foreignField: "_id",
          as: "seller",
          pipeline: [{ $project: { name: 1 } }],
        },
      };
      const lookupProfile = {
        $lookup: {
          from: "sellerProfiles",
          localField: "sellerId",
          foreignField: "userId",
          as: "profile",
          pipeline: [{ $project: { storeName: 1 } }, { $limit: 1 }],
        },
      };

      if (options.sort === "popular") {
        const stages: Document[] = [
          baseMatch,
          {
            $lookup: {
              from: "orders",
              let: { productId: "$_id" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ["$paymentStatus", "PAID"] },
                        { $eq: ["$orderStatus", "COMPLETED"] },
                      ],
                    },
                    items: { $elemMatch: { productId: "$$productId" } },
                  },
                },
                { $unwind: "$items" },
                { $match: { "items.productId": "$$productId" } },
                { $group: { _id: null, totalQuantity: { $sum: "$items.quantity" } } },
              ],
              as: "sales",
            },
          },
          {
            $addFields: {
              totalSales: { $ifNull: [{ $arrayElemAt: ["$sales.totalQuantity", 0] }, 0] },
            },
          },
          lookupSeller,
          {
            $addFields: {
              sellerName: { $ifNull: [{ $arrayElemAt: ["$seller.name", 0] }, null] },
            },
          },
          {
            $facet: {
              items: [
                { $sort: { totalSales: -1, createdAt: -1, _id: -1 } },
                ...(options.skip !== undefined ? [{ $skip: options.skip }] : []),
                ...(options.limit !== undefined ? [{ $limit: options.limit }] : []),
                { $project: { sales: 0, totalSales: 0 } },
              ],
              total: [{ $count: "count" }],
            },
          },
        ];

        const [result] = await products().aggregate(stages).toArray();
        const items = (result?.items ?? []) as ProductDocument[];
        const total = result?.total?.[0]?.count ?? 0;

        return {
          products: items.map((document) => toProductRecord(document as ProductDocument) as ProductRecord),
          total,
        };
      }

      const stages: Document[] = [baseMatch];

      if (search) {
        const pattern = new RegExp(escapeRegExp(search), "i");
        stages.push(
          lookupSeller,
          lookupProfile,
          {
            $match: {
              $or: [
                { name: pattern },
                { shortDescription: pattern },
                { fullDescription: pattern },
                { tags: pattern },
                { fileType: pattern },
                { seller: { $elemMatch: { name: pattern } } },
                { profile: { $elemMatch: { storeName: pattern } } },
              ],
            },
          },
        );
      } else {
        stages.push(lookupSeller, lookupProfile);
      }

      stages.push(
        { $addFields: { sellerName: { $ifNull: [{ $arrayElemAt: ["$seller.name", 0] }, null] } } },
        { $sort: publicSortSpec(options.sort) },
        {
          $facet: {
            items: [
              ...(options.skip !== undefined ? [{ $skip: options.skip }] : []),
              ...(options.limit !== undefined ? [{ $limit: options.limit }] : []),
            ],
            total: [{ $count: "count" }],
          },
        },
      );

      const [result] = await products().aggregate(stages).toArray();

      const items = (result?.items ?? []) as ProductDocument[];
      const total = result?.total?.[0]?.count ?? 0;

      return {
        products: items.map((document) => toProductRecord(document) as ProductRecord),
        total,
      };
    },

    async updateBySellerId(
      id: string,
      sellerId: string,
      data: ProductUpdateRecord,
    ): Promise<ProductRecord | null> {
      const set: Record<string, unknown> = { updatedAt: new Date() };

      if (data.name !== undefined) {
        set.name = data.name;
      }
      if (data.slug !== undefined) {
        set.slug = data.slug;
      }
      if (data.categoryId !== undefined) {
        set.categoryId = toObjectId(data.categoryId, "Category ID");
      }
      if (data.shortDescription !== undefined) {
        set.shortDescription = data.shortDescription;
      }
      if (data.fullDescription !== undefined) {
        set.fullDescription = data.fullDescription;
      }
      if (data.thumbnail !== undefined) {
        set.thumbnail = data.thumbnail;
      }
      if (data.previewImages !== undefined) {
        set.previewImages = data.previewImages;
      }
      if (data.digitalFile !== undefined) {
        set.digitalFile = data.digitalFile;
      }
      if (data.regularPrice !== undefined) {
        set.regularPrice = data.regularPrice;
      }
      if (data.discountPrice !== undefined) {
        set.discountPrice = data.discountPrice;
      }
      if (data.tags !== undefined) {
        set.tags = data.tags;
      }
      if (data.fileType !== undefined) {
        set.fileType = data.fileType;
      }
      if (data.fileSize !== undefined) {
        set.fileSize = data.fileSize;
      }
      if (data.status !== undefined) {
        set.status = data.status;
      }
      if (data.rejectionReason !== undefined) {
        set.rejectionReason = data.rejectionReason;
      }

      try {
        const document = await products().findOneAndUpdate(
          {
            _id: toObjectId(id, "Product ID"),
            sellerId: toObjectId(sellerId, "Seller ID"),
          },
          { $set: set },
          { returnDocument: "after" },
        );

        return document ? toProductRecord(document) : null;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw duplicateSlugError();
        }

        throw error;
      }
    },

    async reviewById(
      id: string,
      expectedStatus: ProductStatus,
      data: ProductReviewUpdateRecord,
    ): Promise<ProductRecord | null> {
      assertStatusOption(expectedStatus);
      const document = await products().findOneAndUpdate(
        {
          _id: toObjectId(id, "Product ID"),
          status: expectedStatus,
        },
        {
          $set: {
            status: data.status,
            rejectionReason: data.rejectionReason,
            reviewedBy: toObjectId(data.reviewedBy, "Reviewer ID"),
            reviewedAt: data.reviewedAt,
            updatedAt: new Date(),
          },
        },
        { returnDocument: "after" },
      );

      return document ? toProductRecord(document) : null;
    },

    async archiveBySellerId(id: string, sellerId: string): Promise<ProductRecord | null> {
      const document = await products().findOneAndUpdate(
        {
          _id: toObjectId(id, "Product ID"),
          sellerId: toObjectId(sellerId, "Seller ID"),
        },
        { $set: { status: "ARCHIVED", updatedAt: new Date() } },
        { returnDocument: "after" },
      );

      return document ? toProductRecord(document) : null;
    },

    async countBySellerId(sellerId: string, status?: ProductStatus): Promise<number> {
      assertStatusOption(status);
      const filter: Filter<ProductDocument> = {
        sellerId: toObjectId(sellerId, "Seller ID"),
        ...(status !== undefined ? { status } : {}),
      };

      return products().countDocuments(filter);
    },

    async countByStatus(status: ProductStatus): Promise<number> {
      assertStatusOption(status);
      return products().countDocuments({ status });
    },

    async slugExists(slug: string, excludeId?: string): Promise<boolean> {
      const normalizedSlug = slug.trim().toLowerCase();
      const filter: Filter<ProductDocument> = {
        slug: normalizedSlug,
        ...(excludeId !== undefined ? { _id: { $ne: toObjectId(excludeId, "Product ID") } } : {}),
      };
      const document = await products().findOne(filter, { projection: { _id: 1 } });

      return document !== null;
    },
  };
}

export const productRepository = createProductRepository();
