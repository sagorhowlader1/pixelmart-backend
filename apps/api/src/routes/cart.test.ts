import {
  API_ROUTES,
  type AuthenticatedUser,
  type CartView,
  type ProductStatus,
} from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import type { CartItemRecord, CartRepository } from "../repositories/cart-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import { createCartService, type CartService } from "../services/cart-service.js";
import { createCartRouter } from "./cart.js";

const sellerId = "507f1f77bcf86cd799439012";
const categoryId = "507f1f77bcf86cd799439014";
const productId = "507f1f77bcf86cd799439015";
const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const adminId = "507f1f77bcf86cd799439019";

function cartRecord(overrides: Partial<CartItemRecord> = {}): CartItemRecord {
  return {
    id: "507f1f77bcf86cd799439020",
    buyerId,
    productId,
    quantity: 2,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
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
      storageKey: "thumb-private-key",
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
    status: "PUBLISHED" as ProductStatus,
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeCartRepository(overrides: Partial<CartRepository> = {}): CartRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    findByBuyerId: vi.fn(async () => [cartRecord()]),
    findItem: vi.fn(async () => cartRecord()),
    addItem: vi.fn(async () => cartRecord()),
    setItemQuantity: vi.fn(async () => cartRecord({ quantity: 3 })),
    removeItem: vi.fn(async () => true),
    clear: vi.fn(async () => 1),
    ...overrides,
  };
}

function fakeProductRepository(
  products: Record<string, ProductRecord | null> = { [productId]: productRecord() },
): Pick<ProductRepository, "findById"> & { findById: ReturnType<typeof vi.fn> } {
  return {
    findById: vi.fn(async (id: string) => products[id] ?? null),
  };
}

