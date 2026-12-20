import {
  productRejectSchema,
  type AdminProductCategorySummary,
  type AdminProductSellerSummary,
  type AdminProductSummary,
  type AdminProductView,
  type AuthenticatedUser,
  type CategoryView,
  type ProductStatus,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { CategoryRepository } from "../repositories/category-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import { findAuthUserById } from "../repositories/user-repository.js";
import {
  DEFAULT_PRODUCT_PAGE,
  DEFAULT_PRODUCT_PAGE_SIZE,
  MAX_PRODUCT_PAGE_SIZE,
  toProductView,
  type ProductPagination,
} from "./product-service.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface AdminProductListQuery {
  page?: number;
  limit?: number;
}

export interface AdminProductListResult {
  products: AdminProductSummary[];
  pagination: ProductPagination;
}

export interface AdminProductService {
  listPending(
    admin: AuthenticatedUser,
    query?: AdminProductListQuery,
  ): Promise<AdminProductListResult>;
  getById(admin: AuthenticatedUser, id: string): Promise<AdminProductView>;
  approve(admin: AuthenticatedUser, id: string): Promise<AdminProductView>;
  reject(admin: AuthenticatedUser, id: string, reason: string): Promise<AdminProductView>;
}

export interface AdminProductServiceDependencies {
  repository: ProductRepository;
  categoryRepository: Pick<CategoryRepository, "findById">;
  findSeller?: (sellerId: string) => Promise<AdminProductSellerSummary | null>;
}

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return value;
}

function assertAdmin(user: AuthenticatedUser): string {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only Admin accounts can moderate products.");
  }

  return assertObjectId(user.id, "Admin ID");
}

function productNotFound(): ApiError {
  return new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found.");
}

function normalizeListQuery(query: AdminProductListQuery = {}): { page: number; limit: number } {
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

  return { page, limit };
}

function toAdminSellerSummary(
  user: Pick<AuthenticatedUser, "id" | "name" | "email">,
): AdminProductSellerSummary {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}

function toAdminCategorySummary(category: CategoryView): AdminProductCategorySummary {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    active: category.active,
  };
}

function toAdminProductSummary(
  record: ProductRecord,
  seller: AdminProductSellerSummary | null,
  category: AdminProductCategorySummary | null,
): AdminProductSummary {
  return {
    id: record.id,
    sellerId: record.sellerId,
    seller,
    categoryId: record.categoryId,
    category,
    name: record.name,
    slug: record.slug,
    thumbnail: record.thumbnail,
    regularPrice: record.regularPrice,
    discountPrice: record.discountPrice,
    status: record.status,
    rejectionReason: record.rejectionReason,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toAdminProductView(
  record: ProductRecord,
  seller: AdminProductSellerSummary | null,
  category: AdminProductCategorySummary | null,
): AdminProductView {
  return {
    ...toProductView(record),
    seller,
    category,
    reviewedBy: record.reviewedBy,
    reviewedAt: record.reviewedAt?.toISOString() ?? null,
  };
}

async function defaultFindSeller(sellerId: string): Promise<AdminProductSellerSummary | null> {
  const user = await findAuthUserById(sellerId);
  return user ? toAdminSellerSummary(user) : null;
}

export function createAdminProductService(
  dependencies: AdminProductServiceDependencies,
): AdminProductService {
  const repository = dependencies.repository;
  const categoryRepository = dependencies.categoryRepository;
  const findSeller = dependencies.findSeller ?? defaultFindSeller;

  async function hydrateSummaries(records: ProductRecord[]): Promise<AdminProductSummary[]> {
    const sellerIds = [...new Set(records.map((record) => record.sellerId))];
    const categoryIds = [...new Set(records.map((record) => record.categoryId))];
    const [sellerEntries, categoryEntries] = await Promise.all([
      Promise.all(
        sellerIds.map(async (sellerId) => [sellerId, await findSeller(sellerId)] as const),
      ),
      Promise.all(
        categoryIds.map(
          async (categoryId) =>
            [
              categoryId,
              await categoryRepository
                .findById(categoryId)
                .then((category) => (category ? toAdminCategorySummary(category) : null)),
            ] as const,
        ),
      ),
    ]);
    const sellers = new Map(sellerEntries);
    const categories = new Map(categoryEntries);

    return records.map((record) =>
      toAdminProductSummary(
        record,
        sellers.get(record.sellerId) ?? null,
        categories.get(record.categoryId) ?? null,
      ),
    );
  }

  async function hydrateDetail(record: ProductRecord): Promise<AdminProductView> {
    const [seller, category] = await Promise.all([
      findSeller(record.sellerId),
      categoryRepository
        .findById(record.categoryId)
        .then((result) => (result ? toAdminCategorySummary(result) : null)),
    ]);

    return toAdminProductView(record, seller, category);
  }

  async function loadPendingForReview(id: string): Promise<ProductRecord> {
    const productId = assertObjectId(id, "Product ID");
    const existing = await repository.findById(productId);

    if (!existing) {
      throw productNotFound();
    }

    if (existing.status === "ARCHIVED") {
      throw new ApiError(409, "PRODUCT_ARCHIVED", "Archived products cannot be reviewed.");
    }

    if (existing.status !== "PENDING_REVIEW") {
      throw new ApiError(
        409,
        "PRODUCT_NOT_PENDING_REVIEW",
        "Only products pending review can be moderated.",
      );
    }

    return existing;
  }

  async function applyReview(
    productId: string,
    reviewerId: string,
    status: ProductStatus,
    rejectionReason: string | null,
  ): Promise<ProductRecord> {
    const updated = await repository.reviewById(productId, "PENDING_REVIEW", {
      status,
      rejectionReason,
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
    });

    if (!updated) {
      throw new ApiError(
        409,
        "PRODUCT_NOT_PENDING_REVIEW",
        "Only products pending review can be moderated.",
      );
    }

    return updated;
  }

  return {
    async listPending(admin, query) {
      assertAdmin(admin);
      const { page, limit } = normalizeListQuery(query);
      const [records, total] = await Promise.all([
        repository.findByStatus("PENDING_REVIEW", {
          skip: (page - 1) * limit,
          limit,
          sort: "newest",
        }),
        repository.countByStatus("PENDING_REVIEW"),
      ]);
      const totalPages = Math.ceil(total / limit);

      return {
        products: await hydrateSummaries(records),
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

    async getById(admin, id) {
      assertAdmin(admin);
      const productId = assertObjectId(id, "Product ID");
      const record = await repository.findById(productId);

      if (!record) {
        throw productNotFound();
      }

      return hydrateDetail(record);
    },

    async approve(admin, id) {
      const reviewerId = assertAdmin(admin);
      const existing = await loadPendingForReview(id);
      const updated = await applyReview(existing.id, reviewerId, "PUBLISHED", null);
      return hydrateDetail(updated);
    },

    async reject(admin, id, reason) {
      const reviewerId = assertAdmin(admin);
      const parsed = productRejectSchema.parse({ reason });
      const existing = await loadPendingForReview(id);
      const updated = await applyReview(existing.id, reviewerId, "REJECTED", parsed.reason);
      return hydrateDetail(updated);
    },
  };
}
