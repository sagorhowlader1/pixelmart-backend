import { type AuthenticatedUser, type ProductStatus } from "@pixelmart/shared";
import { MongoServerError } from "mongodb";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import type { CartItemRecord, CartRepository } from "../repositories/cart-repository.js";
import type {
  OrderCreateRecord,
  OrderRecord,
  OrderRepository,
} from "../repositories/order-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import type { OrderServiceDependencies } from "./order-service.js";

const sellerId = "507f1f77bcf86cd799439012";
const categoryId = "507f1f77bcf86cd799439014";
const productId = "507f1f77bcf86cd799439015";
const otherProductId = "507f1f77bcf86cd799439016";
const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const adminId = "507f1f77bcf86cd799439019";
const buyerOrderId = "507f1f77bcf86cd799439020";
const IDEMPOTENCY_KEY = "3f8a1c2e-1234-4abc-9def-0123456789ab";

function buyer(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: buyerId,
    name: "Buyer",
    email: "buyer@example.com",
    role: "buyer",
    blocked: false,
    ...overrides,
  };
}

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

interface FakeOrderStore {
  records: OrderRecord[];
  nextId: number;
}

function fakeOrderRepository(store: FakeOrderStore): OrderRepository {
  const toRecord = (data: OrderCreateRecord): OrderRecord => {
    store.nextId += 1;
    const now = new Date("2026-01-03T00:00:00.000Z");

    return {
      id: `507f1f77bcf86cd7994390${30 + store.nextId}`,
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
  };

  return {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (data: OrderCreateRecord) => {
      if (
        data.idempotencyKeyHash !== null &&
        store.records.some(
          (record) =>
            record.buyerId === data.buyerId &&
            record.idempotencyKeyHash === data.idempotencyKeyHash,
        )
      ) {
        throw new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 });
      }

      const record = toRecord(data);
      store.records.push(record);
      return record;
    }),
    findById: vi.fn(async (id: string) => store.records.find((r) => r.id === id) ?? null),
    findByIdempotencyKey: vi.fn(
      async (ownerId: string, hash: string) =>
        store.records.find((r) => r.buyerId === ownerId && r.idempotencyKeyHash === hash) ?? null,
    ),
    findByBuyerId: vi.fn(async (ownerId: string, options?: { skip?: number; limit?: number }) => {
      const mine = store.records.filter((r) => r.buyerId === ownerId).reverse();
      return mine.slice(options?.skip ?? 0, (options?.skip ?? 0) + (options?.limit ?? 12));
    }),
    countByBuyerId: vi.fn(
      async (ownerId: string) => store.records.filter((r) => r.buyerId === ownerId).length,
    ),
    findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
    markPaidIfPayable: vi.fn(async () => null),
    markPaymentFailedIfPayable: vi.fn(async () => null),
  };
}

function fakeDependencies(
  overrides: Partial<OrderServiceDependencies> = {},
): OrderServiceDependencies & {
  orderRepository: OrderRepository;
  cartRepository: CartRepository;
  store: FakeOrderStore;
  products: Map<string, ProductRecord>;
} {
  const store: FakeOrderStore = { records: [], nextId: 0 };
  const products = new Map<string, ProductRecord>([[productId, productRecord()]]);
  const orderRepository = fakeOrderRepository(store);
  const cartRepository: CartRepository = {
    ensureIndexes: vi.fn(async () => undefined),
    findByBuyerId: vi.fn(async () => [cartRecord()]),
    findItem: vi.fn(async () => cartRecord()),
    addItem: vi.fn(async () => cartRecord()),
    setItemQuantity: vi.fn(async () => cartRecord()),
    removeItem: vi.fn(async () => true),
    clear: vi.fn(async () => 1),
  };
  const productRepository: Pick<ProductRepository, "findById"> = {
    findById: vi.fn(async (id: string) => products.get(id) ?? null),
  };

  return {
    orderRepository,
    cartRepository,
    productRepository,
    store,
    products,
    ...overrides,
  } as OrderServiceDependencies & {
    orderRepository: OrderRepository;
    cartRepository: CartRepository;
    store: FakeOrderStore;
    products: Map<string, ProductRecord>;
  };
}