function createTestApp(service: CartService): express.Express {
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

  app.use(createCartRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

function createDefaultApp(
  options: {
    cartRepository?: CartRepository;
    productRepository?: Pick<ProductRepository, "findById">;
  } = {},
) {
  const cartRepository = options.cartRepository ?? fakeCartRepository();
  const productRepository = options.productRepository ?? fakeProductRepository();
  const service = createCartService({ cartRepository, productRepository });
  return { app: createTestApp(service), cartRepository, productRepository };
}

describe("cart routes", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const { app } = createDefaultApp();
    const response = await request(app).get(API_ROUTES.CART.BASE);

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: "UNAUTHENTICATED" },
    });
  });

  it("rejects non-buyer roles and blocked buyers with 403", async () => {
    const { app, cartRepository } = createDefaultApp();

    const seller = await request(app).get(API_ROUTES.CART.BASE).set("x-test-role", "seller");
    const admin = await request(app)
      .post(API_ROUTES.CART.ITEMS)
      .set("x-test-role", "admin")
      .send({ productId, quantity: 1 });
    const blocked = await request(app)
      .get(API_ROUTES.CART.BASE)
      .set("x-test-role", "buyer")
      .set("x-test-blocked", "true");

    expect(seller.status).toBe(403);
    expect(seller.body.error.code).toBe("FORBIDDEN");
    expect(admin.status).toBe(403);
    expect(admin.body.error.code).toBe("FORBIDDEN");
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("ACCOUNT_BLOCKED");
    expect(cartRepository.findByBuyerId).not.toHaveBeenCalled();
    expect(cartRepository.addItem).not.toHaveBeenCalled();
  });

  it("returns the buyer's cart on GET", async () => {
    const { app, cartRepository } = createDefaultApp();

    const response = await request(app).get(API_ROUTES.CART.BASE).set("x-test-role", "buyer");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: {
        cart: {
          items: [
            {
              productId,
              quantity: 2,
              available: true,
              product: {
                id: productId,
                name: "Pro Creator Bundle",
                slug: "pro-creator-bundle",
                thumbnail: { url: "https://i.ibb.co/example/thumb.png" },
                regularPrice: 49,
                discountPrice: 39,
                fileType: "ZIP",
              },
              unitPrice: 39,
              lineTotal: 78,
              addedAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-02T00:00:00.000Z",
            },
          ],
          itemCount: 2,
          subtotal: 98,
          discount: 20,
          total: 78,
          currency: "BDT",
          hasUnavailableItems: false,
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      },
    });
    expect(cartRepository.findByBuyerId).toHaveBeenCalledWith(buyerId);
    expect(JSON.stringify(response.body)).not.toContain("thumb-private-key");
    expect(JSON.stringify(response.body)).not.toContain("private/products");
  });

  it("derives the buyer from the token and ignores body buyerId", async () => {
    const { app, cartRepository } = createDefaultApp();

    const response = await request(app)
      .post(API_ROUTES.CART.ITEMS)
      .set("x-test-role", "buyer")
      .send({ productId, quantity: 3, buyerId: otherBuyerId });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(cartRepository.addItem).not.toHaveBeenCalled();
  });

  it("adds a published product and returns 201 with the cart", async () => {
    const { app, cartRepository } = createDefaultApp();

    const response = await request(app)
      .post(API_ROUTES.CART.ITEMS)
      .set("x-test-role", "buyer")
      .send({ productId, quantity: 3 });

    expect(response.status).toBe(201);
    expect(cartRepository.addItem).toHaveBeenCalledWith(buyerId, productId, 3, 99);
    expect(response.body.success).toBe(true);
    expect(response.body.data.cart.items).toHaveLength(1);
  });

  it("defaults add quantity to one when omitted", async () => {
    const { app, cartRepository } = createDefaultApp();

    const response = await request(app)
      .post(API_ROUTES.CART.ITEMS)
      .set("x-test-role", "buyer")
      .send({ productId });

    expect(response.status).toBe(201);
    expect(cartRepository.addItem).toHaveBeenCalledWith(buyerId, productId, 1, 99);
  });

  it("rejects invalid add bodies and client-supplied price fields", async () => {
    const { app, cartRepository } = createDefaultApp();

    for (const body of [
      {},
      { productId: "bad-id", quantity: 1 },
      { productId, quantity: 0 },
      { productId, quantity: 100 },
      { productId, quantity: 1.5 },
      { productId, quantity: "1" },
      { productId, quantity: 0, price: 0 },
      { productId, total: 1 },
      { productId, subtotal: 1 },
      { productId, unitPrice: 0 },
    ]) {
      const response = await request(app)
        .post(API_ROUTES.CART.ITEMS)
        .set("x-test-role", "buyer")
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }

    expect(cartRepository.addItem).not.toHaveBeenCalled();
  });

  it("rejects unpublished or missing products with 404 on add", async () => {
    const { app, cartRepository } = createDefaultApp({
      productRepository: fakeProductRepository({ [productId]: productRecord({ status: "DRAFT" }) }),
    });

    const response = await request(app)
      .post(API_ROUTES.CART.ITEMS)
      .set("x-test-role", "buyer")
      .send({ productId, quantity: 1 });

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: "PRODUCT_NOT_FOUND",
      message: "This product is unavailable or does not exist.",
    });
    expect(cartRepository.addItem).not.toHaveBeenCalled();
  });

  it("updates quantity on PATCH and rejects invalid IDs and bodies", async () => {
    const { app, cartRepository } = createDefaultApp();

    const ok = await request(app)
      .patch(`/api/cart/items/${productId}`)
      .set("x-test-role", "buyer")
      .send({ quantity: 3 });
    expect(ok.status).toBe(200);
    expect(cartRepository.setItemQuantity).toHaveBeenCalledWith(buyerId, productId, 3);

    const badId = await request(app)
      .patch("/api/cart/items/not-an-object-id")
      .set("x-test-role", "buyer")
      .send({ quantity: 3 });
    expect(badId.status).toBe(400);

    for (const body of [
      {},
      { quantity: 0 },
      { quantity: 100 },
      { quantity: 2, buyerId: otherBuyerId },
    ]) {
      const response = await request(app)
        .patch(`/api/cart/items/${productId}`)
        .set("x-test-role", "buyer")
        .send(body);
      expect(response.status).toBe(400);
    }
  });

  it("returns 404 when updating an item not in the cart", async () => {
    const { app } = createDefaultApp({
      cartRepository: fakeCartRepository({ findItem: vi.fn(async () => null) }),
    });

    const response = await request(app)
      .patch(`/api/cart/items/${productId}`)
      .set("x-test-role", "buyer")
      .send({ quantity: 2 });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("CART_ITEM_NOT_FOUND");
  });

  it("returns 409 when updating an item whose product became unavailable", async () => {
    const { app } = createDefaultApp({
      productRepository: fakeProductRepository({
        [productId]: productRecord({ status: "ARCHIVED" }),
      }),
    });

    const response = await request(app)
      .patch(`/api/cart/items/${productId}`)
      .set("x-test-role", "buyer")
      .send({ quantity: 2 });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({
      code: "PRODUCT_UNAVAILABLE",
      message: "This product is no longer available.",
    });
  });

  it("removes an item on DELETE and returns 404 when absent", async () => {
    const { app, cartRepository } = createDefaultApp({
      cartRepository: fakeCartRepository({
        removeItem: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
        findByBuyerId: vi.fn(async () => []),
      }),
    });

    const ok = await request(app)
      .delete(`/api/cart/items/${productId}`)
      .set("x-test-role", "buyer");
    expect(ok.status).toBe(200);
    expect(cartRepository.removeItem).toHaveBeenCalledWith(buyerId, productId);
    expect(ok.body.data.cart).toEqual({
      items: [],
      itemCount: 0,
      subtotal: 0,
      discount: 0,
      total: 0,
      currency: "BDT",
      hasUnavailableItems: false,
      updatedAt: null,
    });

    const missing = await request(app)
      .delete(`/api/cart/items/${productId}`)
      .set("x-test-role", "buyer");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("CART_ITEM_NOT_FOUND");

    const badId = await request(app)
      .delete("/api/cart/items/not-an-object-id")
      .set("x-test-role", "buyer");
    expect(badId.status).toBe(400);
  });

  it("clears the buyer's cart on DELETE /api/cart", async () => {
    const { app, cartRepository } = createDefaultApp();

    const response = await request(app).delete(API_ROUTES.CART.BASE).set("x-test-role", "buyer");

    expect(response.status).toBe(200);
    expect(cartRepository.clear).toHaveBeenCalledWith(buyerId);
    const cart = response.body.data.cart as CartView;
    expect(cart.items).toEqual([]);
    expect(cart.itemCount).toBe(0);
  });

  it("never leaks storage keys when an item is unavailable", async () => {
    const { app } = createDefaultApp({
      productRepository: fakeProductRepository({
        [productId]: productRecord({ status: "ARCHIVED", name: "Hidden archived product" }),
      }),
    });

    const response = await request(app).get(API_ROUTES.CART.BASE).set("x-test-role", "buyer");

    expect(response.status).toBe(200);
    expect(response.body.data.cart.hasUnavailableItems).toBe(true);
    expect(response.body.data.cart.items[0]).toMatchObject({
      productId,
      available: false,
      product: null,
      unitPrice: null,
      lineTotal: null,
    });
    expect(JSON.stringify(response.body)).not.toContain("Hidden archived product");
    expect(JSON.stringify(response.body)).not.toContain("thumb-private-key");
  });
});
