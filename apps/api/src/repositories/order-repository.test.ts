import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { OrderDocument } from "../types/order-documents.js";
import { createOrderRepository, type OrderCreateRecord } from "./order-repository.js";

const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const productId = "507f1f77bcf86cd799439015";
const orderId = "507f1f77bcf86cd799439020";
const keyHash = "a".repeat(64);

function createRecord(overrides: Partial<OrderCreateRecord> = {}): OrderCreateRecord {
  return {
    buyerId,
    items: [
      {
        productId,
        name: "Pro Creator Bundle",
        slug: "pro-creator-bundle",
        thumbnail: { url: "https://example.com/thumb.png", alt: "Bundle cover" },
        fileType: "ZIP archive",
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
    orderStatus: "PENDING_PAYMENT",
    paymentStatus: "UNPAID",
    idempotencyKeyHash: keyHash,
    ...overrides,
  };
}

function storedDocument(overrides: Partial<OrderDocument> = {}): OrderDocument {
  const now = new Date("2026-01-01T00:00:00.000Z");

  return {
    _id: new ObjectId(orderId),
    buyerId: new ObjectId(buyerId),
    items: [
      {
        productId: new ObjectId(productId),
        name: "Pro Creator Bundle",
        slug: "pro-creator-bundle",
        thumbnail: { url: "https://example.com/thumb.png", alt: "Bundle cover" },
        fileType: "ZIP archive",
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
    orderStatus: "PENDING_PAYMENT",
    paymentStatus: "UNPAID",
    idempotencyKeyHash: keyHash,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeOrders() {
  const cursor = {
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(async (): Promise<OrderDocument[]> => []),
  };
  cursor.sort.mockReturnValue(cursor);
  cursor.skip.mockReturnValue(cursor);
  cursor.limit.mockReturnValue(cursor);

  const stubs = {
    createIndexes: vi.fn(async (_indexes?: unknown): Promise<void> => undefined),
    insertOne: vi.fn(async (_document?: unknown): Promise<{ insertedId: ObjectId }> => ({
      insertedId: new ObjectId(orderId),
    })),
    findOne: vi.fn(async (_filter?: unknown): Promise<OrderDocument | null> => null),
    find: vi.fn((_filter?: unknown) => cursor),
    countDocuments: vi.fn(async (_filter?: unknown): Promise<number> => 0),
    findOneAndUpdate: vi.fn(async (): Promise<OrderDocument | null> => storedDocument()),
  };

  return {
    collection: stubs as unknown as Collection<OrderDocument>,
    stubs,
    cursor,
  };
}

describe("order repository", () => {
  it("creates the idempotency and buyer listing indexes", async () => {
    const orders = fakeOrders();
    const repository = createOrderRepository({ orders: () => orders.collection });

    await repository.ensureIndexes();

    expect(orders.stubs.createIndexes).toHaveBeenCalledWith([
      {
        key: { buyerId: 1, idempotencyKeyHash: 1 },
        name: "order_buyer_idempotency_unique",
        unique: true,
        partialFilterExpression: { idempotencyKeyHash: { $type: "string" } },
      },
      { key: { buyerId: 1, createdAt: -1, _id: -1 }, name: "order_buyer_created_at" },
      { key: { paymentStatus: 1, orderStatus: 1 }, name: "order_payment_status_order_status" },
    ]);
  });

  it("inserts an order document with ObjectId references and returns a record", async () => {
    const orders = fakeOrders();
    const repository = createOrderRepository({ orders: () => orders.collection });

    const record = await repository.create(createRecord());

    const inserted = orders.stubs.insertOne.mock.calls[0]?.[0] as OrderDocument;
    expect(inserted.buyerId).toBeInstanceOf(ObjectId);
    expect(inserted.buyerId.toHexString()).toBe(buyerId);
    expect(inserted.items[0]?.productId).toBeInstanceOf(ObjectId);
    expect(inserted.items[0]?.thumbnail).toEqual({
      url: "https://example.com/thumb.png",
      alt: "Bundle cover",
    });
    expect(record.id).toBe(inserted._id.toHexString());
    expect(record.orderStatus).toBe("PENDING_PAYMENT");
    expect(record.paymentStatus).toBe("UNPAID");
    expect(record.items[0]?.productId).toBe(productId);
  });

  it("propagates duplicate-key errors from the unique idempotency index", async () => {
    const orders = fakeOrders();
    orders.stubs.insertOne.mockRejectedValueOnce(
      new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 }),
    );
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(repository.create(createRecord())).rejects.toThrowError("duplicate key");
  });

  it("finds an order by id and validates the id", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(storedDocument());
    const repository = createOrderRepository({ orders: () => orders.collection });

    const record = await repository.findById(orderId);

    expect(orders.stubs.findOne).toHaveBeenCalledWith({ _id: new ObjectId(orderId) });
    expect(record?.id).toBe(orderId);
    expect(record?.buyerId).toBe(buyerId);

    await expect(repository.findById("not-an-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
  });

  it("finds orders by buyer idempotency key hash", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(storedDocument());
    const repository = createOrderRepository({ orders: () => orders.collection });

    const record = await repository.findByIdempotencyKey(buyerId, keyHash);

    expect(orders.stubs.findOne).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
      idempotencyKeyHash: keyHash,
    });
    expect(record?.idempotencyKeyHash).toBe(keyHash);
  });

  it("lists only the buyer's orders newest first with skip and limit", async () => {
    const orders = fakeOrders();
    orders.cursor.toArray.mockResolvedValue([storedDocument()]);
    const repository = createOrderRepository({ orders: () => orders.collection });

    const records = await repository.findByBuyerId(buyerId, { skip: 12, limit: 12 });

    expect(orders.stubs.find).toHaveBeenCalledWith({ buyerId: new ObjectId(buyerId) });
    expect(orders.cursor.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(orders.cursor.skip).toHaveBeenCalledWith(12);
    expect(orders.cursor.limit).toHaveBeenCalledWith(12);
    expect(records).toHaveLength(1);
    expect(records[0]?.discount).toBe(20);
  });

  it("counts only the buyer's orders", async () => {
    const orders = fakeOrders();
    orders.stubs.countDocuments.mockResolvedValue(3);
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(repository.countByBuyerId(otherBuyerId)).resolves.toBe(3);
    expect(orders.stubs.countDocuments).toHaveBeenCalledWith({
      buyerId: new ObjectId(otherBuyerId),
    });
  });

  it("finds a paid completed order containing the requested product for the buyer", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(
      storedDocument({
        buyerId: new ObjectId(buyerId),
        paymentStatus: "PAID",
        orderStatus: "COMPLETED",
      }),
    );
    const repository = createOrderRepository({ orders: () => orders.collection });

    const record = await repository.findPaidCompletedByBuyerAndProduct(buyerId, productId);

    expect(record?.id).toBe(orderId);
    expect(orders.stubs.findOne).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
      paymentStatus: "PAID",
      orderStatus: "COMPLETED",
      "items.productId": new ObjectId(productId),
    });
  });

  it("rejects an unpaid paid-completed purchase lookup", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(
      storedDocument({
        paymentStatus: "UNPAID",
        orderStatus: "COMPLETED",
      }),
    );
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(
      repository.findPaidCompletedByBuyerAndProduct(buyerId, productId),
    ).resolves.toBeNull();
  });

  it("rejects an incomplete paid purchase lookup", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(
      storedDocument({
        paymentStatus: "PAID",
        orderStatus: "PENDING_PAYMENT",
      }),
    );
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(
      repository.findPaidCompletedByBuyerAndProduct(buyerId, productId),
    ).resolves.toBeNull();
  });

  it("rejects a paid completed order belonging to another buyer", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(
      storedDocument({
        buyerId: new ObjectId(otherBuyerId),
        paymentStatus: "PAID",
        orderStatus: "COMPLETED",
      }),
    );
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(
      repository.findPaidCompletedByBuyerAndProduct(buyerId, productId),
    ).resolves.toBeNull();
  });

  it("rejects a paid completed order that does not contain the product", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(
      storedDocument({
        paymentStatus: "PAID",
        orderStatus: "COMPLETED",
        items: [
          {
            ...storedDocument().items[0]!,
            productId: new ObjectId("507f1f77bcf86cd799439099"),
          },
        ],
      }),
    );
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(
      repository.findPaidCompletedByBuyerAndProduct(buyerId, productId),
    ).resolves.toBeNull();
  });

  it("atomically marks paid only a payable order with matching total and currency", async () => {
    const orders = fakeOrders();
    const repository = createOrderRepository({ orders: () => orders.collection });

    const record = await repository.markPaidIfPayable(orderId, { amount: 78, currency: "BDT" });

    const [filter, update] = orders.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toMatchObject({
      orderStatus: "PENDING_PAYMENT",
      paymentStatus: { $in: ["UNPAID", "FAILED"] },
      total: 78,
    });
    expect((update.$set as Record<string, unknown>).paymentStatus).toBe("PAID");
    expect((update.$set as Record<string, unknown>).orderStatus).toBe("COMPLETED");
    expect(record?.currency).toBe("BDT");
  });

  it("atomically marks payment failed without touching order status", async () => {
    const orders = fakeOrders();
    const repository = createOrderRepository({ orders: () => orders.collection });

    await repository.markPaymentFailedIfPayable(orderId);

    const [filter, update] = orders.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toMatchObject({ paymentStatus: { $in: ["UNPAID", "FAILED"] } });
    const set = update.$set as Record<string, unknown>;
    expect(set.paymentStatus).toBe("FAILED");
    expect(set).not.toHaveProperty("orderStatus");
  });

  it("rejects invalid stored order documents", async () => {
    const orders = fakeOrders();
    orders.stubs.findOne.mockResolvedValue(storedDocument({ total: -1 }));
    const repository = createOrderRepository({ orders: () => orders.collection });

    await expect(repository.findById(orderId)).rejects.toMatchObject({
      statusCode: 500,
      code: "INVALID_ORDER",
    });
  });
});
