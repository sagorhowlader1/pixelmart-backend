import {
  NEW_PRODUCT_STATUS,
  isProductStatus,
  isValidProductPricePair,
  productCreateSchema,
  productSlugSchema,
  productUpdateSchema,
  publicProductQuerySchema,
  toCategorySlug,
  type AuthenticatedUser,
  type ProductCreateInput,
  type ProductStatus,
  type ProductUpdateInput,
  type ProductView,
  type PublicProductListQuery,
  type PublicProductListResult,
  type PublicProductSummary,
  type PublicProductThumbnail,
  type ProductImageMetadata,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { CategoryRepository } from "../repositories/category-repository.js";
import type {
  ProductRecord,
  ProductRepository,
  ProductSortOrder,
  ProductUpdateRecord,
  PublicProductFilter,
} from "../repositories/product-repository.js";

export const DEFAULT_PRODUCT_PAGE = 1;
export const DEFAULT_PRODUCT_PAGE_SIZE = 20;
export const MAX_PRODUCT_PAGE_SIZE = 100;

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface ProductListQuery {
  page?: number;
  limit?: number;
  status?: ProductStatus;
  sort?: ProductSortOrder;
}

export interface ProductPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ProductListResult {
  products: ProductView[];
  pagination: ProductPagination;
}

export interface ProductService {
  create(seller: AuthenticatedUser, input: ProductCreateInput): Promise<ProductView>;
  getById(seller: AuthenticatedUser, id: string): Promise<ProductView>;
  list(seller: AuthenticatedUser, query?: ProductListQuery): Promise<ProductListResult>;
  listPublic(query?: PublicProductListQuery): Promise<PublicProductListResult>;
  update(seller: AuthenticatedUser, id: string, input: ProductUpdateInput): Promise<ProductView>;
  archive(seller: AuthenticatedUser, id: string): Promise<ProductView>;
}

export interface ProductServiceDependencies {
  repository: ProductRepository;
  categoryRepository: Pick<CategoryRepository, "findById">;
}

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return value;
}

function assertSeller(user: AuthenticatedUser): string {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "seller") {
    throw new ApiError(403, "FORBIDDEN", "Only Seller accounts can manage products.");
  }

  return assertObjectId(user.id, "Seller ID");
}

function productNotFound(): ApiError {
  return new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found.");
}

function assertValidProductSlug(slug: string): string {
  const parsed = productSlugSchema.safeParse(slug);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Add a URL-safe slug using lowercase letters, numbers, and hyphens.",
    );
  }

  return parsed.data;
}

function slugConflict(): ApiError {
  return new ApiError(
    409,
    "PRODUCT_SLUG_ALREADY_EXISTS",
    "A product with this slug already exists.",
  );
}

async function assertActiveCategory(
  categoryRepository: Pick<CategoryRepository, "findById">,
  categoryId: string,
): Promise<void> {
  const category = await categoryRepository.findById(categoryId);

  if (!category) {
    throw new ApiError(404, "CATEGORY_NOT_FOUND", "Selected category does not exist.");
  }

  if (!category.active) {
    throw new ApiError(400, "CATEGORY_INACTIVE", "Selected category is inactive.");
  }
}

