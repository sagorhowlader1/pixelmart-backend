import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { ProductDocument } from "../types/product-documents.js";
import { createProductRepository, type ProductCreateRecord } from "./product-repository.js";

const sellerId = "507f1f77bcf86cd799439012";
const otherSellerId = "507f1f77bcf86cd799439013";
const categoryId = "507f1f77bcf86cd799439014";

function document(overrides: Partial<ProductDocument> = {}): ProductDocument {
  const now = new Date("2026-01-01T00:00:00.000Z");

  return {
    _id: new ObjectId("507f1f77bcf86cd799439015"),
    sellerId: new ObjectId(sellerId),
    categoryId: new ObjectId(categoryId),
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
      storageKey: "private/products/bundle.zip",
      originalName: "bundle.zip",
      mimeType: "application/zip",
      size: 1024,
    },
    regularPrice: 49,
    discountPrice: 39,
    tags: ["bundle"],
    fileType: "ZIP",
    fileSize: 1024,
    status: "PENDING_REVIEW",
    rejectionReason: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeProducts() {
  const cursor = {
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(async (): Promise<ProductDocument[]> => []),
  };
  cursor.sort.mockReturnValue(cursor);
  cursor.skip.mockReturnValue(cursor);
  cursor.limit.mockReturnValue(cursor);

  const stubs = {
    createIndexes: vi.fn(async (_indexes?: unknown): Promise<void> => undefined),
    find: vi.fn((_filter?: unknown) => cursor),
    findOne: vi.fn(
      async (_filter?: unknown, _options?: unknown): Promise<ProductDocument | null> => null,
    ),
    insertOne: vi.fn(async (_document?: unknown): Promise<void> => undefined),
    findOneAndUpdate: vi.fn(
      async (
        _filter?: unknown,
        _update?: unknown,
        _options?: unknown,
      ): Promise<ProductDocument | null> => null,
    ),
    countDocuments: vi.fn(async (_filter?: unknown): Promise<number> => 0),
    aggregate: vi.fn(
      (_pipeline?: unknown[]): { toArray: () => Promise<Array<Record<string, unknown>>> } => ({
        toArray: async (): Promise<Array<Record<string, unknown>>> => [],
      }),
    ),
  };

  return {
    collection: stubs as unknown as Collection<ProductDocument>,
    stubs,
    cursor,
  };
}

const createData: ProductCreateRecord = {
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
    storageKey: "private/products/bundle.zip",
    originalName: "bundle.zip",
    mimeType: "application/zip",
    size: 1024,
  },
  regularPrice: 49,
  discountPrice: 39,
  tags: ["bundle"],
  fileType: "ZIP",
  fileSize: 1024,
  status: "PENDING_REVIEW",
  rejectionReason: null,
};

