import {
  API_ROUTES,
  type AuthenticatedUser,
  type CategoryView,
  type ProductStatus,
  type ProductView,
  type PublicProductSummary,
} from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import type { CategoryRepository } from "../repositories/category-repository.js";
import type {
  ProductCreateRecord,
  ProductListOptions,
  ProductRecord,
  ProductRepository,
  ProductUpdateRecord,
  PublicProductListOptions,
} from "../repositories/product-repository.js";
import { createProductService, type ProductService } from "../services/product-service.js";
import { createProductsRouter } from "./products.js";

const sellerId = "507f1f77bcf86cd799439012";
const otherSellerId = "507f1f77bcf86cd799439013";
const categoryId = "507f1f77bcf86cd799439014";
const productId = "507f1f77bcf86cd799439015";
const buyerId = "507f1f77bcf86cd799439017";
const adminId = "507f1f77bcf86cd799439018";

function categoryView(overrides: Partial<CategoryView> = {}): CategoryView {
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

function productView(overrides: Partial<ProductView> = {}): ProductView {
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
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function publicProductSummary(overrides: Partial<PublicProductSummary> = {}): PublicProductSummary {
  return {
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
    ...overrides,
  };
}

function productRecord(overrides: Partial<ProductRecord> = {}): ProductRecord {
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
    status: "PENDING_REVIEW",
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

function serviceStub(overrides: Partial<ProductService> = {}): ProductService {
  return {
    create: vi.fn(async () => productView()),
    getById: vi.fn(async () => productView()),
    list: vi.fn(async () => ({
      products: [productView()],
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    })),
    listPublic: vi.fn(async () => ({
      products: [publicProductSummary()],
      total: 1,
      page: 1,
      limit: 12,
      totalPages: 1,
    })),
    update: vi.fn(async () => productView({ name: "Updated Bundle" })),
    archive: vi.fn(async () => productView({ status: "ARCHIVED" })),
    ...overrides,
  };
}

/**
 * Real product service wired to in-memory repository/category doubles so route tests can
 * exercise service-owned behavior such as status resets, ownership, and merged price checks.
 */
function realServiceHarness(
  options: {
    category?: CategoryView | null;
    existing?: ProductRecord | null;
  } = {},
) {
  let stored: ProductRecord | null = options.existing ?? null;
  const updatedAt = new Date("2026-01-02T00:00:00.000Z");

  const repository: ProductRepository = {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (data: ProductCreateRecord) => {
      const created = productRecord({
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
      });
      stored = created;
      return created;
    }),
    findById: vi.fn(async (id: string) => (stored && stored.id === id ? stored : null)),
    findByIdAndSellerId: vi.fn(async (id: string, ownerId: string) =>
      stored && stored.id === id && stored.sellerId === ownerId ? stored : null,
    ),
    findBySellerId: vi.fn(async (ownerId: string, listOptions: ProductListOptions = {}) => {
      if (!stored || stored.sellerId !== ownerId) {
        return [];
      }
      if (listOptions.status !== undefined && stored.status !== listOptions.status) {
        return [];
      }

      return [stored];
    }),
    findByStatus: vi.fn(async (status: ProductStatus, listOptions: ProductListOptions = {}) => {
      if (!stored || stored.status !== status) {
        return [];
      }
      if (listOptions.status !== undefined && stored.status !== listOptions.status) {
        return [];
      }

      return [stored];
    }),
    findPublic: vi.fn(async (listOptions: PublicProductListOptions = {}) => {
      if (!stored || stored.status !== "PUBLISHED") {
        return [];
      }
      if (listOptions.categoryId !== undefined && stored.categoryId !== listOptions.categoryId) {
        return [];
      }
      if (listOptions.minPrice !== undefined && stored.regularPrice < listOptions.minPrice) {
        return [];
      }
      if (listOptions.maxPrice !== undefined && stored.regularPrice > listOptions.maxPrice) {
        return [];
      }
      const search = listOptions.search?.trim().toLowerCase();
      if (
        search &&
        ![stored.name, stored.shortDescription, stored.fullDescription].some((value) =>
          value.toLowerCase().includes(search),
        )
      ) {
        return [];
      }

      return [stored];
    }),
    countPublic: vi.fn(async () => (stored && stored.status === "PUBLISHED" ? 1 : 0)),
    findPublicPage: vi.fn(async (listOptions: PublicProductListOptions = {}) => {
      if (!stored || stored.status !== "PUBLISHED") {
        return { products: [], total: 0 };
      }
      if (listOptions.categoryId !== undefined && stored.categoryId !== listOptions.categoryId) {
        return { products: [], total: 0 };
      }
      if (listOptions.minPrice !== undefined && stored.regularPrice < listOptions.minPrice) {
        return { products: [], total: 0 };
      }
      if (listOptions.maxPrice !== undefined && stored.regularPrice > listOptions.maxPrice) {
        return { products: [], total: 0 };
      }
      const search = listOptions.search?.trim().toLowerCase();
      if (
        search &&
        ![stored.name, stored.shortDescription, stored.fullDescription, ...stored.tags, stored.fileType].some(
          (value) => value.toLowerCase().includes(search),
        )
      ) {
        return { products: [], total: 0 };
      }
      return { products: [stored], total: 1 };
    }),
    updateBySellerId: vi.fn(async (id: string, ownerId: string, data: ProductUpdateRecord) => {
      if (!stored || stored.id !== id || stored.sellerId !== ownerId) {
        return null;
      }

      stored = { ...stored, ...data, updatedAt } as ProductRecord;
      return stored;
    }),
    reviewById: vi.fn(
      async (
        id: string,
        expectedStatus: ProductStatus,
        data: {
          status: ProductStatus;
          rejectionReason: string | null;
          reviewedBy: string;
          reviewedAt: Date;
        },
      ) => {
        if (!stored || stored.id !== id || stored.status !== expectedStatus) {
          return null;
        }

        stored = { ...stored, ...data, updatedAt } as ProductRecord;
        return stored;
      },
    ),
    archiveBySellerId: vi.fn(async (id: string, ownerId: string) => {
      if (!stored || stored.id !== id || stored.sellerId !== ownerId) {
        return null;
      }

      stored = { ...stored, status: "ARCHIVED", updatedAt };
      return stored;
    }),
    countBySellerId: vi.fn(async (ownerId: string, status?: ProductStatus) => {
      if (!stored || stored.sellerId !== ownerId) {
        return 0;
      }
      if (status !== undefined && stored.status !== status) {
        return 0;
      }

      return 1;
    }),
    countByStatus: vi.fn(async (status: ProductStatus) => {
      if (!stored || stored.status !== status) {
        return 0;
      }

      return 1;
    }),
    slugExists: vi.fn(async (slug: string, excludeId?: string) => {
      if (!stored || stored.slug !== slug.trim().toLowerCase()) {
        return false;
      }

      return excludeId === undefined || stored.id !== excludeId;
    }),
  };

  const category = options.category === undefined ? categoryView() : options.category;
  const categoryRepository: Pick<CategoryRepository, "findById"> = {
    findById: vi.fn(async (id: string) => (category && category.id === id ? category : null)),
  };

  return {
    service: createProductService({ repository, categoryRepository }),
    repository,
    categoryRepository,
    getStored: () => stored,
  };
}

function createTestApp(service: ProductService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "seller" || role === "buyer" || role === "admin") {
      const defaultId = role === "seller" ? sellerId : role === "buyer" ? buyerId : adminId;
      const user: AuthenticatedUser = {
        id: req.header("x-test-user-id") ?? defaultId,
        name: "Test User",
        email: `${role}@example.com`,
        role,
        blocked: req.header("x-test-blocked") === "true",
      };
      req.authUser = user;
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(createProductsRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

const validCreateBody = {
  name: "Pro Creator Bundle",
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

const productByIdUrl = API_ROUTES.PRODUCTS.MINE_BY_ID.replace(":id", productId);

function sellerProductRequests(app: express.Express) {
  return [
    () => request(app).post(API_ROUTES.PRODUCTS.CREATE).send(validCreateBody),
    () => request(app).get(API_ROUTES.PRODUCTS.MINE),
    () => request(app).get(productByIdUrl),
    () => request(app).patch(productByIdUrl).send({ name: "Updated Bundle" }),
    () => request(app).delete(productByIdUrl),
  ];
}

describe("product routes", () => {
  describe("authentication and authorization", () => {
    it("requires authentication for seller product endpoints", async () => {
      const app = createTestApp(serviceStub());

      for (const sendRequest of sellerProductRequests(app)) {
        const response = await sendRequest();
        expect(response.status).toBe(401);
        expect(response.body.error.code).toBe("UNAUTHENTICATED");
      }
    });

    it("blocks buyers from creating, listing, reading, updating, and archiving products", async () => {
      const service = serviceStub();
      const app = createTestApp(service);

      for (const sendRequest of sellerProductRequests(app)) {
        const response = await sendRequest().set("x-test-role", "buyer");
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("FORBIDDEN");
      }

      expect(service.create).not.toHaveBeenCalled();
      expect(service.list).not.toHaveBeenCalled();
      expect(service.getById).not.toHaveBeenCalled();
      expect(service.update).not.toHaveBeenCalled();
      expect(service.archive).not.toHaveBeenCalled();
    });

    it("does not automatically grant admins seller access", async () => {
      const service = serviceStub();
      const app = createTestApp(service);

      const response = await request(app).get(API_ROUTES.PRODUCTS.MINE).set("x-test-role", "admin");

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
      expect(service.list).not.toHaveBeenCalled();
    });

    it("blocks blocked sellers from product endpoints", async () => {
      const service = serviceStub();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.PRODUCTS.MINE)
        .set("x-test-role", "seller")
        .set("x-test-blocked", "true");

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
      expect(service.list).not.toHaveBeenCalled();
    });
  });

  describe("public catalog", () => {
    const publicListUrl = API_ROUTES.PRODUCTS.LIST;

    it("lists only published products publicly with safe fields and pagination metadata", async () => {
      const harness = realServiceHarness({
        existing: productRecord({
          status: "PUBLISHED",
          createdAt: new Date("2026-01-05T00:00:00.000Z"),
        }),
      });

      const response = await request(createTestApp(harness.service)).get(
        `${publicListUrl}?search=%20%20bundle%20%20&categoryId=${categoryId}&minPrice=10&maxPrice=50&sort=price-asc&page=1&limit=12`,
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual({
        products: [publicProductSummary({ createdAt: "2026-01-05T00:00:00.000Z" })],
        total: 1,
        page: 1,
        limit: 12,
        totalPages: 1,
      });
      expect(harness.repository.findPublicPage).toHaveBeenCalledWith({
        search: "bundle",
        categoryId,
        minPrice: 10,
        maxPrice: 50,
        sort: "price-asc",
        skip: 0,
        limit: 12,
      });
      expect(harness.repository.findPublic).not.toHaveBeenCalled();
      expect(harness.repository.countPublic).not.toHaveBeenCalled();

      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain(sellerId);
      expect(serialized).not.toContain("private/products");
      expect(serialized).not.toContain("secret-bundle");
      expect(serialized).not.toContain("thumb-1");
      expect(serialized).not.toContain("storageKey");
      expect(serialized).not.toContain("digitalFile");
      expect(response.body.data.products[0]).not.toHaveProperty("sellerId");
      expect(response.body.data.products[0]).not.toHaveProperty("digitalFile");
      expect(response.body.data.products[0]).not.toHaveProperty("status");
    });

    it.each(["DRAFT", "PENDING_REVIEW", "REJECTED", "ARCHIVED"] as const)(
      "hides %s products from the public catalog",
      async (status) => {
        const harness = realServiceHarness({ existing: productRecord({ status }) });

        const response = await request(createTestApp(harness.service)).get(publicListUrl);

        expect(response.status).toBe(200);
        expect(response.body.data).toEqual({
          products: [],
          total: 0,
          page: 1,
          limit: 12,
          totalPages: 0,
        });
      },
    );

    it("does not require authentication and applies default query values", async () => {
      const service = serviceStub();

      const response = await request(createTestApp(service)).get(publicListUrl);

      expect(response.status).toBe(200);
      expect(service.listPublic).toHaveBeenCalledWith(
        expect.objectContaining({ sort: "newest", page: 1, limit: 12 }),
      );
    });

    it("accepts the popular sort and passes it to the service", async () => {
      const service = serviceStub();

      const response = await request(createTestApp(service)).get(`${publicListUrl}?sort=popular&limit=6`);

      expect(response.status).toBe(200);
      expect(service.listPublic).toHaveBeenCalledWith(
        expect.objectContaining({ sort: "popular", limit: 6, page: 1 }),
      );
    });

    it("validates public query parameters and rejects privileged filters", async () => {
      const service = serviceStub();
      const app = createTestApp(service);
      const invalidQueries = [
        "page=0",
        "page=abc",
        "page=1.5",
        "page=1&page=2",
        "limit=0",
        "limit=101",
        "categoryId=bad-id",
        "minPrice=-1",
        "minPrice=abc",
        "maxPrice=Infinity",
        "minPrice=50&maxPrice=10",
        `search=${"x".repeat(101)}`,
        "search=a&search=b",
        "status=PUBLISHED",
        `sellerId=${sellerId}`,
      ];

      for (const query of invalidQueries) {
        const response = await request(app).get(`${publicListUrl}?${query}`);

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(service.listPublic).not.toHaveBeenCalled();
    });
  });

  describe("create product", () => {
    it("creates a product for the authenticated seller and returns 201 with PENDING_REVIEW", async () => {
      const harness = realServiceHarness();

      const response = await request(createTestApp(harness.service))
        .post(API_ROUTES.PRODUCTS.CREATE)
        .set("x-test-role", "seller")
        .send(validCreateBody);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.product).toMatchObject({
        id: productId,
        sellerId,
        categoryId,
        slug: "pro-creator-bundle",
        status: "PENDING_REVIEW",
        rejectionReason: null,
      });
      expect(response.body.data.product.digitalFile).toEqual({
        originalName: "bundle.zip",
        mimeType: "application/zip",
        size: 1024,
      });
      expect(JSON.stringify(response.body)).not.toContain("private/products");
      expect(harness.categoryRepository.findById).toHaveBeenCalledWith(categoryId);
      expect(harness.repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          sellerId,
          categoryId,
          status: "PENDING_REVIEW",
          rejectionReason: null,
        }),
      );
    });

    it("rejects invalid create request bodies", async () => {
      const service = serviceStub();

      const response = await request(createTestApp(service))
        .post(API_ROUTES.PRODUCTS.CREATE)
        .set("x-test-role", "seller")
        .send({ name: "Only a name" });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(service.create).not.toHaveBeenCalled();
    });

    it("rejects client-supplied sellerId, status, and rejectionReason", async () => {
      const service = serviceStub();
      const app = createTestApp(service);
      const forbiddenFields = [
        { sellerId: otherSellerId },
        { status: "PUBLISHED" },
        { rejectionReason: "Self-approved" },
      ];

      for (const extra of forbiddenFields) {
        const response = await request(app)
          .post(API_ROUTES.PRODUCTS.CREATE)
          .set("x-test-role", "seller")
          .send({ ...validCreateBody, ...extra });

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(service.create).not.toHaveBeenCalled();
    });

    it("rejects an inactive category", async () => {
      const harness = realServiceHarness({
        category: categoryView({ active: false }),
      });

      const response = await request(createTestApp(harness.service))
        .post(API_ROUTES.PRODUCTS.CREATE)
        .set("x-test-role", "seller")
        .send(validCreateBody);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("CATEGORY_INACTIVE");
      expect(harness.repository.create).not.toHaveBeenCalled();
    });

    it("rejects duplicate product slugs", async () => {
      const harness = realServiceHarness({
        existing: productRecord({ sellerId: otherSellerId }),
      });

      const response = await request(createTestApp(harness.service))
        .post(API_ROUTES.PRODUCTS.CREATE)
        .set("x-test-role", "seller")
        .send(validCreateBody);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("PRODUCT_SLUG_ALREADY_EXISTS");
      expect(harness.repository.create).not.toHaveBeenCalled();
    });
  });

  describe("list and read products", () => {
    it("lists only the authenticated seller's products with pagination and filters", async () => {
      const service = serviceStub({
        list: vi.fn(async () => ({
          products: [productView({ status: "PUBLISHED" })],
          pagination: {
            page: 2,
            limit: 5,
            total: 11,
            totalPages: 3,
            hasNextPage: true,
            hasPreviousPage: true,
          },
        })),
      });

      const response = await request(createTestApp(service))
        .get(
          `${API_ROUTES.PRODUCTS.MINE}?page=2&limit=5&status=PUBLISHED&sort=oldest&sellerId=${otherSellerId}`,
        )
        .set("x-test-role", "seller");

      expect(response.status).toBe(200);
      expect(response.body.data.products).toHaveLength(1);
      expect(response.body.data.products[0].status).toBe("PUBLISHED");
      expect(response.body.data.pagination).toEqual({
        page: 2,
        limit: 5,
        total: 11,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
      });
      expect(service.list).toHaveBeenCalledWith(
        expect.objectContaining({ id: sellerId, role: "seller" }),
        {
          page: 2,
          limit: 5,
          status: "PUBLISHED",
          sort: "oldest",
        },
      );
      const listQuery = vi.mocked(service.list).mock.calls[0]?.[1];
      expect(listQuery).not.toHaveProperty("sellerId");
    });

    it("filters list results by status", async () => {
      const service = serviceStub();

      const response = await request(createTestApp(service))
        .get(`${API_ROUTES.PRODUCTS.MINE}?status=REJECTED`)
        .set("x-test-role", "seller");

      expect(response.status).toBe(200);
      expect(service.list).toHaveBeenCalledWith(expect.objectContaining({ id: sellerId }), {
        status: "REJECTED",
      });
    });

    it("rejects invalid pagination query parameters", async () => {
      const service = serviceStub();
      const app = createTestApp(service);
      const invalidQueries = [
        "page=0",
        "page=abc",
        "page=1.5",
        "limit=0",
        "limit=101",
        "limit=abc",
        "page=1&page=2",
      ];

      for (const query of invalidQueries) {
        const response = await request(app)
          .get(`${API_ROUTES.PRODUCTS.MINE}?${query}`)
          .set("x-test-role", "seller");

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(service.list).not.toHaveBeenCalled();
    });

    it("rejects invalid status and sort filters", async () => {
      const service = serviceStub();
      const app = createTestApp(service);

      for (const query of ["status=UNKNOWN", "status=PUBLISHED&status=DRAFT", "sort=price"]) {
        const response = await request(app)
          .get(`${API_ROUTES.PRODUCTS.MINE}?${query}`)
          .set("x-test-role", "seller");

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(service.list).not.toHaveBeenCalled();
    });

    it("returns one of the authenticated seller's products", async () => {
      const service = serviceStub();

      const response = await request(createTestApp(service))
        .get(productByIdUrl)
        .set("x-test-role", "seller");

      expect(response.status).toBe(200);
      expect(response.body.data.product.id).toBe(productId);
      expect(service.getById).toHaveBeenCalledWith(
        expect.objectContaining({ id: sellerId, role: "seller" }),
        productId,
      );
    });

    it("does not read another seller's product", async () => {
      const harness = realServiceHarness({ existing: productRecord() });

      const response = await request(createTestApp(harness.service))
        .get(productByIdUrl)
        .set("x-test-role", "seller")
        .set("x-test-user-id", otherSellerId);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
      expect(harness.repository.findByIdAndSellerId).toHaveBeenCalledWith(productId, otherSellerId);
    });

    it("rejects invalid product IDs on read, update, and archive", async () => {
      const harness = realServiceHarness({ existing: productRecord() });
      const app = createTestApp(harness.service);
      const invalidUrl = API_ROUTES.PRODUCTS.MINE_BY_ID.replace(":id", "bad-id");

      const responses = [
        await request(app).get(invalidUrl).set("x-test-role", "seller"),
        await request(app)
          .patch(invalidUrl)
          .set("x-test-role", "seller")
          .send({ name: "Updated Bundle" }),
        await request(app).delete(invalidUrl).set("x-test-role", "seller"),
      ];

      for (const response of responses) {
        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("INVALID_ID");
      }

      expect(harness.repository.findByIdAndSellerId).not.toHaveBeenCalled();
      expect(harness.repository.updateBySellerId).not.toHaveBeenCalled();
      expect(harness.repository.archiveBySellerId).not.toHaveBeenCalled();
    });
  });

  describe("update product", () => {
    it("updates the seller's own product and resets reviewed status to PENDING_REVIEW", async () => {
      const harness = realServiceHarness({
        existing: productRecord({
          status: "PUBLISHED",
          rejectionReason: null,
        }),
      });

      const response = await request(createTestApp(harness.service))
        .patch(productByIdUrl)
        .set("x-test-role", "seller")
        .send({ name: "Updated Bundle" });

      expect(response.status).toBe(200);
      expect(response.body.data.product).toMatchObject({
        id: productId,
        sellerId,
        name: "Updated Bundle",
        slug: "updated-bundle",
        status: "PENDING_REVIEW",
        rejectionReason: null,
      });
      expect(JSON.stringify(response.body)).not.toContain("private/products");
      expect(harness.repository.updateBySellerId).toHaveBeenCalledWith(
        productId,
        sellerId,
        expect.objectContaining({
          name: "Updated Bundle",
          slug: "updated-bundle",
          status: "PENDING_REVIEW",
          rejectionReason: null,
        }),
      );
    });

    it("rejects invalid update bodies", async () => {
      const service = serviceStub();

      const response = await request(createTestApp(service))
        .patch(productByIdUrl)
        .set("x-test-role", "seller")
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(service.update).not.toHaveBeenCalled();
    });

    it("rejects client attempts to change sellerId, status, or rejectionReason", async () => {
      const service = serviceStub();
      const app = createTestApp(service);
      const forbiddenUpdates = [
        { sellerId: otherSellerId },
        { status: "PUBLISHED" },
        { rejectionReason: "Approved by seller" },
      ];

      for (const update of forbiddenUpdates) {
        const response = await request(app)
          .patch(productByIdUrl)
          .set("x-test-role", "seller")
          .send({ name: "Updated Bundle", ...update });

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(service.update).not.toHaveBeenCalled();
    });

    it("rejects a partial price update that becomes invalid after merging stored prices", async () => {
      const harness = realServiceHarness({
        existing: productRecord({
          regularPrice: 100,
          discountPrice: 80,
          status: "PUBLISHED",
        }),
      });

      const response = await request(createTestApp(harness.service))
        .patch(productByIdUrl)
        .set("x-test-role", "seller")
        .send({ regularPrice: 50 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(harness.repository.updateBySellerId).not.toHaveBeenCalled();
    });

    it("does not modify another seller's product", async () => {
      const harness = realServiceHarness({
        existing: productRecord({ status: "PUBLISHED" }),
      });

      const response = await request(createTestApp(harness.service))
        .patch(productByIdUrl)
        .set("x-test-role", "seller")
        .set("x-test-user-id", otherSellerId)
        .send({ name: "Hijacked" });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
      expect(harness.repository.updateBySellerId).not.toHaveBeenCalled();
    });

    it("surfaces an already archived product conflict on update", async () => {
      const harness = realServiceHarness({
        existing: productRecord({ status: "ARCHIVED" }),
      });

      const response = await request(createTestApp(harness.service))
        .patch(productByIdUrl)
        .set("x-test-role", "seller")
        .send({ name: "Cannot Change" });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("PRODUCT_ARCHIVED");
      expect(harness.repository.updateBySellerId).not.toHaveBeenCalled();
    });
  });

  describe("archive product", () => {
    it("soft archives the seller's own product via ARCHIVED status", async () => {
      const harness = realServiceHarness({
        existing: productRecord({ status: "PUBLISHED" }),
      });

      const response = await request(createTestApp(harness.service))
        .delete(productByIdUrl)
        .set("x-test-role", "seller");

      expect(response.status).toBe(200);
      expect(response.body.data.product).toMatchObject({
        id: productId,
        sellerId,
        status: "ARCHIVED",
      });
      expect(JSON.stringify(response.body)).not.toContain("private/products");
      expect(harness.repository.archiveBySellerId).toHaveBeenCalledWith(productId, sellerId);
      expect(harness.repository.updateBySellerId).not.toHaveBeenCalled();
      expect(harness.getStored()?.status).toBe("ARCHIVED");
    });

    it("does not archive another seller's product", async () => {
      const harness = realServiceHarness({
        existing: productRecord({ status: "PUBLISHED" }),
      });

      const response = await request(createTestApp(harness.service))
        .delete(productByIdUrl)
        .set("x-test-role", "seller")
        .set("x-test-user-id", otherSellerId);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
      expect(harness.repository.archiveBySellerId).not.toHaveBeenCalled();
      expect(harness.getStored()?.status).toBe("PUBLISHED");
    });

    it("returns the existing conflict response for already archived products", async () => {
      const harness = realServiceHarness({
        existing: productRecord({ status: "ARCHIVED" }),
      });

      const response = await request(createTestApp(harness.service))
        .delete(productByIdUrl)
        .set("x-test-role", "seller");

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("PRODUCT_ALREADY_ARCHIVED");
      expect(harness.repository.archiveBySellerId).not.toHaveBeenCalled();
    });
  });

  it("returns service errors consistently", async () => {
    const service = serviceStub({
      create: vi.fn(async () => {
        throw new ApiError(409, "PRODUCT_SLUG_ALREADY_EXISTS", "Duplicate slug.");
      }),
    });

    const response = await request(createTestApp(service))
      .post(API_ROUTES.PRODUCTS.CREATE)
      .set("x-test-role", "seller")
      .send(validCreateBody);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: "PRODUCT_SLUG_ALREADY_EXISTS",
        message: "Duplicate slug.",
      },
    });
  });
});
