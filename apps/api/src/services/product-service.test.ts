import {
  type AuthenticatedUser,
  type CategoryView,
  type ProductCreateInput,
  type ProductStatus,
  type ProductUpdateInput,
  type PublicProductListQuery,
} from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { ApiError } from "../common/api-error.js";
import type { CategoryRepository } from "../repositories/category-repository.js";
import type {
  ProductCreateRecord,
  ProductRecord,
  ProductRepository,
  ProductUpdateRecord,
} from "../repositories/product-repository.js";
import { createProductService, toPublicProductSummary } from "./product-service.js";

const sellerId = "507f1f77bcf86cd799439012";
const otherSellerId = "507f1f77bcf86cd799439013";
const categoryId = "507f1f77bcf86cd799439014";
const otherCategoryId = "507f1f77bcf86cd799439016";
const productId = "507f1f77bcf86cd799439015";

const seller: AuthenticatedUser = {
  id: sellerId,
  name: "Ava Seller",
  email: "seller@example.com",
  role: "seller",
  blocked: false,
};

const otherSeller: AuthenticatedUser = {
  ...seller,
  id: otherSellerId,
  email: "other@example.com",
};

const buyer: AuthenticatedUser = {
  ...seller,
  id: "507f1f77bcf86cd799439017",
  role: "buyer",
};