describe("product repository", () => {
  it("creates a product with ObjectId references and server timestamps", async () => {
    const products = fakeProducts();
    const repository = createProductRepository({ products: () => products.collection });

    const result = await repository.create(createData);

    const inserted = products.stubs.insertOne.mock.calls[0]?.[0] as ProductDocument;
    expect(inserted.sellerId).toBeInstanceOf(ObjectId);
    expect(inserted.sellerId.toHexString()).toBe(sellerId);
    expect(inserted.categoryId).toBeInstanceOf(ObjectId);
    expect(inserted.categoryId.toHexString()).toBe(categoryId);
    expect(inserted.status).toBe("PENDING_REVIEW");
    expect(inserted.createdAt).toBeInstanceOf(Date);
    expect(inserted.updatedAt).toBeInstanceOf(Date);
    expect(result).toMatchObject({
      sellerId,
      categoryId,
      slug: "pro-creator-bundle",
      status: "PENDING_REVIEW",
      regularPrice: 49,
      discountPrice: 39,
    });
  });

  it("finds a product by ID and maps the stored document", async () => {
    const products = fakeProducts();
    const stored = document();
    products.stubs.findOne.mockResolvedValue(stored);
    const repository = createProductRepository({ products: () => products.collection });

    const result = await repository.findById(stored._id.toHexString());

    expect(products.stubs.findOne).toHaveBeenCalledWith({ _id: stored._id });
    expect(result).toMatchObject({
      id: stored._id.toHexString(),
      sellerId,
      categoryId,
      slug: "pro-creator-bundle",
    });
  });

  it("scopes find by ID to the owning seller", async () => {
    const products = fakeProducts();
    const stored = document();
    products.stubs.findOne.mockResolvedValue(stored);
    const repository = createProductRepository({ products: () => products.collection });

    const owned = await repository.findByIdAndSellerId(stored._id.toHexString(), sellerId);
    expect(owned?.id).toBe(stored._id.toHexString());
    expect(products.stubs.findOne).toHaveBeenCalledWith({
      _id: stored._id,
      sellerId: new ObjectId(sellerId),
    });

    products.stubs.findOne.mockResolvedValue(null);
    await expect(
      repository.findByIdAndSellerId(stored._id.toHexString(), otherSellerId),
    ).resolves.toBeNull();
  });

  it("lists only the seller's products with pagination, status, and sort options", async () => {
    const products = fakeProducts();
    const stored = document();
    products.cursor.toArray.mockResolvedValue([stored]);
    const repository = createProductRepository({ products: () => products.collection });

    const results = await repository.findBySellerId(sellerId, {
      status: "PUBLISHED",
      skip: 10,
      limit: 5,
      sort: "oldest",
    });

    expect(products.stubs.find).toHaveBeenCalledWith({
      sellerId: new ObjectId(sellerId),
      status: "PUBLISHED",
    });
    expect(products.cursor.sort).toHaveBeenCalledWith({ createdAt: 1 });
    expect(products.cursor.skip).toHaveBeenCalledWith(10);
    expect(products.cursor.limit).toHaveBeenCalledWith(5);
    expect(results).toHaveLength(1);
    expect(results[0]?.sellerId).toBe(sellerId);
  });

  it("updates only the owner's product and maps duplicate slugs to 409", async () => {
    const products = fakeProducts();
    const stored = document();
    products.stubs.findOneAndUpdate.mockResolvedValue(stored);
    const repository = createProductRepository({ products: () => products.collection });

    const updated = await repository.updateBySellerId(stored._id.toHexString(), sellerId, {
      name: "Renamed Bundle",
      slug: "renamed-bundle",
      categoryId,
      discountPrice: null,
      status: "PENDING_REVIEW",
    });

    expect(updated?.name).toBe("Pro Creator Bundle");
    const filter = products.stubs.findOneAndUpdate.mock.calls[0]?.[0];
    const update = products.stubs.findOneAndUpdate.mock.calls[0]?.[1] as {
      $set: Record<string, unknown>;
    };
    expect(filter).toEqual({
      _id: stored._id,
      sellerId: new ObjectId(sellerId),
    });
    expect(update.$set).toMatchObject({
      name: "Renamed Bundle",
      slug: "renamed-bundle",
      categoryId: new ObjectId(categoryId),
      discountPrice: null,
      status: "PENDING_REVIEW",
      updatedAt: expect.any(Date),
    });

    products.stubs.findOneAndUpdate.mockRejectedValueOnce(
      new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 }),
    );
    await expect(
      repository.updateBySellerId(stored._id.toHexString(), sellerId, {
        slug: "taken-slug",
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_SLUG_ALREADY_EXISTS",
    });
  });

  it("returns null when updating a product not owned by the seller", async () => {
    const products = fakeProducts();
    products.stubs.findOneAndUpdate.mockResolvedValue(null);
    const repository = createProductRepository({ products: () => products.collection });

    await expect(
      repository.updateBySellerId("507f1f77bcf86cd799439015", otherSellerId, { name: "Blocked" }),
    ).resolves.toBeNull();
  });

  it("archives only the owner's product without deleting the document", async () => {
    const products = fakeProducts();
    const stored = document();
    products.stubs.findOneAndUpdate.mockResolvedValue(document({ status: "ARCHIVED" }));
    const repository = createProductRepository({ products: () => products.collection });

    const archived = await repository.archiveBySellerId(stored._id.toHexString(), sellerId);

    expect(archived?.status).toBe("ARCHIVED");
    expect(products.stubs.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: stored._id,
        sellerId: new ObjectId(sellerId),
      },
      { $set: { status: "ARCHIVED", updatedAt: expect.any(Date) } },
      { returnDocument: "after" },
    );
  });

  it("counts a seller's products with an optional status filter", async () => {
    const products = fakeProducts();
    products.stubs.countDocuments.mockResolvedValue(3);
    const repository = createProductRepository({ products: () => products.collection });

    await expect(repository.countBySellerId(sellerId)).resolves.toBe(3);
    await expect(repository.countBySellerId(sellerId, "ARCHIVED")).resolves.toBe(3);

    expect(products.stubs.countDocuments).toHaveBeenNthCalledWith(1, {
      sellerId: new ObjectId(sellerId),
    });
    expect(products.stubs.countDocuments).toHaveBeenNthCalledWith(2, {
      sellerId: new ObjectId(sellerId),
      status: "ARCHIVED",
    });
  });

  it("checks slug uniqueness and excludes the current product on update", async () => {
    const products = fakeProducts();
    products.stubs.findOne.mockResolvedValue(document());
    const repository = createProductRepository({ products: () => products.collection });

    await expect(repository.slugExists("  Pro-Creator-Bundle ")).resolves.toBe(true);
    expect(products.stubs.findOne).toHaveBeenCalledWith(
      { slug: "pro-creator-bundle" },
      { projection: { _id: 1 } },
    );

    const excludeId = "507f1f77bcf86cd799439015";
    await repository.slugExists("pro-creator-bundle", excludeId);
    expect(products.stubs.findOne).toHaveBeenLastCalledWith(
      {
        slug: "pro-creator-bundle",
        _id: { $ne: new ObjectId(excludeId) },
      },
      { projection: { _id: 1 } },
    );
  });

  it("maps create duplicate-key errors to a 409 response", async () => {
    const products = fakeProducts();
    products.stubs.insertOne.mockRejectedValue(
      new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 }),
    );
    const repository = createProductRepository({ products: () => products.collection });

    await expect(repository.create(createData)).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_SLUG_ALREADY_EXISTS",
    });
  });

  it("rejects invalid ObjectIds before querying", async () => {
    const products = fakeProducts();
    const repository = createProductRepository({ products: () => products.collection });

    await expect(repository.findById("not-an-object-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    await expect(repository.findBySellerId("not-an-object-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    expect(products.stubs.findOne).not.toHaveBeenCalled();
    expect(products.stubs.find).not.toHaveBeenCalled();
  });

  it("lists and counts products by moderation status", async () => {
    const products = fakeProducts();
    const stored = document();
    products.cursor.toArray.mockResolvedValue([stored]);
    products.stubs.countDocuments.mockResolvedValue(7);
    const repository = createProductRepository({ products: () => products.collection });

    const results = await repository.findByStatus("PENDING_REVIEW", {
      skip: 10,
      limit: 5,
      sort: "newest",
    });

    expect(products.stubs.find).toHaveBeenCalledWith({ status: "PENDING_REVIEW" });
    expect(products.cursor.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(products.cursor.skip).toHaveBeenCalledWith(10);
    expect(products.cursor.limit).toHaveBeenCalledWith(5);
    expect(results).toHaveLength(1);
    await expect(repository.countByStatus("PENDING_REVIEW")).resolves.toBe(7);
    expect(products.stubs.countDocuments).toHaveBeenCalledWith({ status: "PENDING_REVIEW" });
  });

  it("reviews a product atomically only from the expected status", async () => {
    const products = fakeProducts();
    const stored = document({ status: "PUBLISHED" });
    products.stubs.findOneAndUpdate.mockResolvedValue(stored);
    const repository = createProductRepository({ products: () => products.collection });
    const reviewedAt = new Date("2026-01-03T00:00:00.000Z");
    const reviewerId = "507f1f77bcf86cd799439018";

    const updated = await repository.reviewById(stored._id.toHexString(), "PENDING_REVIEW", {
      status: "PUBLISHED",
      rejectionReason: null,
      reviewedBy: reviewerId,
      reviewedAt,
    });

    expect(updated?.status).toBe("PUBLISHED");
    expect(products.stubs.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: stored._id, status: "PENDING_REVIEW" },
      {
        $set: expect.objectContaining({
          status: "PUBLISHED",
          rejectionReason: null,
          reviewedBy: new ObjectId(reviewerId),
          reviewedAt,
        }),
      },
      { returnDocument: "after" },
    );

    products.stubs.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      repository.reviewById(stored._id.toHexString(), "PENDING_REVIEW", {
        status: "REJECTED",
        rejectionReason: "Not eligible.",
        reviewedBy: reviewerId,
        reviewedAt,
      }),
    ).resolves.toBeNull();
  });

  it("lists and counts public products with search, filters, sort, and pagination", async () => {
    const products = fakeProducts();
    const stored = document({ status: "PUBLISHED" });
    products.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<Array<Record<string, unknown>>> => [stored],
    });
    const repository = createProductRepository({ products: () => products.collection });

    const results = await repository.findPublic({
      search: "100% (bundle)",
      categoryId,
      minPrice: 10,
      maxPrice: 50,
      sort: "price-asc",
      skip: 12,
      limit: 12,
    });

    const pipeline = products.stubs.aggregate.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(Array.isArray(pipeline)).toBe(true);
    // First stage: the public match (PUBLISHED + filters + text $or).
    expect(pipeline[0]).toEqual({ $match: expect.objectContaining({
      status: "PUBLISHED",
      categoryId: new ObjectId(categoryId),
      regularPrice: { $gte: 10, $lte: 50 },
      $or: [
        { name: expect.any(RegExp) },
        { shortDescription: expect.any(RegExp) },
        { fullDescription: expect.any(RegExp) },
        { tags: expect.any(RegExp) },
        { fileType: expect.any(RegExp) },
      ],
    }) });
    const filter = (pipeline[0] as { $match: { $or: [{ name: RegExp }, { shortDescription: RegExp }, { fullDescription: RegExp }, { tags: RegExp }, { fileType: RegExp }] } }).$match;
    expect(filter.$or[0].name.source).toBe("100% \\(bundle\\)");
    expect(filter.$or[0].name.flags).toBe("i");
    expect(filter.$or[1].shortDescription.source).toBe("100% \\(bundle\\)");
    expect(filter.$or[2].fullDescription.source).toBe("100% \\(bundle\\)");
    expect(filter.$or[3].tags.source).toBe("100% \\(bundle\\)");
    expect(filter.$or[4].fileType.source).toBe("100% \\(bundle\\)");
    // Seller lookup + sellerName enrichment before sort/skip/limit.
    const lookupStages = pipeline.filter((stage) => stage.$lookup !== undefined);
    expect(lookupStages.length).toBe(1);
    expect(lookupStages[0]?.$lookup).toMatchObject({
      from: "user",
      localField: "sellerId",
      foreignField: "_id",
    });
    const addFields = pipeline.find((stage) => stage.$addFields !== undefined)?.$addFields as Record<string, unknown>;
    expect(addFields).toMatchObject({
      sellerName: { $ifNull: [{ $arrayElemAt: ["$seller.name", 0] }, null] },
    });
    expect(pipeline.find((stage) => stage.$sort !== undefined)?.$sort).toEqual({
      regularPrice: 1,
      createdAt: -1,
      _id: -1,
    });
    expect(pipeline.find((stage) => stage.$skip !== undefined)?.$skip).toBe(12);
    expect(pipeline.find((stage) => stage.$limit !== undefined)?.$limit).toBe(12);
    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe("PUBLISHED");

    products.stubs.countDocuments.mockResolvedValue(4);
    await expect(
      repository.countPublic({ categoryId, minPrice: 10, search: "  bundle  " }),
    ).resolves.toBe(4);
    expect(products.stubs.countDocuments).toHaveBeenCalledWith({
      status: "PUBLISHED",
      categoryId: new ObjectId(categoryId),
      regularPrice: { $gte: 10 },
      $or: [
        { name: expect.any(RegExp) },
        { shortDescription: expect.any(RegExp) },
        { fullDescription: expect.any(RegExp) },
        { tags: expect.any(RegExp) },
        { fileType: expect.any(RegExp) },
      ],
    });
  });

  it.each([
    ["newest", { createdAt: -1, _id: -1 }],
    ["oldest", { createdAt: 1, _id: 1 }],
    ["price-asc", { regularPrice: 1, createdAt: -1, _id: -1 }],
    ["price-desc", { regularPrice: -1, createdAt: -1, _id: -1 }],
  ] as const)("applies the public sort option %s", async (sort, expectedSort) => {
    const products = fakeProducts();
    products.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<Array<Record<string, unknown>>> => [],
    });
    const repository = createProductRepository({ products: () => products.collection });

    await repository.findPublic({ sort });

    const pipeline = products.stubs.aggregate.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(pipeline[0]).toEqual({ $match: { status: "PUBLISHED" } });
    expect(pipeline.find((stage) => stage.$sort !== undefined)?.$sort).toEqual(expectedSort);
  });

  it("sorts public products by popularity from paid completed order quantities", async () => {
    const products = fakeProducts();
    const stored = document({ status: "PUBLISHED" });
    products.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<Array<Record<string, unknown>>> => [
        { ...stored, sellerName: "Ava Seller" },
      ],
    });
    const repository = createProductRepository({ products: () => products.collection });

    const results = await repository.findPublic({ sort: "popular", skip: 3, limit: 6 });

    const pipeline = products.stubs.aggregate.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(pipeline[0]).toEqual({ $match: { status: "PUBLISHED" } });
    // Popularity lookup against the orders collection (PAID + COMPLETED).
    const salesLookup = pipeline.find(
      (stage) => stage.$lookup !== undefined && (stage.$lookup as { from?: string }).from === "orders",
    )?.$lookup as { let?: { productId?: unknown }; pipeline?: unknown[] };
    expect(salesLookup).toBeDefined();
    expect(salesLookup?.let?.productId).toBe("$_id");
    const salesStages = (salesLookup?.pipeline ?? []) as Record<string, unknown>[];
    const orderMatch = salesStages.find((stage) => stage.$match !== undefined)?.$match as Record<string, unknown>;
    expect(JSON.stringify(orderMatch)).toContain("PAID");
    expect(JSON.stringify(orderMatch)).toContain("COMPLETED");
    expect(salesStages.some((stage) => stage.$unwind !== undefined)).toBe(true);
    expect(salesStages.some((stage) => stage.$group !== undefined)).toBe(true);
    // Popularity sort happens before skip/limit, with createdAt tie-breaker.
    const sortStage = pipeline.find((stage) => stage.$sort !== undefined)?.$sort as Record<string, number>;
    expect(sortStage.totalSales).toBe(-1);
    expect(sortStage.createdAt).toBe(-1);
    expect(sortStage._id).toBe(-1);
    const skipStage = pipeline.find((stage) => stage.$skip !== undefined)?.$skip;
    const limitStage = pipeline.find((stage) => stage.$limit !== undefined)?.$limit;
    expect(skipStage).toBe(3);
    expect(limitStage).toBe(6);
    // Internal sales aggregates are projected out.
    const projectStage = pipeline.find((stage) => stage.$project !== undefined)?.$project as Record<string, number>;
    expect(projectStage.totalSales).toBe(0);
    expect(projectStage.sales).toBe(0);
    // Results map to public records without leaking totalSales and keep sellerName.
    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe("PUBLISHED");
    expect(results[0]?.sellerName).toBe("Ava Seller");
    expect(results[0]).not.toHaveProperty("totalSales");
    expect(results[0]).not.toHaveProperty("sales");
  });

  it("findPublicPage aggregates with seller lookups and faceted totals", async () => {
    const products = fakeProducts();
    const stored = document({ status: "PUBLISHED", tags: ["bundle"], fileType: "ZIP" });
    products.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<Array<Record<string, unknown>>> => [
        { items: [stored], total: [{ count: 7 }] },
      ],
    });
    const repository = createProductRepository({ products: () => products.collection });

    const result = await repository.findPublicPage({
      search: "acme",
      categoryId,
      minPrice: 5,
      maxPrice: 100,
      sort: "price-asc",
      skip: 10,
      limit: 10,
    });

    const pipeline = products.stubs.aggregate.mock.calls[0]?.[0] as unknown[];
    expect(Array.isArray(pipeline)).toBe(true);
    // First stage: base published/category/price match (no text match yet).
    expect(pipeline[0]).toMatchObject({
      status: "PUBLISHED",
      categoryId: new ObjectId(categoryId),
      regularPrice: { $gte: 5, $lte: 100 },
    });
    // Seller lookups are present before the text match.
    const stages = pipeline as Record<string, unknown>[];
    const lookupStages = stages.filter(
      (stage) => stage.$lookup !== undefined,
    );
    expect(lookupStages.length).toBe(2);
    const textMatch = stages.find(
      (stage) => stage.$match !== undefined && Array.isArray((stage.$match as { $or?: unknown }).$or),
    )?.$match as { $or: Record<string, unknown>[] };
    expect(textMatch.$or.map((branch) => Object.keys(branch)[0])).toEqual(
      expect.arrayContaining(["name", "tags", "fileType", "seller", "profile"]),
    );
    // Facet provides items + total.
    const facet = stages.find((stage) => stage.$facet !== undefined)?.$facet as {
      items: unknown[];
      total: unknown[];
    };
    expect(facet).toBeDefined();
    expect(facet.items).toEqual([{ $skip: 10 }, { $limit: 10 }]);
    expect(facet.total).toEqual([{ $count: "count" }]);

    expect(result.products).toHaveLength(1);
    expect(result.total).toBe(7);
    expect(result.products[0]?.status).toBe("PUBLISHED");
  });

  it("findPublicPage omits the text match when no search is provided", async () => {
    const products = fakeProducts();
    products.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<Array<Record<string, unknown>>> => [{ items: [], total: [{ count: 0 }] }],
    });
    const repository = createProductRepository({ products: () => products.collection });

    const result = await repository.findPublicPage({ sort: "newest", limit: 12 });

    const stages = products.stubs.aggregate.mock.calls[0]?.[0] as Record<string, unknown>[];
    // No stage should contain a text $or.
    expect(stages.some((stage) => stage.$match && (stage.$match as { $or?: unknown }).$or)).toBe(false);
    expect(result.total).toBe(0);
    expect(result.products).toEqual([]);
  });

  it("omits empty public filters and rejects invalid filters before querying", async () => {
    const products = fakeProducts();
    products.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<Array<Record<string, unknown>>> => [],
    });
    products.stubs.countDocuments.mockResolvedValue(0);
    const repository = createProductRepository({ products: () => products.collection });

    await repository.findPublic({ search: "   " });
    expect(products.stubs.aggregate).toHaveBeenCalledWith([{ $match: { status: "PUBLISHED" } }, expect.anything(), expect.anything(), expect.anything()]);
    await expect(repository.countPublic({})).resolves.toBe(0);
    expect(products.stubs.countDocuments).toHaveBeenCalledWith({ status: "PUBLISHED" });

    products.stubs.aggregate.mockClear();
    products.stubs.countDocuments.mockClear();

    await expect(repository.findPublic({ categoryId: "bad-id" })).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    await expect(
      repository.findPublic({ sort: "rating" as unknown as "newest" }),
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });
    await expect(repository.findPublic({ minPrice: -1 })).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(repository.findPublic({ minPrice: 50, maxPrice: 10 })).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(repository.countPublic({ maxPrice: Number.NaN })).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    expect(products.stubs.aggregate).not.toHaveBeenCalled();
    expect(products.stubs.countDocuments).not.toHaveBeenCalled();
  });

  it("creates indexes for slug, seller, category, status, created date, and public price sorting", async () => {
    const products = fakeProducts();
    const repository = createProductRepository({ products: () => products.collection });

    await repository.ensureIndexes();

    expect(products.stubs.createIndexes).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          key: { slug: 1 },
          name: "product_slug_unique",
          unique: true,
        }),
        expect.objectContaining({
          key: { sellerId: 1, createdAt: -1 },
          name: "product_seller_created_at",
        }),
        expect.objectContaining({
          key: { sellerId: 1, status: 1, createdAt: -1 },
          name: "product_seller_status_created_at",
        }),
        expect.objectContaining({
          key: { categoryId: 1, status: 1, createdAt: -1 },
          name: "product_category_status_created_at",
        }),
        expect.objectContaining({
          key: { status: 1, createdAt: -1 },
          name: "product_status_created_at",
        }),
        expect.objectContaining({
          key: { status: 1, regularPrice: 1, createdAt: -1 },
          name: "product_status_price_asc",
        }),
        expect.objectContaining({
          key: { status: 1, regularPrice: -1, createdAt: -1 },
          name: "product_status_price_desc",
        }),
      ]),
    );
    expect(products.stubs.createIndexes.mock.calls[0]?.[0]).not.toContainEqual(
      expect.objectContaining({ key: { categoryId: 1 } }),
    );
  });
});
