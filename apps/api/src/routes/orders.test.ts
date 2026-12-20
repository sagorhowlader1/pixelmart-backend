import { API_ROUTES, type AuthenticatedUser, type ProductStatus } from "@pixelmart/shared";
import express from "express";
import { MongoServerError } from "mongodb";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import type { CartItemRecord, CartRepository } from "../repositories/cart-repository.js";
import type {
  OrderCreateRecord,
  OrderRecord,
  OrderRepository,
} from "../repositories/order-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import { createOrderService, type OrderService } from "../services/order-service.js";
import { createOrdersRouter } from "./orders.js";

const sellerId = "507f1f77bcf86cd799439012";
const categoryId = "507f1f77bcf86cd799439014";
const productId = "507f1f77bcf86cd799439015";
const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const adminId = "507f1f77bcf86cd799439019";
const IDEMPOTENCY_KEY = "3f8a1c2e-1234-4abc-9def-0123456789ab";

function cartRecord(overrides: Partial<CartItemRecord> = {}): CartItemRecord {
  return {
    id: "507f1f77bcf86cd799439021",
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

function fakeOrderRepository(): OrderRepository & { records: OrderRecord[] } {
  const records: OrderRecord[] = [];
  let sequence = 0;

  const repository: OrderRepository = {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (data: OrderCreateRecord) => {
      if (
        data.idempotencyKeyHash !== null &&
        records.some(
          (record) =>
            record.buyerId === data.buyerId &&
            record.idempotencyKeyHash === data.idempotencyKeyHash,
        )
      ) {
        throw new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 });
      }

      sequence += 1;
      const now = new Date("2026-01-03T00:00:00.000Z");
      const record: OrderRecord = {
        id: `507f1f77bcf86cd7994390${30 + sequence}`,
        buyerId: data.buyerId,
        items: data.items.map((item) => ({ ...item, thumbnail: { ...item.thumbnail } })),
        itemCount: data.itemCount,
        subtotal: data.subtotal,
        discount: data.discount,
        total: data.total,
        currency: data.currency ?? "BDT",
        orderStatus: data.orderStatus,
        paymentStatus: data.paymentStatus,
        idempotencyKeyHash: data.idempotencyKeyHash,
        createdAt: now,
        updatedAt: now,
      };
      records.push(record);
      return record;
    }),
    findById: vi.fn(async (id: string) => records.find((r) => r.id === id) ?? null),
    findByIdempotencyKey: vi.fn(
      async (ownerId: string, hash: string) =>
        records.find((r) => r.buyerId === ownerId && r.idempotencyKeyHash === hash) ?? null,
    ),
    findByBuyerId: vi.fn(async (ownerId: string, options?: { skip?: number; limit?: number }) => {
      const mine = records.filter((r) => r.buyerId === ownerId).reverse();
      return mine.slice(options?.skip ?? 0, (options?.skip ?? 0) + (options?.limit ?? 12));
    }),
    countByBuyerId: vi.fn(
      async (ownerId: string) => records.filter((r) => r.buyerId === ownerId).length,
    ),
    findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
    markPaidIfPayable: vi.fn(async () => null),
    markPaymentFailedIfPayable: vi.fn(async () => null),
  };

  return Object.assign(repository, { records });
}

function fakeCartRepository(items: CartItemRecord[] = [cartRecord()]): CartRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    findByBuyerId: vi.fn(async () => items),
    findItem: vi.fn(async () => items[0] ?? null),
    addItem: vi.fn(async () => cartRecord()),
    setItemQuantity: vi.fn(async () => cartRecord()),
    removeItem: vi.fn(async () => true),
    clear: vi.fn(async () => items.length),
  };
}

function fakeProductRepository(
  products: Record<string, ProductRecord | null> = { [productId]: productRecord() },
): Pick<ProductRepository, "findById"> {
  return {
    findById: vi.fn(async (id: string) => products[id] ?? null),
  };
}

