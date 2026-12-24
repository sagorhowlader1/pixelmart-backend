import { describe, expect, it } from "vitest";

import {
  NEW_PRODUCT_STATUS,
  PRODUCT_STATUSES,
  PUBLIC_PRODUCT_SORTS,
  isProductStatus,
  isPublicProductSort,
} from "../constants/product.js";
import {
  isValidProductPricePair,
  productCreateSchema,
  productRejectSchema,
  productUpdateSchema,
  publicProductQuerySchema,
} from "./product.js";

const categoryId = "507f1f77bcf86cd799439011";

const thumbnail = {
  url: "https://i.ibb.co/example/thumb.png",
  storageKey: "imgbb-thumb-1",
  mimeType: "image/png",
  size: 1024,
  width: 800,
  height: 600,
};

const previewImage = {
  url: "https://i.ibb.co/example/preview.png",
  storageKey: "imgbb-preview-1",
  mimeType: "image/png",
  size: 2048,
};

const validProduct = {
  name: "Pro Creator Bundle",
  slug: "pro-creator-bundle",
  categoryId,
  shortDescription: "A compact description.",
  fullDescription: "A longer description of everything included in the bundle.",
  thumbnail,
  previewImages: [previewImage],
  digitalFile: {
    storageKey: "private/products/pro-creator-bundle.zip",
    originalName: "pro-creator-bundle.zip",
    mimeType: "application/zip",
    size: 10_485_760,
  },
  regularPrice: 49,
  discountPrice: 39,
  tags: ["design", "bundle"],
  fileType: "ZIP",
  fileSize: 10_485_760,
};

describe("product statuses", () => {
  it("defines the required statuses and new-product review status", () => {
    expect(PRODUCT_STATUSES).toEqual([
      "DRAFT",
      "PENDING_REVIEW",
      "PUBLISHED",
      "REJECTED",
      "ARCHIVED",
    ]);
    expect(NEW_PRODUCT_STATUS).toBe("PENDING_REVIEW");
    expect(isProductStatus("PUBLISHED")).toBe(true);
    expect(isProductStatus("published")).toBe(false);
  });
});

