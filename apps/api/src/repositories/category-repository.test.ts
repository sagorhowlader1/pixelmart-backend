import type { CategoryCreateData } from "@pixelmart/shared";
import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import type { CategoryDocument, ProductCategoryDocument } from "../types/category-documents.js";
import { createCategoryRepository } from "./category-repository.js";

function document(overrides: Partial<CategoryDocument> = {}): CategoryDocument {
  const now = new Date("2026-01-01T00:00:00.000Z");

  return {
    _id: new ObjectId(),
    name: "Digital Art",
    nameKey: "digital art",
    slug: "digital-art",
    description: "",
    active: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeCategories() {
  const stubs = {
    createIndexes: vi.fn(async () => undefined),
    find: vi.fn((_filter?: unknown) => ({
      sort: vi.fn(() => ({
        toArray: vi.fn(async (): Promise<CategoryDocument[]> => []),
      })),
    })),
    findOne: vi.fn(
      async (_filter?: unknown, _options?: unknown): Promise<CategoryDocument | null> => null,
    ),
    insertOne: vi.fn(async (_value?: unknown): Promise<void> => undefined),
    findOneAndUpdate: vi.fn(
      async (
        _filter?: unknown,
        _update?: unknown,
        _options?: unknown,
      ): Promise<CategoryDocument | null> => null,
    ),
    countDocuments: vi.fn(async (): Promise<number> => 0),
  };

  return { collection: stubs as unknown as Collection<CategoryDocument>, stubs };
}

function fakeProducts(productCount = 0) {
  const stubs = {
    createIndexes: vi.fn(async () => undefined),
    countDocuments: vi.fn(async (): Promise<number> => productCount),
  };

  return { collection: stubs as unknown as Collection<ProductCategoryDocument>, stubs };
}

const createData: CategoryCreateData = {
  name: "Digital Art",
  description: "Assets for makers",
};

describe("category repository", () => {
  it("creates a category with normalized name key, slug, and active state", async () => {
    const categories = fakeCategories();
    const products = fakeProducts();
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => products.collection,
    });

    const result = await repository.create(createData);

    const inserted = categories.stubs.insertOne.mock.calls[0]?.[0] as CategoryDocument;
    expect(inserted.nameKey).toBe("digital art");
    expect(inserted.slug).toBe("digital-art");
    expect(inserted.active).toBe(true);
    expect(result).toMatchObject({ name: "Digital Art", slug: "digital-art", productCount: 0 });
  });

  it("maps MongoDB duplicate-key errors to a 409 response", async () => {
    const categories = fakeCategories();
    categories.stubs.insertOne.mockRejectedValue(
      new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 }),
    );
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => fakeProducts().collection,
    });

    await expect(repository.create(createData)).rejects.toMatchObject({
      statusCode: 409,
      code: "CATEGORY_ALREADY_EXISTS",
    });
  });

  it("rejects invalid ObjectIds before querying", async () => {
    const categories = fakeCategories();
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => fakeProducts().collection,
    });

    await expect(repository.findById("not-an-object-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    expect(categories.stubs.findOne).not.toHaveBeenCalled();
  });

  it("detects duplicate names and slugs case-insensitively", async () => {
    const categories = fakeCategories();
    categories.stubs.findOne.mockResolvedValue(document());
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => fakeProducts().collection,
    });

    await expect(repository.findDuplicate("  Digital Art ", "Digital-Art")).resolves.toBe(true);
    expect(categories.stubs.findOne.mock.calls[0]?.[0]).toMatchObject({
      $or: [{ nameKey: "digital art" }, { slug: "digital-art" }],
    });
  });

  it("updates categories and refreshes the derived slug", async () => {
    const categories = fakeCategories();
    const original = document();
    categories.stubs.findOneAndUpdate.mockResolvedValue(
      document({ name: "New Name", nameKey: "new name", slug: "new-name", description: "Updated" }),
    );
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => fakeProducts().collection,
    });

    const result = await repository.update(original._id.toHexString(), {
      name: "New Name",
      description: "Updated",
    });

    expect(result).toMatchObject({ name: "New Name", slug: "new-name", description: "Updated" });
    expect(categories.stubs.findOneAndUpdate.mock.calls[0]?.[1]).toMatchObject({
      $set: {
        name: "New Name",
        nameKey: "new name",
        slug: "new-name",
        description: "Updated",
      },
    });
  });

  it("refuses to deactivate a category referenced by products", async () => {
    const categories = fakeCategories();
    const products = fakeProducts(2);
    const original = document();
    categories.stubs.findOne.mockResolvedValue(original);
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => products.collection,
    });

    const error = await repository
      .deactivate(original._id.toHexString())
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ statusCode: 409, code: "CATEGORY_IN_USE" });
    expect((error as ApiError).message).toContain("2 product(s)");
    expect(categories.stubs.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("deactivates an empty category", async () => {
    const categories = fakeCategories();
    const original = document();
    categories.stubs.findOne.mockResolvedValue(original);
    categories.stubs.findOneAndUpdate.mockResolvedValue(document({ active: false }));
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => fakeProducts().collection,
    });

    const result = await repository.deactivate(original._id.toHexString());

    expect(result.active).toBe(false);
    expect(categories.stubs.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: original._id, active: true },
      { $set: { active: false, updatedAt: expect.any(Date) } },
      { returnDocument: "after" },
    );
  });

  it("creates unique and lookup indexes", async () => {
    const categories = fakeCategories();
    const products = fakeProducts();
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => products.collection,
    });

    await repository.ensureIndexes();

    expect(categories.stubs.createIndexes).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ name: "name_key_unique", unique: true }),
        expect.objectContaining({ name: "slug_unique", unique: true }),
        expect.objectContaining({ name: "active_created_at" }),
      ]),
    );
    expect(products.stubs.createIndexes).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ name: "product_category_id", sparse: true }),
      ]),
    );
  });

  it("filters inactive categories from the public list", async () => {
    const categories = fakeCategories();
    const active = document();
    categories.stubs.find.mockReturnValue({
      sort: vi.fn(() => ({
        toArray: vi.fn(async (): Promise<CategoryDocument[]> => [active]),
      })),
    });
    const repository = createCategoryRepository({
      categories: () => categories.collection,
      products: () => fakeProducts().collection,
    });

    const result = await repository.list(false);

    expect(result).toHaveLength(1);
    expect(categories.stubs.find.mock.calls[0]?.[0]).toEqual({ active: true });
  });
});
