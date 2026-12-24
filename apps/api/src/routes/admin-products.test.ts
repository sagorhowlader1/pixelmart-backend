import {
  API_ROUTES,
  type AdminProductView,
  type AuthenticatedUser,
  type CategoryView,
  type ProductStatus,
} from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import type { CategoryRepository } from "../repositories/category-repository.js";
import type {
  ProductCreateRecord,
  ProductListOptions,
  ProductRecord,
  ProductRepository,
  ProductReviewUpdateRecord,
  ProductUpdateRecord,
} from "../repositories/product-repository.js";
import {
  createAdminProductService,
  type AdminProductService,
} from "../services/admin-product-service.js";
import { createAdminProductsRouter } from "./admin-products.js";

const sellerId = "507f1f77bcf86cd799439012";
const categoryId = "507f1f77bcf86cd799439014";
const productId = "507f1f77bcf86cd799439015";
const buyerId = "507f1f77bcf86cd799439017";
const adminId = "507f1f77bcf86cd799439018";
const otherAdminId = "507f1f77bcf86cd799439019";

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

function productRecord(overrides: Partial<ProductRecord> = {}): ProductRecord {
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
      storageKey: "imgbb/thumb-1",
      mimeType: "image/png",
      size: 1024,
    },
    previewImages: [
      {
        url: "https://i.ibb.co/example/preview.png",
        storageKey: "imgbb/preview-1",
        mimeType: "image/png",
        size: 2048,
      },
    ],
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
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeRepository(initial: ProductRecord | null = productRecord()) {
  let stored = initial;
  const repository: ProductRepository = {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (_data: ProductCreateRecord) => productRecord()),
    findById: vi.fn(async (id: string) => (stored && stored.id === id ? stored : null)),
    findByIdAndSellerId: vi.fn(async (id: string, ownerId: string) =>
      stored && stored.id === id && stored.sellerId === ownerId ? stored : null,
    ),
    findBySellerId: vi.fn(async () => (stored ? [stored] : [])),
    findByStatus: vi.fn(async (status: ProductStatus, _options?: ProductListOptions) =>
      stored && stored.status === status ? [stored] : [],
    ),
    findPublic: vi.fn(async () => []),
    findPublicPage: vi.fn(async () => ({ products: [], total: 0 })),
    countPublic: vi.fn(async () => 0),
    updateBySellerId: vi.fn(async (_id: string, _ownerId: string, _data: ProductUpdateRecord) => {
      if (!stored) {
        return null;
      }
      stored = { ...stored, ..._data, updatedAt: new Date("2026-01-02T00:00:00.000Z") };
      return stored;
    }),
    reviewById: vi.fn(
      async (id: string, expectedStatus: ProductStatus, data: ProductReviewUpdateRecord) => {
        if (!stored || stored.id !== id || stored.status !== expectedStatus) {
          return null;
        }

        stored = { ...stored, ...data, updatedAt: new Date("2026-01-03T00:00:00.000Z") };
        return stored;
      },
    ),
    archiveBySellerId: vi.fn(async () => null),
    countBySellerId: vi.fn(async () => (stored ? 1 : 0)),
    countByStatus: vi.fn(async (status: ProductStatus) =>
      stored && stored.status === status ? 1 : 0,
    ),
    slugExists: vi.fn(async () => false),
  };

  return { repository, getStored: () => stored };
}

function createAdminHarness(existing: ProductRecord | null = productRecord()) {
  const fake = fakeRepository(existing);
  const categoryRepository: Pick<CategoryRepository, "findById"> = {
    findById: vi.fn(async (id: string) => (id === categoryId ? categoryView() : null)),
  };
  const findSeller = vi.fn(async (id: string) =>
    id === sellerId ? { id, name: "Ava Seller", email: "seller@example.com" } : null,
  );
  const service = createAdminProductService({
    repository: fake.repository,
    categoryRepository,
    findSeller,
  });

  return { service, repository: fake.repository, getStored: fake.getStored, findSeller };
}

function createTestApp(service: AdminProductService): express.Express {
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

  app.use(createAdminProductsRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

function productUrl(template: string, id = productId): string {
  return template.replace(":id", id);
}

function adminProductRequests(app: express.Express, id = productId) {
  return [
    () => request(app).get(API_ROUTES.ADMIN_PRODUCTS.LIST),
    () => request(app).get(productUrl(API_ROUTES.ADMIN_PRODUCTS.BY_ID, id)),
    () => request(app).post(productUrl(API_ROUTES.ADMIN_PRODUCTS.APPROVE, id)),
    () =>
      request(app)
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT, id))
        .send({ reason: "Missing license information." }),
  ];
}