export function toProductView(record: ProductRecord): ProductView {
  const digitalFile: ProductView["digitalFile"] = {};

  if (record.digitalFile.originalName !== undefined) {
    digitalFile.originalName = record.digitalFile.originalName;
  }
  if (record.digitalFile.mimeType !== undefined) {
    digitalFile.mimeType = record.digitalFile.mimeType;
  }
  if (record.digitalFile.size !== undefined) {
    digitalFile.size = record.digitalFile.size;
  }

  return {
    id: record.id,
    sellerId: record.sellerId,
    categoryId: record.categoryId,
    name: record.name,
    slug: record.slug,
    shortDescription: record.shortDescription,
    fullDescription: record.fullDescription,
    thumbnail: record.thumbnail,
    previewImages: record.previewImages,
    digitalFile,
    regularPrice: record.regularPrice,
    discountPrice: record.discountPrice,
    tags: record.tags,
    fileType: record.fileType,
    fileSize: record.fileSize,
    status: record.status,
    rejectionReason: record.rejectionReason,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Strips internal image storage identifiers while keeping safe display metadata. */
export function toPublicThumbnail(thumbnail: ProductImageMetadata): PublicProductThumbnail {
  const safeThumbnail: PublicProductThumbnail = { url: thumbnail.url };
  const alt = thumbnail.alt?.trim();
  if (alt) {
    safeThumbnail.alt = alt;
  }
  if (thumbnail.width !== undefined) {
    safeThumbnail.width = thumbnail.width;
  }
  if (thumbnail.height !== undefined) {
    safeThumbnail.height = thumbnail.height;
  }

  return safeThumbnail;
}

/** Maps a stored product to a safe public catalog summary without seller or file internals. */
export function toPublicProductSummary(record: ProductRecord): PublicProductSummary {
  return {
    id: record.id,
    categoryId: record.categoryId,
    name: record.name,
    slug: record.slug,
    shortDescription: record.shortDescription,
    thumbnail: toPublicThumbnail(record.thumbnail),
    regularPrice: record.regularPrice,
    discountPrice: record.discountPrice,
    sellerName: record.sellerName ?? null,
    tags: record.tags,
    fileType: record.fileType,
    createdAt: record.createdAt.toISOString(),
  };
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }

  if (left === null || left === undefined || right === null || right === undefined) {
    return false;
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }

    return left.every((value, index) => valuesEqual(value, right[index]));
  }

  if (typeof left === "object" && typeof right === "object") {
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord).filter((key) => leftRecord[key] !== undefined);
    const rightKeys = Object.keys(rightRecord).filter((key) => rightRecord[key] !== undefined);

    if (leftKeys.length !== rightKeys.length) {
      return false;
    }

    return leftKeys.every((key) => valuesEqual(leftRecord[key], rightRecord[key]));
  }

  return false;
}

function hasMaterialChange(existing: ProductRecord, update: ProductUpdateRecord): boolean {
  const existingRecord = existing as unknown as Record<string, unknown>;

  return Object.entries(update).some(([key, value]) => {
    if (value === undefined) {
      return false;
    }

    if (key === "categoryId" && typeof value === "string") {
      return value.toLowerCase() !== existing.categoryId.toLowerCase();
    }

    return !valuesEqual(value, existingRecord[key]);
  });
}