describe("order service checkout", () => {
  it("creates an unpaid order with purchase-time snapshots and server-side totals, then clears the cart", async () => {
    const deps = fakeDependencies();
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    const outcome = await service.checkout(buyer(), IDEMPOTENCY_KEY);

    expect(outcome.created).toBe(true);
    expect(outcome.order.orderStatus).toBe("PENDING_PAYMENT");
    expect(outcome.order.paymentStatus).toBe("UNPAID");
    expect(outcome.order.subtotal).toBe(98);
    expect(outcome.order.discount).toBe(20);
    expect(outcome.order.total).toBe(78);
    expect(outcome.order.itemCount).toBe(2);
    expect(outcome.order.items).toHaveLength(1);
    expect(outcome.order.items[0]).toMatchObject({
      productId,
      name: "Pro Creator Bundle",
      regularPrice: 49,
      discountPrice: 39,
      unitPrice: 39,
      lineTotal: 78,
    });
    // Private storage keys are stripped from the snapshot.
    expect(outcome.order.items[0]?.thumbnail).toEqual({
      url: "https://i.ibb.co/example/thumb.png",
    });
    expect(JSON.stringify(outcome.order)).not.toContain("storageKey");
    expect(JSON.stringify(outcome.order)).not.toContain("secret-bundle.zip");
    expect(JSON.stringify(outcome.order)).not.toContain(buyerId);
    expect(deps.cartRepository.clear).toHaveBeenCalledWith(buyerId);
    expect(deps.store.records).toHaveLength(1);
  });

  it("preserves the snapshot when the product changes after checkout", async () => {
    const deps = fakeDependencies();
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);
    const { order } = await service.checkout(buyer(), IDEMPOTENCY_KEY);

    const stored = deps.products.get(productId)!;
    stored.name = "Renamed Bundle";
    stored.regularPrice = 999;
    stored.discountPrice = 888;

    const fetched = await service.getOrder(buyer(), order.id);
    expect(fetched.items[0]?.name).toBe("Pro Creator Bundle");
    expect(fetched.items[0]?.regularPrice).toBe(49);
    expect(fetched.total).toBe(78);
  });

  it("returns the existing order for a repeated idempotency key without creating a duplicate", async () => {
    const deps = fakeDependencies();
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    const first = await service.checkout(buyer(), IDEMPOTENCY_KEY);
    const second = await service.checkout(buyer(), IDEMPOTENCY_KEY);

    expect(second.created).toBe(false);
    expect(second.order.id).toBe(first.order.id);
    expect(deps.orderRepository.create).toHaveBeenCalledTimes(1);
    expect(deps.store.records).toHaveLength(1);
  });

  it("recovers from a duplicate-key race by returning the winning order", async () => {
    const existing: OrderRecord = {
      id: buyerOrderId,
      buyerId,
      items: [
        {
          productId,
          name: "Pro Creator Bundle",
          slug: "pro-creator-bundle",
          thumbnail: { url: "https://example.com/thumb.png" },
          fileType: "ZIP",
          quantity: 2,
          regularPrice: 49,
          discountPrice: 39,
          unitPrice: 39,
          lineTotal: 78,
        },
      ],
      itemCount: 2,
      subtotal: 98,
      discount: 20,
      total: 78,
      currency: "BDT",
      orderStatus: "PENDING_PAYMENT",
      paymentStatus: "UNPAID",
      idempotencyKeyHash: "hash",
      createdAt: new Date("2026-01-03T00:00:00.000Z"),
      updatedAt: new Date("2026-01-03T00:00:00.000Z"),
    };
    let lookups = 0;
    const deps = fakeDependencies({
      orderRepository: {
        ensureIndexes: vi.fn(async () => undefined),
        create: vi.fn(async () => {
          throw new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 });
        }),
        findById: vi.fn(async () => existing),
        findByIdempotencyKey: vi.fn(async () => {
          lookups += 1;
          return lookups === 1 ? null : existing;
        }),
        findByBuyerId: vi.fn(async () => [existing]),
        countByBuyerId: vi.fn(async () => 1),
        findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
        markPaidIfPayable: vi.fn(async () => null),
        markPaymentFailedIfPayable: vi.fn(async () => null),
      },
    });
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    const outcome = await service.checkout(buyer(), IDEMPOTENCY_KEY);

    expect(outcome.created).toBe(false);
    expect(outcome.order.id).toBe(buyerOrderId);
  });

  it("rejects an empty cart", async () => {
    const deps = fakeDependencies();
    vi.mocked(deps.cartRepository.findByBuyerId).mockResolvedValue([]);
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    await expect(service.checkout(buyer(), IDEMPOTENCY_KEY)).rejects.toMatchObject({
      statusCode: 400,
      code: "EMPTY_CART",
    });
    expect(deps.orderRepository.create).not.toHaveBeenCalled();
    expect(deps.cartRepository.clear).not.toHaveBeenCalled();
  });

  it.each([
    ["unpublished", productRecord({ status: "PENDING_REVIEW" as ProductStatus })],
    ["archived", productRecord({ status: "ARCHIVED" as ProductStatus })],
  ])("rejects checkout when a cart product is %s", async (_label, product) => {
    const deps = fakeDependencies();
    deps.products.set(productId, product);
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    await expect(service.checkout(buyer(), IDEMPOTENCY_KEY)).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_UNAVAILABLE",
    });
    expect(deps.orderRepository.create).not.toHaveBeenCalled();
    expect(deps.cartRepository.clear).not.toHaveBeenCalled();
  });

  it("rejects checkout when a cart product no longer exists", async () => {
    const deps = fakeDependencies();
    deps.products.delete(productId);
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    await expect(service.checkout(buyer(), IDEMPOTENCY_KEY)).rejects.toMatchObject({
      statusCode: 409,
      code: "PRODUCT_UNAVAILABLE",
    });
  });

  it.each([0, 100, 1.5])("rejects checkout with an invalid cart quantity %s", async (quantity) => {
    const deps = fakeDependencies();
    vi.mocked(deps.cartRepository.findByBuyerId).mockResolvedValue([cartRecord({ quantity })]);
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    await expect(service.checkout(buyer(), IDEMPOTENCY_KEY)).rejects.toMatchObject({
      statusCode: 409,
      code: "INVALID_CART_ITEM",
    });
    expect(deps.orderRepository.create).not.toHaveBeenCalled();
  });

  it("rejects a checkout whose total would round to zero", async () => {
    const deps = fakeDependencies();
    deps.products.set(productId, productRecord({ regularPrice: 0.004, discountPrice: null }));
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    await expect(service.checkout(buyer(), IDEMPOTENCY_KEY)).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_TOTAL",
    });
    expect(deps.orderRepository.create).not.toHaveBeenCalled();
  });

  it("applies no discount when the stored discount is invalid", async () => {
    const deps = fakeDependencies();
    deps.products.set(productId, productRecord({ discountPrice: 60 }));
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    const outcome = await service.checkout(buyer(), IDEMPOTENCY_KEY);

    expect(outcome.order.items[0]?.unitPrice).toBe(49);
    expect(outcome.order.items[0]?.discountPrice).toBeNull();
    expect(outcome.order.subtotal).toBe(98);
    expect(outcome.order.discount).toBe(0);
    expect(outcome.order.total).toBe(98);
  });

  it("sums multiple items and quantities into authoritative totals", async () => {
    const deps = fakeDependencies();
    deps.products.set(
      otherProductId,
      productRecord({
        id: otherProductId,
        name: "Icon Pack",
        slug: "icon-pack",
        regularPrice: 10,
        discountPrice: null,
      }),
    );
    vi.mocked(deps.cartRepository.findByBuyerId).mockResolvedValue([
      cartRecord(),
      cartRecord({
        id: "507f1f77bcf86cd799439022",
        productId: otherProductId,
        quantity: 3,
      }),
    ]);
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    const outcome = await service.checkout(buyer(), IDEMPOTENCY_KEY);

    expect(outcome.order.itemCount).toBe(5);
    expect(outcome.order.subtotal).toBe(128);
    expect(outcome.order.discount).toBe(20);
    expect(outcome.order.total).toBe(108);
    expect(outcome.order.items).toHaveLength(2);
  });

  it("rejects non-buyers, blocked buyers, and invalid idempotency keys", async () => {
    const deps = fakeDependencies();
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);

    await expect(
      service.checkout(buyer({ id: adminId, role: "admin" }), IDEMPOTENCY_KEY),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    await expect(service.checkout(buyer({ blocked: true }), IDEMPOTENCY_KEY)).rejects.toMatchObject(
      { statusCode: 403, code: "ACCOUNT_BLOCKED" },
    );
    await expect(service.checkout(buyer(), "short")).rejects.toBeInstanceOf(ZodError);
    await expect(service.checkout(buyer(), undefined as unknown as string)).rejects.toBeInstanceOf(
      ZodError,
    );
  });
});