describe("admin product moderation routes", () => {
  describe("authentication and authorization", () => {
    it("rejects unauthenticated requests to all admin moderation endpoints", async () => {
      const app = createTestApp(createAdminHarness().service);

      for (const sendRequest of adminProductRequests(app)) {
        const response = await sendRequest();
        expect(response.status).toBe(401);
        expect(response.body.error.code).toBe("UNAUTHENTICATED");
      }
    });

    it("blocks sellers from admin moderation endpoints", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);

      for (const sendRequest of adminProductRequests(app)) {
        const response = await sendRequest().set("x-test-role", "seller");
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("FORBIDDEN");
      }

      expect(harness.repository.findByStatus).not.toHaveBeenCalled();
      expect(harness.repository.findById).not.toHaveBeenCalled();
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });

    it("blocks buyers from admin moderation endpoints", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);

      for (const sendRequest of adminProductRequests(app)) {
        const response = await sendRequest().set("x-test-role", "buyer");
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("FORBIDDEN");
      }

      expect(harness.repository.findByStatus).not.toHaveBeenCalled();
      expect(harness.repository.findById).not.toHaveBeenCalled();
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });

    it("blocks blocked admin accounts", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);

      const response = await request(app)
        .get(API_ROUTES.ADMIN_PRODUCTS.LIST)
        .set("x-test-role", "admin")
        .set("x-test-blocked", "true");

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
      expect(harness.repository.findByStatus).not.toHaveBeenCalled();
    });
  });

  describe("list and view pending products", () => {
    it("lists pending products with pagination, seller, and category information", async () => {
      const harness = createAdminHarness();

      const response = await request(createTestApp(harness.service))
        .get(`${API_ROUTES.ADMIN_PRODUCTS.LIST}?page=1&limit=10`)
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.products).toHaveLength(1);
      expect(response.body.data.products[0]).toMatchObject({
        id: productId,
        sellerId,
        seller: { id: sellerId, name: "Ava Seller", email: "seller@example.com" },
        categoryId,
        category: { id: categoryId, name: "Design", slug: "design", active: true },
        name: "Pro Creator Bundle",
        regularPrice: 49,
        discountPrice: 39,
        status: "PENDING_REVIEW",
      });
      expect(response.body.data.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      });
      expect(JSON.stringify(response.body)).not.toContain("private/products");
      expect(harness.repository.findByStatus).toHaveBeenCalledWith("PENDING_REVIEW", {
        skip: 0,
        limit: 10,
        sort: "newest",
      });
      expect(harness.repository.countByStatus).toHaveBeenCalledWith("PENDING_REVIEW");
    });

    it("returns an empty pending list without querying relations", async () => {
      const harness = createAdminHarness(null);

      const response = await request(createTestApp(harness.service))
        .get(API_ROUTES.ADMIN_PRODUCTS.LIST)
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(response.body.data.products).toEqual([]);
      expect(response.body.data.pagination.total).toBe(0);
      expect(harness.findSeller).not.toHaveBeenCalled();
    });

    it("rejects invalid admin product pagination query parameters", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);

      for (const query of ["page=0", "page=abc", "limit=0", "limit=101", "page=1&page=2"]) {
        const response = await request(app)
          .get(`${API_ROUTES.ADMIN_PRODUCTS.LIST}?${query}`)
          .set("x-test-role", "admin");

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(harness.repository.findByStatus).not.toHaveBeenCalled();
    });

    it("returns full safe product details for admin review", async () => {
      const harness = createAdminHarness();

      const response = await request(createTestApp(harness.service))
        .get(productUrl(API_ROUTES.ADMIN_PRODUCTS.BY_ID))
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      const product = response.body.data.product as AdminProductView;
      expect(product).toMatchObject({
        id: productId,
        seller: { id: sellerId, name: "Ava Seller", email: "seller@example.com" },
        category: { id: categoryId, name: "Design", active: true },
        name: "Pro Creator Bundle",
        shortDescription: "A compact description.",
        fullDescription: "A longer description of the bundle.",
        thumbnail: { url: "https://i.ibb.co/example/thumb.png" },
        previewImages: [{ url: "https://i.ibb.co/example/preview.png" }],
        regularPrice: 49,
        discountPrice: 39,
        tags: ["bundle"],
        fileType: "ZIP",
        fileSize: 1024,
        status: "PENDING_REVIEW",
        reviewedBy: null,
        reviewedAt: null,
      });
      expect(product.digitalFile).toEqual({
        originalName: "bundle.zip",
        mimeType: "application/zip",
        size: 1024,
      });
      expect(JSON.stringify(response.body)).not.toContain("private/products");
      expect(JSON.stringify(response.body)).not.toContain("secret-bundle");
    });

    it("returns 404 when an admin views a missing product", async () => {
      const harness = createAdminHarness(null);

      const response = await request(createTestApp(harness.service))
        .get(productUrl(API_ROUTES.ADMIN_PRODUCTS.BY_ID))
        .set("x-test-role", "admin");

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
    });

    it("returns 400 for invalid product IDs on detail, approve, and reject", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);
      const invalidUrlBase = productUrl(API_ROUTES.ADMIN_PRODUCTS.BY_ID, "bad-id");

      const responses = [
        await request(app).get(invalidUrlBase).set("x-test-role", "admin"),
        await request(app)
          .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.APPROVE, "bad-id"))
          .set("x-test-role", "admin"),
        await request(app)
          .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT, "bad-id"))
          .set("x-test-role", "admin")
          .send({ reason: "Missing license information." }),
      ];

      for (const response of responses) {
        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("INVALID_ID");
      }

      expect(harness.repository.findById).not.toHaveBeenCalled();
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });
  });

  describe("approve product", () => {
    it("approves a pending product from the authenticated admin identity", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);

      const response = await request(app)
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.APPROVE))
        .set("x-test-role", "admin")
        .set("x-test-user-id", adminId)
        .send({ reviewerId: otherAdminId, status: "REJECTED" });

      expect(response.status).toBe(200);
      expect(response.body.data.product).toMatchObject({
        id: productId,
        status: "PUBLISHED",
        rejectionReason: null,
        reviewedBy: adminId,
      });
      expect(response.body.data.product.reviewedAt).toEqual(expect.any(String));
      expect(harness.repository.reviewById).toHaveBeenCalledWith(
        productId,
        "PENDING_REVIEW",
        expect.objectContaining({
          status: "PUBLISHED",
          rejectionReason: null,
          reviewedBy: adminId,
          reviewedAt: expect.any(Date),
        }),
      );
      expect(harness.getStored()?.status).toBe("PUBLISHED");
      expect(harness.getStored()?.reviewedBy).toBe(adminId);
      expect(JSON.stringify(response.body)).not.toContain("private/products");
    });

    it("clears a previous rejection reason when approving", async () => {
      const harness = createAdminHarness(
        productRecord({
          status: "PENDING_REVIEW",
          rejectionReason: "Old reason from resubmission",
        }),
      );

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.APPROVE))
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(response.body.data.product.rejectionReason).toBeNull();
      expect(harness.getStored()?.rejectionReason).toBeNull();
    });

    it.each([
      ["PUBLISHED", "PRODUCT_NOT_PENDING_REVIEW"],
      ["REJECTED", "PRODUCT_NOT_PENDING_REVIEW"],
      ["DRAFT", "PRODUCT_NOT_PENDING_REVIEW"],
      ["ARCHIVED", "PRODUCT_ARCHIVED"],
    ] as const)("rejects approving a %s product", async (status, code) => {
      const harness = createAdminHarness(productRecord({ status }));

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.APPROVE))
        .set("x-test-role", "admin");

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(code);
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });

    it("returns 409 if the product changes status before the atomic review update", async () => {
      const harness = createAdminHarness();
      vi.mocked(harness.repository.reviewById).mockResolvedValueOnce(null);

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.APPROVE))
        .set("x-test-role", "admin");

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("PRODUCT_NOT_PENDING_REVIEW");
    });
  });

  describe("reject product", () => {
    it("rejects a pending product with a validated and trimmed reason", async () => {
      const harness = createAdminHarness();

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT))
        .set("x-test-role", "admin")
        .set("x-test-user-id", adminId)
        .send({ reason: "  Missing license information.  " });

      expect(response.status).toBe(200);
      expect(response.body.data.product).toMatchObject({
        id: productId,
        status: "REJECTED",
        rejectionReason: "Missing license information.",
        reviewedBy: adminId,
      });
      expect(harness.repository.reviewById).toHaveBeenCalledWith(
        productId,
        "PENDING_REVIEW",
        expect.objectContaining({
          status: "REJECTED",
          rejectionReason: "Missing license information.",
          reviewedBy: adminId,
          reviewedAt: expect.any(Date),
        }),
      );
      expect(JSON.stringify(response.body)).not.toContain("private/products");
    });

    it("rejects a rejection without a reason", async () => {
      const harness = createAdminHarness();
      const app = createTestApp(harness.service);

      for (const body of [{}, { reason: "" }, { reason: "   " }]) {
        const response = await request(app)
          .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT))
          .set("x-test-role", "admin")
          .send(body);

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
      }

      expect(harness.repository.findById).not.toHaveBeenCalled();
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });

    it("rejects an overly long rejection reason", async () => {
      const harness = createAdminHarness();

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT))
        .set("x-test-role", "admin")
        .send({ reason: "x".repeat(1001) });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });

    it("rejects client-supplied reviewer identity fields", async () => {
      const harness = createAdminHarness();

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT))
        .set("x-test-role", "admin")
        .send({ reason: "Missing license information.", reviewerId: otherAdminId });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });

    it.each([
      ["PUBLISHED", "PRODUCT_NOT_PENDING_REVIEW"],
      ["REJECTED", "PRODUCT_NOT_PENDING_REVIEW"],
      ["DRAFT", "PRODUCT_NOT_PENDING_REVIEW"],
      ["ARCHIVED", "PRODUCT_ARCHIVED"],
    ] as const)("rejects rejecting a %s product", async (status, code) => {
      const harness = createAdminHarness(productRecord({ status }));

      const response = await request(createTestApp(harness.service))
        .post(productUrl(API_ROUTES.ADMIN_PRODUCTS.REJECT))
        .set("x-test-role", "admin")
        .send({ reason: "Missing license information." });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(code);
      expect(harness.repository.reviewById).not.toHaveBeenCalled();
    });
  });
});
