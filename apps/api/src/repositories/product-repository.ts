import {
  isProductStatus,
  type ProductDigitalFileMetadata,
  type ProductImageMetadata,
  type ProductStatus,
} from "@pixelmart/shared";
import { MongoServerError, ObjectId, type Collection, type Filter } from "mongodb";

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
  updateBySellerId(
    id: string,
    sellerId: string,
    data: ProductUpdateRecord,
  ): Promise<ProductRecord | null>;
  archiveBySellerId(id: string, sellerId: string): Promise<ProductRecord | null>;
  countBySellerId(sellerId: string, status?: ProductStatus): Promise<number>;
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
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function assertStatusOption(status: ProductStatus | undefined): void {
  if (status !== undefined && !isProductStatus(status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid product status filter.");
  }
}

export function createProductRepository(
  dependencies: ProductRepositoryDependencies = {},
): ProductRepository {
  const products =
    dependencies.products ?? (() => getCollection<ProductDocument>(PRODUCT_COLLECTION));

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