function createTestApp(service: OrderService): express.Express {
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

  app.use(createOrdersRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

function createDefaultApp(
  options: {
    cartRepository?: CartRepository;
    productRepository?: Pick<ProductRepository, "findById">;
    orderRepository?: OrderRepository;
  } = {},
) {
  const orderRepository = options.orderRepository ?? fakeOrderRepository();
  const cartRepository = options.cartRepository ?? fakeCartRepository();
  const productRepository = options.productRepository ?? fakeProductRepository();
  const service = createOrderService({ orderRepository, cartRepository, productRepository });
  return { app: createTestApp(service), orderRepository, cartRepository, productRepository };
}

function checkoutRequest(app: express.Express, key: string | null = IDEMPOTENCY_KEY) {
  let req = request(app).post(API_ROUTES.ORDERS.CHECKOUT).set("x-test-role", "buyer");
  if (key !== null) {
    req = req.set("Idempotency-Key", key);
  }
  return req.send({});
}

describe("order routes", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const { app } = createDefaultApp();

    const checkout = await request(app)
      .post(API_ROUTES.ORDERS.CHECKOUT)
      .set("Idempotency-Key", IDEMPOTENCY_KEY)
      .send({});
    const list = await request(app).get(API_ROUTES.ORDERS.BASE);
    const detail = await request(app).get(
      API_ROUTES.ORDERS.BY_ID.replace(":id", "507f1f77bcf86cd799439099"),
    );

    expect(checkout.status).toBe(401);
    expect(list.status).toBe(401);
    expect(detail.status).toBe(401);
  });

  it("rejects seller and admin accounts with 403", async () => {
    const { app } = createDefaultApp();

    for (const role of ["seller", "admin"] as const) {
      const checkout = await request(app)
        .post(API_ROUTES.ORDERS.CHECKOUT)
        .set("x-test-role", role)
        .set("Idempotency-Key", IDEMPOTENCY_KEY)
        .send({});
      const list = await request(app).get(API_ROUTES.ORDERS.BASE).set("x-test-role", role);

      expect(checkout.status).toBe(403);
      expect(list.status).toBe(403);
    }
  });

  it("checks out with 201, returns safe order data, and clears the cart", async () => {
    const { app, cartRepository } = createDefaultApp();

    const response = await checkoutRequest(app);

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    const order = response.body.data.order;
    expect(order).toMatchObject({
      itemCount: 2,
      subtotal: 98,
      discount: 20,
      total: 78,
      orderStatus: "PENDING_PAYMENT",
      paymentStatus: "UNPAID",
    });
    expect(order.items[0]).toMatchObject({ productId, unitPrice: 39, lineTotal: 78 });
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain("storageKey");
    expect(serialized).not.toContain("secret-bundle.zip");
    expect(serialized).not.toContain("idempotencyKeyHash");
    expect(serialized).not.toContain(buyerId);
    expect(cartRepository.clear).toHaveBeenCalledWith(buyerId);
  });

  it("returns 200 with the same order when the same idempotency key is retried", async () => {
    const { app, orderRepository } = createDefaultApp();

    const first = await checkoutRequest(app);
    const second = await checkoutRequest(app);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.data.order.id).toBe(first.body.data.order.id);
    expect((orderRepository as OrderRepository & { records: OrderRecord[] }).records).toHaveLength(
      1,
    );
  });

  it("requires a valid Idempotency-Key header", async () => {
    const { app, orderRepository } = createDefaultApp();

    const missing = await checkoutRequest(app, null);
    const short = await checkoutRequest(app, "short");

    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("VALIDATION_ERROR");
    expect(short.status).toBe(400);
    expect(orderRepository.create).not.toHaveBeenCalled();
  });

  it("rejects client-supplied totals and buyer identity in the body", async () => {
    const { app, orderRepository } = createDefaultApp();

    const withTotal = await request(app)
      .post(API_ROUTES.ORDERS.CHECKOUT)
      .set("x-test-role", "buyer")
      .set("Idempotency-Key", IDEMPOTENCY_KEY)
      .send({ total: 0 });
    const withBuyer = await request(app)
      .post(API_ROUTES.ORDERS.CHECKOUT)
      .set("x-test-role", "buyer")
      .set("Idempotency-Key", IDEMPOTENCY_KEY)
      .send({ buyerId: otherBuyerId });

    expect(withTotal.status).toBe(400);
    expect(withBuyer.status).toBe(400);
    expect(orderRepository.create).not.toHaveBeenCalled();
  });

  it("rejects checkout for an empty cart", async () => {
    const { app } = createDefaultApp({ cartRepository: fakeCartRepository([]) });

    const response = await checkoutRequest(app);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("EMPTY_CART");
  });

  it("rejects checkout when a cart product is unavailable and keeps the cart", async () => {
    const cartRepository = fakeCartRepository();
    const { app } = createDefaultApp({
      cartRepository,
      productRepository: fakeProductRepository({
        [productId]: productRecord({ status: "PENDING_REVIEW" as ProductStatus }),
      }),
    });

    const response = await checkoutRequest(app);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PRODUCT_UNAVAILABLE");
    expect(cartRepository.clear).not.toHaveBeenCalled();
  });

  it("lists the buyer's orders with validated pagination", async () => {
    const { app } = createDefaultApp();
    await checkoutRequest(app, IDEMPOTENCY_KEY);
    await checkoutRequest(app, "another-valid-key-2222");

    const firstPage = await request(app)
      .get(`${API_ROUTES.ORDERS.BASE}?page=1&limit=1`)
      .set("x-test-role", "buyer");

    expect(firstPage.status).toBe(200);
    expect(firstPage.body.data.orders).toHaveLength(1);
    expect(firstPage.body.data).toMatchObject({ total: 2, page: 1, limit: 1, totalPages: 2 });

    const invalid = await request(app)
      .get(`${API_ROUTES.ORDERS.BASE}?page=0`)
      .set("x-test-role", "buyer");
    expect(invalid.status).toBe(400);

    const unknownKey = await request(app)
      .get(`${API_ROUTES.ORDERS.BASE}?buyerId=${otherBuyerId}`)
      .set("x-test-role", "buyer");
    expect(unknownKey.status).toBe(400);
  });

  it("returns order details only to the owning buyer", async () => {
    const { app } = createDefaultApp();
    const created = await checkoutRequest(app);
    const orderId = created.body.data.order.id as string;
    const path = API_ROUTES.ORDERS.BY_ID.replace(":id", orderId);

    const own = await request(app).get(path).set("x-test-role", "buyer");
    expect(own.status).toBe(200);
    expect(own.body.data.order.id).toBe(orderId);

    const other = await request(app)
      .get(path)
      .set("x-test-role", "buyer")
      .set("x-test-user-id", otherBuyerId);
    expect(other.status).toBe(404);
    expect(other.body.error.code).toBe("ORDER_NOT_FOUND");
  });

  it("validates order ids on the detail endpoint", async () => {
    const { app } = createDefaultApp();

    const invalid = await request(app)
      .get(API_ROUTES.ORDERS.BY_ID.replace(":id", "not-an-id"))
      .set("x-test-role", "buyer");
    expect(invalid.status).toBe(400);

    const missing = await request(app)
      .get(API_ROUTES.ORDERS.BY_ID.replace(":id", "507f1f77bcf86cd799439099"))
      .set("x-test-role", "buyer");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("ORDER_NOT_FOUND");
  });
});