describe("order service reads", () => {
  async function serviceWithOrders() {
    const deps = fakeDependencies();
    const { createOrderService } = await import("./order-service.js");
    const service = createOrderService(deps);
    await service.checkout(buyer(), IDEMPOTENCY_KEY);
    await service.checkout(buyer(), "another-valid-key-2222");
    return { service, deps };
  }

  it("lists only the buyer's orders with pagination metadata", async () => {
    const { service } = await serviceWithOrders();

    const page = await service.listOrders(buyer(), { page: 1, limit: 1 });
    expect(page.orders).toHaveLength(1);
    expect(page.total).toBe(2);
    expect(page.totalPages).toBe(2);
    expect(page.page).toBe(1);

    const defaults = await service.listOrders(buyer());
    expect(defaults.page).toBe(1);
    expect(defaults.limit).toBe(12);
    expect(defaults.orders).toHaveLength(2);
  });

  it("rejects invalid list pagination", async () => {
    const { service } = await serviceWithOrders();

    await expect(service.listOrders(buyer(), { page: 0 })).rejects.toBeInstanceOf(ZodError);
    await expect(service.listOrders(buyer(), { limit: 10_000 })).rejects.toBeInstanceOf(ZodError);
  });

  it("returns the buyer's own order", async () => {
    const { service } = await serviceWithOrders();
    const listed = await service.listOrders(buyer());

    const order = await service.getOrder(buyer(), listed.orders[0]!.id);
    expect(order.id).toBe(listed.orders[0]!.id);
    expect(order.total).toBe(78);
  });

  it("hides another buyer's order behind NOT_FOUND", async () => {
    const { service } = await serviceWithOrders();
    const listed = await service.listOrders(buyer());

    await expect(
      service.getOrder(buyer({ id: otherBuyerId }), listed.orders[0]!.id),
    ).rejects.toMatchObject({ statusCode: 404, code: "ORDER_NOT_FOUND" });
  });

  it("returns NOT_FOUND for a missing order and rejects malformed ids", async () => {
    const { service } = await serviceWithOrders();

    await expect(service.getOrder(buyer(), "507f1f77bcf86cd799439099")).rejects.toMatchObject({
      statusCode: 404,
      code: "ORDER_NOT_FOUND",
    });
    await expect(service.getOrder(buyer(), "not-an-id")).rejects.toBeInstanceOf(ZodError);
  });

  it("never exposes buyer identity or idempotency data in views", async () => {
    const { service } = await serviceWithOrders();
    const listed = await service.listOrders(buyer());
    const serialized = JSON.stringify(listed.orders[0]);

    expect(serialized).not.toContain(buyerId);
    expect(serialized).not.toContain("idempotency");
    expect(listed.orders[0]).not.toHaveProperty("buyerId");
  });
});
