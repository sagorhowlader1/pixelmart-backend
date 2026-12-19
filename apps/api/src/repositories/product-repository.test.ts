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

  it("creates indexes for slug, seller, category, status, and created date", async () => {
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
      ]),
    );
    expect(products.stubs.createIndexes.mock.calls[0]?.[0]).not.toContainEqual(
      expect.objectContaining({ key: { categoryId: 1 } }),
    );
  });
});