describe("productCreateSchema", () => {
  it("accepts valid product input and normalizes fields", () => {
    const parsed = productCreateSchema.parse({
      ...validProduct,
      name: "  Pro Creator Bundle  ",
      slug: " Pro-Creator-Bundle ",
      tags: ["  design ", "bundle"],
      previewImages: undefined,
    });

    expect(parsed.name).toBe("Pro Creator Bundle");
    expect(parsed.slug).toBe("pro-creator-bundle");
    expect(parsed.tags).toEqual(["design", "bundle"]);
    expect(parsed.previewImages).toEqual([]);
    expect(parsed.discountPrice).toBe(39);
  });

  it("allows optional discount price to be omitted, null, or blank", () => {
    const { discountPrice: _discountPrice, ...withoutDiscount } = validProduct;

    expect(productCreateSchema.parse(withoutDiscount).discountPrice).toBeUndefined();
    expect(
      productCreateSchema.parse({ ...validProduct, discountPrice: null }).discountPrice,
    ).toBeUndefined();
    expect(
      productCreateSchema.parse({ ...validProduct, discountPrice: "" }).discountPrice,
    ).toBeUndefined();
  });

  it.each([
    "name",
    "categoryId",
    "shortDescription",
    "fullDescription",
    "thumbnail",
    "digitalFile",
    "regularPrice",
    "tags",
    "fileType",
    "fileSize",
  ])("rejects missing required field: %s", (field) => {
    const input: Record<string, unknown> = { ...validProduct };
    delete input[field];

    expect(productCreateSchema.safeParse(input).success).toBe(false);
  });

  it.each([
    "not-an-object-id",
    "507f1f77bcf86cd79943901",
    "507f1f77bcf86cd7994390111",
    "507f1f77bcf86cd79943901z",
    "",
  ])("rejects invalid category ID: %j", (invalidCategoryId) => {
    expect(
      productCreateSchema.safeParse({ ...validProduct, categoryId: invalidCategoryId }).success,
    ).toBe(false);
  });

  it.each(["", "   "])("rejects empty product name: %j", (name) => {
    expect(productCreateSchema.safeParse({ ...validProduct, name }).success).toBe(false);
  });

  it("rejects invalid regular and discount prices", () => {
    for (const regularPrice of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "49"]) {
      expect(productCreateSchema.safeParse({ ...validProduct, regularPrice }).success).toBe(false);
    }

    for (const discountPrice of [0, -5, "39"]) {
      expect(productCreateSchema.safeParse({ ...validProduct, discountPrice }).success).toBe(false);
    }
  });

  it("rejects a discount price equal to or greater than the regular price", () => {
    expect(productCreateSchema.safeParse({ ...validProduct, discountPrice: 49 }).success).toBe(
      false,
    );
    expect(productCreateSchema.safeParse({ ...validProduct, discountPrice: 50 }).success).toBe(
      false,
    );
    expect(
      productCreateSchema.safeParse({ ...validProduct, regularPrice: 39, discountPrice: 49 })
        .success,
    ).toBe(false);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, "1024"])(
    "rejects invalid file size: %j",
    (fileSize) => {
      expect(productCreateSchema.safeParse({ ...validProduct, fileSize }).success).toBe(false);
    },
  );

  it("rejects empty tags or blank tag values", () => {
    expect(productCreateSchema.safeParse({ ...validProduct, tags: [] }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, tags: [""] }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, tags: ["   "] }).success).toBe(false);
  });

  it("rejects invalid preview image structures and excessive preview images", () => {
    expect(
      productCreateSchema.safeParse({ ...validProduct, previewImages: "not-an-array" }).success,
    ).toBe(false);
    expect(productCreateSchema.safeParse({ ...validProduct, previewImages: [{}] }).success).toBe(
      false,
    );
    expect(
      productCreateSchema.safeParse({
        ...validProduct,
        previewImages: [{ ...previewImage, url: "ftp://example.com/image.png" }],
      }).success,
    ).toBe(false);
    expect(
      productCreateSchema.safeParse({
        ...validProduct,
        previewImages: Array.from({ length: 11 }, () => previewImage),
      }).success,
    ).toBe(false);
  });

  it("rejects invalid thumbnail metadata", () => {
    expect(
      productCreateSchema.safeParse({ ...validProduct, thumbnail: { url: "not-a-url" } }).success,
    ).toBe(false);
    expect(
      productCreateSchema.safeParse({
        ...validProduct,
        thumbnail: { ...thumbnail, url: "javascript:alert(1)" },
      }).success,
    ).toBe(false);
    expect(
      productCreateSchema.safeParse({
        ...validProduct,
        thumbnail: { ...thumbnail, storageKey: "   " },
      }).success,
    ).toBe(false);
  });

  it("does not store a public URL in private digital file metadata", () => {
    expect(
      productCreateSchema.safeParse({
        ...validProduct,
        digitalFile: {
          ...validProduct.digitalFile,
          url: "https://example.com/public-download.zip",
        },
      }).success,
    ).toBe(false);
    expect(
      productCreateSchema.safeParse({
        ...validProduct,
        digitalFile: { ...validProduct.digitalFile, storageKey: "" },
      }).success,
    ).toBe(false);
  });

  it("rejects seller-supplied status, seller ID, rejection reason, and product ID", () => {
    for (const extra of [
      { status: "PUBLISHED" },
      { status: "PENDING_REVIEW" },
      { status: "DRAFT" },
      { sellerId: "507f1f77bcf86cd799439012" },
      { rejectionReason: "Looks fine" },
      { id: "507f1f77bcf86cd799439013" },
    ]) {
      expect(productCreateSchema.safeParse({ ...validProduct, ...extra }).success).toBe(false);
    }
  });
});

describe("productUpdateSchema", () => {
  it("accepts valid partial updates", () => {
    const nameUpdate = productUpdateSchema.parse({ name: "  Updated Bundle  " });
    expect(nameUpdate).toEqual({ name: "Updated Bundle" });

    const priceUpdate = productUpdateSchema.parse({ regularPrice: 20, discountPrice: 15 });
    expect(priceUpdate).toEqual({ regularPrice: 20, discountPrice: 15 });

    const clearDiscount = productUpdateSchema.parse({ discountPrice: null });
    expect(clearDiscount).toEqual({ discountPrice: null });

    const imageUpdate = productUpdateSchema.parse({ previewImages: [previewImage] });
    expect(imageUpdate.previewImages).toEqual([previewImage]);
  });

  it("rejects an empty update and unknown server-owned fields", () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(false);
    expect(productUpdateSchema.safeParse({ slug: "" }).success).toBe(false);

    for (const forbidden of [
      { sellerId: "507f1f77bcf86cd799439012" },
      { id: "507f1f77bcf86cd799439013" },
      { productId: "507f1f77bcf86cd799439013" },
      { status: "PUBLISHED" },
      { rejectionReason: "Rejected by seller" },
    ]) {
      expect(productUpdateSchema.safeParse(forbidden).success).toBe(false);
    }
  });

  it("applies create validation rules to partial updates", () => {
    expect(productUpdateSchema.safeParse({ name: "" }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ categoryId: "bad-id" }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ tags: [] }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ fileSize: 0 }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ thumbnail: { url: "bad" } }).success).toBe(false);
  });

  it("rejects invalid discount and regular price combinations in partial updates", () => {
    expect(productUpdateSchema.safeParse({ regularPrice: 50, discountPrice: 50 }).success).toBe(
      false,
    );
    expect(productUpdateSchema.safeParse({ regularPrice: 50, discountPrice: 60 }).success).toBe(
      false,
    );
  });

  it("detects invalid combinations when a partial price update is merged with a stored price", () => {
    const partial = productUpdateSchema.parse({ discountPrice: 120 });
    expect(partial.discountPrice).toBe(120);

    // The schema cannot know the stored regular price; services must use this helper.
    expect(isValidProductPricePair(100, partial.discountPrice)).toBe(false);
    expect(isValidProductPricePair(100, 80)).toBe(true);
    expect(isValidProductPricePair(100, null)).toBe(true);
    expect(isValidProductPricePair(0, 10)).toBe(false);
  });
});