function category(overrides: Partial<CategoryView> = {}): CategoryView {
  return {
    id: categoryId,
    name: "Design",
    slug: "design",
    description: "",
    active: true,
    productCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRecord(overrides: Partial<ProductRecord> = {}): ProductRecord {
  const now = new Date("2026-01-01T00:00:00.000Z");

  return {
    id: productId,
    sellerId,
    categoryId,
    name: "Pro Creator Bundle",
    slug: "pro-creator-bundle",
    shortDescription: "A compact description.",
    fullDescription: "A longer description of the bundle.",
    thumbnail: {
      url: "https://i.ibb.co/example/thumb.png",
      storageKey: "thumb-1",
      mimeType: "image/png",
      size: 1024,
    },
    previewImages: [],
    digitalFile: {
      storageKey: "private/products/secret-bundle.zip",
      originalName: "bundle.zip",
      mimeType: "application/zip",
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

const validCreateInput: ProductCreateInput = {
  name: "  Pro Creator Bundle  ",
  categoryId,
  shortDescription: "A compact description.",
  fullDescription: "A longer description of the bundle.",
  thumbnail: {
    url: "https://i.ibb.co/example/thumb.png",
    storageKey: "thumb-1",
    mimeType: "image/png",
    size: 1024,
  },
  previewImages: [],
  digitalFile: {
    storageKey: "private/products/secret-bundle.zip",
    originalName: "bundle.zip",
    mimeType: "application/zip",
    size: 1024,
  },
  regularPrice: 49,
  discountPrice: 39,
  tags: ["bundle"],
  fileType: "ZIP",
  fileSize: 1024,
};

function fakeCategoryRepository(
  found: CategoryView | null = category(),
): Pick<CategoryRepository, "findById"> & { findById: ReturnType<typeof vi.fn> } {
  return {
    findById: vi.fn(async () => found),
  };
}

function fakeRepository(overrides: Partial<ProductRepository> = {}): ProductRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (data: ProductCreateRecord) =>
      makeRecord({
        id: productId,
        sellerId: data.sellerId,
        categoryId: data.categoryId,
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
      }),
    ),
    findById: vi.fn(async () => makeRecord()),
    findByIdAndSellerId: vi.fn(async () => makeRecord()),
    findBySellerId: vi.fn(async () => [makeRecord()]),
    findByStatus: vi.fn(async () => [makeRecord()]),
    findPublic: vi.fn(async () => [makeRecord()]),
    findPublicPage: vi.fn(async () => ({ products: [makeRecord()], total: 1 })),
    countPublic: vi.fn(async () => 1),
    updateBySellerId: vi.fn(async (_id: string, _sellerId: string, data: ProductUpdateRecord) => {
      const existing = makeRecord();
      return {
        ...existing,
        ...data,
        updatedAt: new Date("2026-01-02T00:00:00.000Z"),
      } as ProductRecord;
    }),
    reviewById: vi.fn(async (_id: string, _expectedStatus: ProductStatus) => makeRecord()),
    archiveBySellerId: vi.fn(async () =>
      makeRecord({
        status: "ARCHIVED",
        updatedAt: new Date("2026-01-02T00:00:00.000Z"),
      }),
    ),
    countBySellerId: vi.fn(async () => 1),
    countByStatus: vi.fn(async () => 1),
    slugExists: vi.fn(async () => false),
    ...overrides,
  };
}

describe("product service", () => {
  it("creates a product for the authenticated seller with server-owned fields", async () => {
    const repository = fakeRepository();
    const categoryRepository = fakeCategoryRepository();
    const service = createProductService({ repository, categoryRepository });

    const product = await service.create(seller, validCreateInput);

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sellerId,
        categoryId,
        name: "Pro Creator Bundle",
        slug: "pro-creator-bundle",
        status: "PENDING_REVIEW",
        rejectionReason: null,
        discountPrice: 39,
      }),
    );
    expect(product.status).toBe("PENDING_REVIEW");
    expect(product.sellerId).toBe(sellerId);
    expect(product.slug).toBe("pro-creator-bundle");
    expect(product.digitalFile).toEqual({
      originalName: "bundle.zip",
      mimeType: "application/zip",
      size: 1024,
    });
    expect((product.digitalFile as unknown as Record<string, unknown>).storageKey).toBeUndefined();
    expect(JSON.stringify(product)).not.toContain("private/products");
  });

  it("rejects creation when the selected category is missing", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(null),
    });

    await expect(service.create(seller, validCreateInput)).rejects.toMatchObject({
      statusCode: 404,
      code: "CATEGORY_NOT_FOUND",
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("rejects creation when the selected category is inactive", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(category({ active: false })),
    });

    await expect(service.create(seller, validCreateInput)).rejects.toMatchObject({
      statusCode: 400,
      code: "CATEGORY_INACTIVE",
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate slugs before creating", async () => {
    const repository = fakeRepository({
      slugExists: vi.fn(async () => true),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(service.create(seller, validCreateInput)).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_SLUG_ALREADY_EXISTS",
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("rejects seller-supplied status, rejection reason, and seller ID", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    for (const extra of [
      { status: "PUBLISHED" },
      { rejectionReason: "Self-approved" },
      { sellerId: otherSellerId },
    ]) {
      await expect(
        service.create(seller, { ...validCreateInput, ...extra } as ProductCreateInput),
      ).rejects.toBeInstanceOf(ZodError);
    }

    expect(repository.create).not.toHaveBeenCalled();
  });

  it("blocks non-seller accounts from managing products", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(service.create(buyer, validCreateInput)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    await expect(service.getById(buyer, productId)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.findByIdAndSellerId).not.toHaveBeenCalled();
  });

  it("rejects invalid product and seller IDs", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(service.getById(seller, "not-an-object-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    await expect(
      service.getById({ ...seller, id: "not-an-object-id" }, productId),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    expect(repository.findByIdAndSellerId).not.toHaveBeenCalled();
  });

  it("returns only the authenticated seller's product without private keys", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async (id: string, ownerId: string) =>
        id === productId && ownerId === sellerId ? makeRecord() : null,
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const product = await service.getById(seller, productId);
    expect(product.id).toBe(productId);
    expect((product.digitalFile as unknown as Record<string, unknown>).storageKey).toBeUndefined();

    await expect(service.getById(otherSeller, productId)).rejects.toMatchObject({
      statusCode: 404,
      code: "PRODUCT_NOT_FOUND",
    });
  });

  it("lists only the authenticated seller's products with pagination and filters", async () => {
    const repository = fakeRepository({
      findBySellerId: vi.fn(async () => [makeRecord()]),
      countBySellerId: vi.fn(async () => 25),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const result = await service.list(seller, {
      page: 2,
      limit: 10,
      status: "PUBLISHED",
      sort: "oldest",
    });

    expect(repository.findBySellerId).toHaveBeenCalledWith(sellerId, {
      skip: 10,
      limit: 10,
      status: "PUBLISHED",
      sort: "oldest",
    });
    expect(repository.countBySellerId).toHaveBeenCalledWith(sellerId, "PUBLISHED");
    expect(result.products).toHaveLength(1);
    expect(
      (result.products[0]?.digitalFile as unknown as Record<string, unknown>).storageKey,
    ).toBeUndefined();
    expect(result.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it("rejects invalid list filters and unsafe sort values", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(service.list(seller, { page: 0 })).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(service.list(seller, { limit: 101 })).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(
      service.list(seller, { status: "UNKNOWN" as ProductRecord["status"] }),
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });
    await expect(service.list(seller, { sort: "price" as "newest" })).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    expect(repository.findBySellerId).not.toHaveBeenCalled();
  });

  it("lists public products with safe summaries and pagination metadata", async () => {
    const repository = fakeRepository({
      findPublicPage: vi.fn(async () => ({ products: [makeRecord()], total: 25 })),
      findPublic: vi.fn(async () => [makeRecord()]),
      countPublic: vi.fn(async () => 25),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const result = await service.listPublic({
      search: "  creator bundle  ",
      categoryId,
      minPrice: 10,
      maxPrice: 60,
      sort: "price-desc",
      page: 2,
      limit: 10,
    });

    expect(repository.findPublicPage).toHaveBeenCalledWith({
      search: "creator bundle",
      categoryId,
      minPrice: 10,
      maxPrice: 60,
      sort: "price-desc",
      skip: 10,
      limit: 10,
    });
    expect(repository.findPublic).not.toHaveBeenCalled();
    expect(repository.countPublic).not.toHaveBeenCalled();
    expect(result).toEqual({
      products: [
        {
          id: productId,
          categoryId,
          name: "Pro Creator Bundle",
          slug: "pro-creator-bundle",
          shortDescription: "A compact description.",
          thumbnail: { url: "https://i.ibb.co/example/thumb.png" },
          regularPrice: 49,
          discountPrice: 39,
          sellerName: null,
          tags: ["bundle"],
          fileType: "ZIP",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      total: 25,
      page: 2,
      limit: 10,
      totalPages: 3,
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(sellerId);
    expect(serialized).not.toContain("private/products");
    expect(serialized).not.toContain("secret-bundle");
    expect(serialized).not.toContain("thumb-1");
    expect(serialized).not.toContain("digitalFile");
    expect(serialized).not.toContain("storageKey");
    expect(serialized).not.toContain('"status"');
  });

  it("lists public products without search using the simple find/count path", async () => {
    const record = makeRecord();
    const repository = fakeRepository({
      findPublicPage: vi.fn(async () => ({ products: [], total: 0 })),
      findPublic: vi.fn(async () => [record]),
      countPublic: vi.fn(async () => 7),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const result = await service.listPublic({ categoryId, sort: "oldest", page: 1, limit: 5 });

    expect(repository.findPublicPage).not.toHaveBeenCalled();
    expect(repository.findPublic).toHaveBeenCalledWith({
      categoryId,
      sort: "oldest",
      skip: 0,
      limit: 5,
    });
    expect(repository.countPublic).toHaveBeenCalledWith({ categoryId });
    expect(result.total).toBe(7);
    expect(result.products).toEqual([toPublicProductSummary(record)]);
  });

  it("passes the popular sort through to the repository", async () => {
    const record = makeRecord({ status: "PUBLISHED" });
    const repository = fakeRepository({
      findPublic: vi.fn(async () => [record]),
      countPublic: vi.fn(async () => 1),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const result = await service.listPublic({ sort: "popular", page: 1, limit: 6 });

    expect(repository.findPublic).toHaveBeenCalledWith({
      sort: "popular",
      skip: 0,
      limit: 6,
    });
    expect(repository.findPublicPage).not.toHaveBeenCalled();
    expect(result.products).toEqual([toPublicProductSummary(record)]);
  });

  it("uses default public catalog pagination and sorts newest first", async () => {
    const repository = fakeRepository({
      findPublic: vi.fn(async () => []),
      countPublic: vi.fn(async () => 0),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const result = await service.listPublic();

    expect(repository.findPublic).toHaveBeenCalledWith({ sort: "newest", skip: 0, limit: 12 });
    expect(repository.countPublic).toHaveBeenCalledWith({});
    expect(result).toEqual({ products: [], total: 0, page: 1, limit: 12, totalPages: 0 });
  });

  it("keeps safe public thumbnail metadata while stripping storage identifiers", () => {
    const summary = toPublicProductSummary(
      makeRecord({
        thumbnail: {
          url: "https://i.ibb.co/example/thumb.png",
          storageKey: "secret/thumb-key",
          mimeType: "image/png",
          size: 1024,
          width: 800,
          height: 600,
          alt: "  Bundle preview  ",
        },
      }),
    );

    expect(summary.thumbnail).toEqual({
      url: "https://i.ibb.co/example/thumb.png",
      alt: "Bundle preview",
      width: 800,
      height: 600,
    });
    expect(JSON.stringify(summary)).not.toContain("secret/thumb-key");
  });

  it("routes seller-name searches through the aggregation page path", async () => {
    const repository = fakeRepository({
      findPublicPage: vi.fn(async () => ({ products: [makeRecord()], total: 3 })),
      findPublic: vi.fn(async () => [makeRecord()]),
      countPublic: vi.fn(async () => 3),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const result = await service.listPublic({ search: "Ava Seller", page: 1, limit: 10 });

    expect(repository.findPublicPage).toHaveBeenCalledWith({
      search: "Ava Seller",
      sort: "newest",
      skip: 0,
      limit: 10,
    });
    expect(repository.findPublic).not.toHaveBeenCalled();
    expect(result.total).toBe(3);
    expect(result.totalPages).toBe(1);
  });

  it("rejects invalid public catalog queries before querying", async () => {
    const repository = fakeRepository();
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });
    const invalidQueries: PublicProductListQuery[] = [
      { categoryId: "bad-id" },
      { minPrice: 50, maxPrice: 10 },
      { sort: "rating" as unknown as "newest" },
      { page: 0 },
      { limit: 101 },
      { status: "PUBLISHED" } as unknown as PublicProductListQuery,
    ];

    for (const query of invalidQueries) {
      await expect(service.listPublic(query)).rejects.toBeInstanceOf(ZodError);
    }

    expect(repository.findPublic).not.toHaveBeenCalled();
    expect(repository.countPublic).not.toHaveBeenCalled();
  });

  it("updates a product and resets previously reviewed status to PENDING_REVIEW", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () =>
        makeRecord({
          status: "PUBLISHED",
          rejectionReason: null,
        }),
      ),
      updateBySellerId: vi.fn(
        async (_id, _owner, data) =>
          ({
            ...makeRecord(),
            ...data,
            status: "PENDING_REVIEW",
            rejectionReason: null,
            updatedAt: new Date("2026-01-02T00:00:00.000Z"),
          }) as ProductRecord,
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const updated = await service.update(seller, productId, { name: "Updated Bundle" });

    expect(repository.updateBySellerId).toHaveBeenCalledWith(
      productId,
      sellerId,
      expect.objectContaining({
        name: "Updated Bundle",
        slug: "updated-bundle",
        status: "PENDING_REVIEW",
        rejectionReason: null,
      }),
    );
    expect(updated.status).toBe("PENDING_REVIEW");
  });

  it("clears rejection reason and resets rejected products on material changes", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () =>
        makeRecord({
          status: "REJECTED",
          rejectionReason: "Please improve the description.",
        }),
      ),
      updateBySellerId: vi.fn(
        async (_id, _owner, data) =>
          ({
            ...makeRecord(),
            ...data,
            status: "PENDING_REVIEW",
            rejectionReason: null,
          }) as ProductRecord,
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await service.update(seller, productId, { shortDescription: "A better description." });

    expect(repository.updateBySellerId).toHaveBeenCalledWith(
      productId,
      sellerId,
      expect.objectContaining({
        shortDescription: "A better description.",
        status: "PENDING_REVIEW",
        rejectionReason: null,
      }),
    );
  });

  it("does not reset status when an update does not materially change the product", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => makeRecord({ status: "PUBLISHED" })),
      updateBySellerId: vi.fn(
        async (_id, _owner, data) =>
          ({
            ...makeRecord({ status: "PUBLISHED" }),
            ...data,
          }) as ProductRecord,
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const updated = await service.update(seller, productId, {
      name: "Pro Creator Bundle",
    });

    const update = vi.mocked(repository.updateBySellerId).mock.calls[0]?.[2] as
      ProductUpdateRecord | undefined;
    expect(update?.status).toBeUndefined();
    expect(update?.rejectionReason).toBeUndefined();
    expect(updated.status).toBe("PUBLISHED");
  });

  it("keeps DRAFT status on updates", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => makeRecord({ status: "DRAFT" })),
      updateBySellerId: vi.fn(
        async (_id, _owner, data) =>
          ({
            ...makeRecord({ status: "DRAFT" }),
            ...data,
          }) as ProductRecord,
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const updated = await service.update(seller, productId, { name: "Draft Bundle" });

    const update = vi.mocked(repository.updateBySellerId).mock.calls[0]?.[2] as
      ProductUpdateRecord | undefined;
    expect(update?.status).toBeUndefined();
    expect(updated.status).toBe("DRAFT");
  });

  it("rejects a partial price update that becomes invalid after merging with stored prices", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () =>
        makeRecord({
          regularPrice: 100,
          discountPrice: 80,
        }),
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const input: ProductUpdateInput = { regularPrice: 50 };
    await expect(service.update(seller, productId, input)).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    expect(repository.updateBySellerId).not.toHaveBeenCalled();
  });

  it("allows clearing the discount price during an update", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => makeRecord({ regularPrice: 100, discountPrice: 80 })),
      updateBySellerId: vi.fn(
        async (_id, _owner, data) =>
          ({
            ...makeRecord({ regularPrice: 100 }),
            ...data,
          }) as ProductRecord,
      ),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const updated = await service.update(seller, productId, { discountPrice: null });

    expect(repository.updateBySellerId).toHaveBeenCalledWith(
      productId,
      sellerId,
      expect.objectContaining({ discountPrice: null }),
    );
    expect(updated.discountPrice).toBeNull();
  });

  it("rejects category changes to a missing or inactive category", async () => {
    const repository = fakeRepository();
    const inactive = category({ id: otherCategoryId, name: "Archived", active: false });
    const categoryRepository = fakeCategoryRepository(inactive);
    const service = createProductService({ repository, categoryRepository });

    await expect(
      service.update(seller, productId, { categoryId: otherCategoryId }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "CATEGORY_INACTIVE",
    });
    expect(categoryRepository.findById).toHaveBeenCalledWith(otherCategoryId);
    expect(repository.updateBySellerId).not.toHaveBeenCalled();

    categoryRepository.findById.mockResolvedValue(null);
    await expect(
      service.update(seller, productId, { categoryId: otherCategoryId }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: "CATEGORY_NOT_FOUND",
    });
    expect(repository.updateBySellerId).not.toHaveBeenCalled();
  });

  it("does not verify category state when the category is unchanged", async () => {
    const repository = fakeRepository();
    const categoryRepository = fakeCategoryRepository(null);
    const service = createProductService({ repository, categoryRepository });

    await service.update(seller, productId, { categoryId });

    expect(categoryRepository.findById).not.toHaveBeenCalled();
    expect(repository.updateBySellerId).toHaveBeenCalled();
  });

  it("blocks updates to another seller's product and invalid IDs", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => null),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(
      service.update(otherSeller, productId, { name: "Hijacked" }),
    ).rejects.toMatchObject({ statusCode: 404, code: "PRODUCT_NOT_FOUND" });
    await expect(
      service.update(seller, "not-an-object-id", { name: "Invalid" }),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_ID" });
    expect(repository.updateBySellerId).not.toHaveBeenCalled();
  });

  it("archives the seller's own product without physically deleting it", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => makeRecord({ status: "PUBLISHED" })),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    const archived = await service.archive(seller, productId);

    expect(repository.archiveBySellerId).toHaveBeenCalledWith(productId, sellerId);
    expect(archived.status).toBe("ARCHIVED");
    expect(repository.updateBySellerId).not.toHaveBeenCalled();
  });

  it("rejects modifying or archiving already archived products", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => makeRecord({ status: "ARCHIVED" })),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(service.archive(seller, productId)).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_ALREADY_ARCHIVED",
    });
    await expect(service.update(seller, productId, { name: "Unarchive" })).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_ARCHIVED",
    });
    expect(repository.archiveBySellerId).not.toHaveBeenCalled();
    expect(repository.updateBySellerId).not.toHaveBeenCalled();
  });

  it("does not allow archiving another seller's product", async () => {
    const repository = fakeRepository({
      findByIdAndSellerId: vi.fn(async () => null),
    });
    const service = createProductService({
      repository,
      categoryRepository: fakeCategoryRepository(),
    });

    await expect(service.archive(otherSeller, productId)).rejects.toBeInstanceOf(ApiError);
    await expect(service.archive(otherSeller, productId)).rejects.toMatchObject({
      statusCode: 404,
      code: "PRODUCT_NOT_FOUND",
    });
    expect(repository.archiveBySellerId).not.toHaveBeenCalled();
  });
});