function normalizeListQuery(query: ProductListQuery = {}): {
  page: number;
  limit: number;
  status?: ProductStatus;
  sort: ProductSortOrder;
} {
  const page = query.page ?? DEFAULT_PRODUCT_PAGE;
  const limit = query.limit ?? DEFAULT_PRODUCT_PAGE_SIZE;

  if (!Number.isInteger(page) || page < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Page must be a positive integer.");
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PRODUCT_PAGE_SIZE) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Limit must be an integer between 1 and ${MAX_PRODUCT_PAGE_SIZE}.`,
    );
  }

  if (query.status !== undefined && !isProductStatus(query.status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid product status filter.");
  }

  const sort = query.sort ?? "newest";
  if (sort !== "newest" && sort !== "oldest") {
    throw new ApiError(400, "VALIDATION_ERROR", "Sort must be either newest or oldest.");
  }

  return {
    page,
    limit,
    status: query.status,
    sort,
  };
}

export function createProductService(dependencies: ProductServiceDependencies): ProductService {
  const repository = dependencies.repository;
  const categoryRepository = dependencies.categoryRepository;

  return {
    async create(seller, input) {
      const sellerId = assertSeller(seller);
      const data = productCreateSchema.parse(input);
      await assertActiveCategory(categoryRepository, data.categoryId);

      const slug = assertValidProductSlug(data.slug ?? toCategorySlug(data.name));
      if (await repository.slugExists(slug)) {
        throw slugConflict();
      }

      const created = await repository.create({
        sellerId,
        categoryId: data.categoryId,
        name: data.name,
        slug,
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
        status: NEW_PRODUCT_STATUS,
        rejectionReason: null,
      });

      return toProductView(created);
    },

    async getById(seller, id) {
      const sellerId = assertSeller(seller);
      const productId = assertObjectId(id, "Product ID");
      const product = await repository.findByIdAndSellerId(productId, sellerId);

      if (!product) {
        throw productNotFound();
      }

      return toProductView(product);
    },

    async list(seller, query) {
      const sellerId = assertSeller(seller);
      const { page, limit, status, sort } = normalizeListQuery(query);
      const [records, total] = await Promise.all([
        repository.findBySellerId(sellerId, {
          skip: (page - 1) * limit,
          limit,
          status,
          sort,
        }),
        repository.countBySellerId(sellerId, status),
      ]);
      const totalPages = Math.ceil(total / limit);

      return {
        products: records.map(toProductView),
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1,
        },
      };
    },

    async listPublic(query) {
      const parsed = publicProductQuerySchema.parse(query ?? {});
      const filter: PublicProductFilter = {
        ...(parsed.search !== undefined ? { search: parsed.search } : {}),
        ...(parsed.categoryId !== undefined ? { categoryId: parsed.categoryId } : {}),
        ...(parsed.minPrice !== undefined ? { minPrice: parsed.minPrice } : {}),
        ...(parsed.maxPrice !== undefined ? { maxPrice: parsed.maxPrice } : {}),
      };

      const hasSearch = parsed.search !== undefined;

      const [records, total] = hasSearch
        ? await repository.findPublicPage({
            ...filter,
            sort: parsed.sort,
            skip: (parsed.page - 1) * parsed.limit,
            limit: parsed.limit,
          }).then((page) => [page.products, page.total] as const)
        : await Promise.all([
            repository.findPublic({
              ...filter,
              sort: parsed.sort,
              skip: (parsed.page - 1) * parsed.limit,
              limit: parsed.limit,
            }),
            repository.countPublic(filter),
          ]);

      return {
        products: records.map(toPublicProductSummary),
        total,
        page: parsed.page,
        limit: parsed.limit,
        totalPages: Math.ceil(total / parsed.limit),
      };
    },

    async update(seller, id, input) {
      const sellerId = assertSeller(seller);
      const productId = assertObjectId(id, "Product ID");
      const data = productUpdateSchema.parse(input);
      const existing = await repository.findByIdAndSellerId(productId, sellerId);

      if (!existing) {
        throw productNotFound();
      }

      if (existing.status === "ARCHIVED") {
        throw new ApiError(409, "PRODUCT_ARCHIVED", "Archived products cannot be modified.");
      }

      const regularPrice = data.regularPrice ?? existing.regularPrice;
      const discountPrice =
        data.discountPrice !== undefined ? data.discountPrice : existing.discountPrice;
      if (!isValidProductPricePair(regularPrice, discountPrice)) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Discount price must be lower than the regular price.",
        );
      }

      const update: ProductUpdateRecord = {};

      if (data.name !== undefined) {
        update.name = data.name;
      }
      if (data.slug !== undefined) {
        update.slug = assertValidProductSlug(data.slug);
      } else if (data.name !== undefined) {
        update.slug = assertValidProductSlug(toCategorySlug(data.name));
      }
      if (data.categoryId !== undefined) {
        update.categoryId = data.categoryId;
      }
      if (data.shortDescription !== undefined) {
        update.shortDescription = data.shortDescription;
      }
      if (data.fullDescription !== undefined) {
        update.fullDescription = data.fullDescription;
      }
      if (data.thumbnail !== undefined) {
        update.thumbnail = data.thumbnail;
      }
      if (data.previewImages !== undefined) {
        update.previewImages = data.previewImages;
      }
      if (data.digitalFile !== undefined) {
        update.digitalFile = data.digitalFile;
      }
      if (data.regularPrice !== undefined) {
        update.regularPrice = data.regularPrice;
      }
      if (data.discountPrice !== undefined) {
        update.discountPrice = data.discountPrice;
      }
      if (data.tags !== undefined) {
        update.tags = data.tags;
      }
      if (data.fileType !== undefined) {
        update.fileType = data.fileType;
      }
      if (data.fileSize !== undefined) {
        update.fileSize = data.fileSize;
      }

      if (update.slug !== undefined && update.slug !== existing.slug) {
        if (await repository.slugExists(update.slug, productId)) {
          throw slugConflict();
        }
      }

      if (
        data.categoryId !== undefined &&
        data.categoryId.toLowerCase() !== existing.categoryId.toLowerCase()
      ) {
        // Category active-state verification happens in the service layer.
        await assertActiveCategory(categoryRepository, data.categoryId);
      }

      const materialChange = hasMaterialChange(existing, update);
      if (materialChange && existing.status !== "DRAFT") {
        update.status = NEW_PRODUCT_STATUS;
        update.rejectionReason = null;
      }

      const updated = await repository.updateBySellerId(productId, sellerId, update);
      if (!updated) {
        throw productNotFound();
      }

      return toProductView(updated);
    },

    async archive(seller, id) {
      const sellerId = assertSeller(seller);
      const productId = assertObjectId(id, "Product ID");
      const existing = await repository.findByIdAndSellerId(productId, sellerId);

      if (!existing) {
        throw productNotFound();
      }

      if (existing.status === "ARCHIVED") {
        throw new ApiError(409, "PRODUCT_ALREADY_ARCHIVED", "Product is already archived.");
      }

      const archived = await repository.archiveBySellerId(productId, sellerId);
      if (!archived) {
        throw productNotFound();
      }

      return toProductView(archived);
    },
  };
}