describe("publicProductQuerySchema", () => {
  it("applies catalog defaults when the query is empty", () => {
    expect(publicProductQuerySchema.parse({})).toEqual({
      search: undefined,
      categoryId: undefined,
      minPrice: undefined,
      maxPrice: undefined,
      sort: "newest",
      page: 1,
      limit: 12,
    });
  });

  it("parses and normalizes query string values", () => {
    const parsed = publicProductQuerySchema.parse({
      search: "  creator bundle  ",
      categoryId: ` ${categoryId} `,
      minPrice: "10.5",
      maxPrice: "50",
      sort: "price-desc",
      page: "2",
      limit: "24",
    });

    expect(parsed).toEqual({
      search: "creator bundle",
      categoryId,
      minPrice: 10.5,
      maxPrice: 50,
      sort: "price-desc",
      page: 2,
      limit: 24,
    });
  });

  it("treats blank query values as omitted and accepts already-parsed numeric values", () => {
    expect(
      publicProductQuerySchema.parse({
        search: "   ",
        categoryId: "",
        minPrice: "",
        maxPrice: "  ",
        sort: "",
        page: "",
        limit: "",
      }),
    ).toEqual({
      search: undefined,
      categoryId: undefined,
      minPrice: undefined,
      maxPrice: undefined,
      sort: "newest",
      page: 1,
      limit: 12,
    });

    expect(
      publicProductQuerySchema.parse({
        minPrice: 0,
        maxPrice: 20,
        page: 3,
        limit: 5,
      }),
    ).toMatchObject({ minPrice: 0, maxPrice: 20, page: 3, limit: 5 });
  });

  it.each(PUBLIC_PRODUCT_SORTS)("accepts the public sort option %s", (sort) => {
    expect(publicProductQuerySchema.parse({ sort }).sort).toBe(sort);
    expect(isPublicProductSort(sort)).toBe(true);
  });

  it("rejects unknown or unsupported sort options", () => {
    expect(isPublicProductSort("rating")).toBe(false);
    expect(publicProductQuerySchema.safeParse({ sort: "rating" }).success).toBe(false);
    expect(isPublicProductSort("popular")).toBe(true);
  });

  it.each([
    { categoryId: "not-an-object-id" },
    { categoryId: "507f1f77bcf86cd79943901" },
    { minPrice: "-1" },
    { minPrice: "abc" },
    { minPrice: "1e3" },
    { minPrice: Number.NaN },
    { maxPrice: "Infinity" },
    { minPrice: "50", maxPrice: "10" },
    { page: "0" },
    { page: "-1" },
    { page: "1.5" },
    { page: "abc" },
    { page: 0 },
    { page: 1.5 },
    { limit: "0" },
    { limit: "101" },
    { limit: "2.5" },
    { limit: 101 },
    { search: "x".repeat(101) },
    { search: ["bundle", "templates"] },
    { categoryId: [categoryId] },
  ])("rejects invalid query parameter: %j", (query) => {
    expect(publicProductQuerySchema.safeParse(query).success).toBe(false);
  });

  it("rejects client-supplied status, seller, and unknown query parameters", () => {
    for (const extra of [
      { status: "PUBLISHED" },
      { sellerId: "507f1f77bcf86cd799439012" },
      { archived: "false" },
    ]) {
      expect(publicProductQuerySchema.safeParse(extra).success).toBe(false);
    }
  });
});

describe("productRejectSchema", () => {
  it("accepts and trims a rejection reason", () => {
    expect(productRejectSchema.parse({ reason: "  Missing license details.  " })).toEqual({
      reason: "Missing license details.",
    });
  });

  it.each(["", "   ", "x".repeat(1001)])("rejects an invalid rejection reason", (reason) => {
    expect(productRejectSchema.safeParse({ reason }).success).toBe(false);
  });

  it("rejects client-supplied reviewer fields", () => {
    expect(
      productRejectSchema.safeParse({
        reason: "Missing license details.",
        reviewerId: "507f1f77bcf86cd799439018",
      }).success,
    ).toBe(false);
  });
});
