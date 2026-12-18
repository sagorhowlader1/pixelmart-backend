import {
  categorySlugSchema,
  toCategoryNameKey,
  toCategorySlug,
  type CategoryCreateData,
  type CategoryUpdateData,
  type CategoryView,
} from "@pixelmart/shared";
import { MongoServerError, ObjectId, type Collection, type Filter } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { CategoryDocument, ProductCategoryDocument } from "../types/category-documents.js";

const CATEGORY_COLLECTION = "categories";
const PRODUCT_COLLECTION = "products";

export interface CategoryRepositoryDependencies {
  /** Lazy accessors keep collection lookup out of module import time. */
  categories?: () => Collection<CategoryDocument>;
  products?: () => Collection<ProductCategoryDocument>;
}

export interface CategoryRepository {
  ensureIndexes(): Promise<void>;
  list(includeInactive: boolean): Promise<CategoryView[]>;
  findById(id: string): Promise<CategoryView | null>;
  findDuplicate(name: string, slug: string, excludeId?: string): Promise<boolean>;
  create(data: CategoryCreateData): Promise<CategoryView>;
  update(id: string, data: CategoryUpdateData): Promise<CategoryView>;
  deactivate(id: string): Promise<CategoryView>;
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
  throw new ApiError(500, "INVALID_CATEGORY", "Stored category data is invalid.");
}

function categoryView(document: CategoryDocument | null, productCount: number): CategoryView {
  if (
    !document ||
    typeof document.name !== "string" ||
    typeof document.slug !== "string" ||
    typeof document.active !== "boolean" ||
    !(document.createdAt instanceof Date) ||
    !(document.updatedAt instanceof Date)
  ) {
    invalidStoredDocument();
  }

  return {
    id: document._id.toHexString(),
    name: document.name,
    slug: document.slug,
    description: document.description ?? "",
    active: document.active,
    productCount,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  };
}

function assertValidSlug(slug: string): string {
  const parsed = categorySlugSchema.safeParse(slug);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Add a URL-safe slug using lowercase letters, numbers, and hyphens.",
    );
  }

  return parsed.data;
}

function createSlug(data: CategoryCreateData): string {
  return assertValidSlug(data.slug ?? toCategorySlug(data.name));
}

function updateSlug(data: CategoryUpdateData): string | undefined {
  if (data.slug !== undefined) {
    return assertValidSlug(data.slug);
  }

  if (data.name !== undefined) {
    return assertValidSlug(toCategorySlug(data.name));
  }

  return undefined;
}

function productReferenceFilter(document: CategoryDocument): Filter<ProductCategoryDocument> {
  const id = document._id.toHexString();
  const stringReferences = [...new Set([id, document.slug, document.name.toLowerCase()])];

  return {
    $or: [
      { categoryId: document._id },
      { categoryId: id },
      { category: { $in: stringReferences } },
      { categorySlug: document.slug },
      { categoryName: document.name },
    ],
  };
}

export function createCategoryRepository(
  dependencies: CategoryRepositoryDependencies = {},
): CategoryRepository {
  const categories =
    dependencies.categories ?? (() => getCollection<CategoryDocument>(CATEGORY_COLLECTION));
  const products =
    dependencies.products ?? (() => getCollection<ProductCategoryDocument>(PRODUCT_COLLECTION));

  async function countProducts(document: CategoryDocument): Promise<number> {
    return products().countDocuments(productReferenceFilter(document));
  }

  return {
    async ensureIndexes(): Promise<void> {
      await categories().createIndexes([
        { key: { nameKey: 1 }, name: "name_key_unique", unique: true },
        { key: { slug: 1 }, name: "slug_unique", unique: true },
        { key: { active: 1, createdAt: -1 }, name: "active_created_at" },
      ]);

      // Sparse indexes avoid imposing a product schema while still protecting
      // categories that existing or future product documents reference.
      await products().createIndexes([
        { key: { categoryId: 1 }, name: "product_category_id", sparse: true },
        { key: { category: 1 }, name: "product_category_ref", sparse: true },
      ]);
    },

    async list(includeInactive: boolean): Promise<CategoryView[]> {
      const filter: Filter<CategoryDocument> = includeInactive ? {} : { active: true };
      const documents = await categories().find(filter).sort({ nameKey: 1, slug: 1 }).toArray();

      return Promise.all(
        documents.map(async (document) => categoryView(document, await countProducts(document))),
      );
    },

    async findById(id: string): Promise<CategoryView | null> {
      const document = await categories().findOne({ _id: toObjectId(id, "Category ID") });
      return document ? categoryView(document, await countProducts(document)) : null;
    },

    async findDuplicate(name: string, slug: string, excludeId?: string): Promise<boolean> {
      const clauses: Filter<CategoryDocument>[] = [
        { nameKey: toCategoryNameKey(name) },
        { slug: assertValidSlug(slug) },
      ];
      const filter: Filter<CategoryDocument> = excludeId
        ? { _id: { $ne: toObjectId(excludeId, "Category ID") }, $or: clauses }
        : { $or: clauses };

      return (await categories().findOne(filter, { projection: { _id: 1 } })) !== null;
    },

    async create(data: CategoryCreateData): Promise<CategoryView> {
      const now = new Date();
      const document: CategoryDocument = {
        _id: new ObjectId(),
        name: data.name,
        nameKey: toCategoryNameKey(data.name),
        slug: createSlug(data),
        description: data.description ?? "",
        active: true,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await categories().insertOne(document);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new ApiError(
            409,
            "CATEGORY_ALREADY_EXISTS",
            "A category with this name or slug already exists.",
          );
        }

        throw error;
      }

      return categoryView(document, 0);
    },

    async update(id: string, data: CategoryUpdateData): Promise<CategoryView> {
      const set: {
        name?: string;
        nameKey?: string;
        slug?: string;
        description?: string;
        active?: boolean;
        updatedAt: Date;
      } = { updatedAt: new Date() };
      const slug = updateSlug(data);

      if (data.name !== undefined) {
        set.name = data.name;
        set.nameKey = toCategoryNameKey(data.name);
      }

      if (slug !== undefined) {
        set.slug = slug;
      }

      if (data.description !== undefined) {
        set.description = data.description;
      }

      if (data.active !== undefined) {
        set.active = data.active;
      }

      const document = await categories().findOneAndUpdate(
        { _id: toObjectId(id, "Category ID") },
        { $set: set },
        { returnDocument: "after" },
      );

      if (!document) {
        throw new ApiError(404, "CATEGORY_NOT_FOUND", "Category not found.");
      }

      return categoryView(document, await countProducts(document));
    },

    async deactivate(id: string): Promise<CategoryView> {
      const objectId = toObjectId(id, "Category ID");
      const existing = await categories().findOne({ _id: objectId });

      if (!existing) {
        throw new ApiError(404, "CATEGORY_NOT_FOUND", "Category not found.");
      }

      const productCount = await countProducts(existing);
      if (productCount > 0) {
        throw new ApiError(
          409,
          "CATEGORY_IN_USE",
          `This category is referenced by ${productCount} product(s) and cannot be deactivated.`,
        );
      }

      const updated = await categories().findOneAndUpdate(
        { _id: objectId, active: true },
        { $set: { active: false, updatedAt: new Date() } },
        { returnDocument: "after" },
      );

      return categoryView(updated ?? existing, 0);
    },
  };
}

export const categoryRepository = createCategoryRepository();
