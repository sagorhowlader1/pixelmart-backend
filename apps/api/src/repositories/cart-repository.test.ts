import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { CartItemDocument } from "../types/cart-documents.js";
import { createCartRepository } from "./cart-repository.js";

const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const productId = "507f1f77bcf86cd799439015";
const otherProductId = "507f1f77bcf86cd799439016";

function document(overrides: Partial<CartItemDocument> = {}): CartItemDocument {
  const now = new Date("2026-01-01T00:00:00.000Z");

  return {
    _id: new ObjectId("507f1f77bcf86cd799439019"),
    buyerId: new ObjectId(buyerId),
    productId: new ObjectId(productId),
    quantity: 2,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeCartItems() {
  const cursor = {
    sort: vi.fn(),
    toArray: vi.fn(async (): Promise<CartItemDocument[]> => []),
  };
  cursor.sort.mockReturnValue(cursor);

  const stubs = {
    createIndexes: vi.fn(async (_indexes?: unknown): Promise<void> => undefined),
    find: vi.fn((_filter?: unknown) => cursor),
    findOne: vi.fn(
      async (_filter?: unknown, _options?: unknown): Promise<CartItemDocument | null> => null,
    ),
    findOneAndUpdate: vi.fn(
      async (
        _filter?: unknown,
        _update?: unknown,
        _options?: unknown,
      ): Promise<CartItemDocument | null> => null,
    ),
    deleteOne: vi.fn(async (_filter?: unknown): Promise<{ deletedCount: number }> => ({
      deletedCount: 0,
    })),
    deleteMany: vi.fn(async (_filter?: unknown): Promise<{ deletedCount: number }> => ({
      deletedCount: 0,
    })),
  };

  return {
    collection: stubs as unknown as Collection<CartItemDocument>,
    stubs,
    cursor,
  };
}

describe("cart repository", () => {
  it("creates unique buyer/product and buyer listing indexes", async () => {
    const cartItems = fakeCartItems();
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await repository.ensureIndexes();

    expect(cartItems.stubs.createIndexes).toHaveBeenCalledWith([
      {
        key: { buyerId: 1, productId: 1 },
        name: "cart_item_buyer_product_unique",
        unique: true,
      },
      { key: { buyerId: 1, createdAt: 1 }, name: "cart_item_buyer_created_at" },
    ]);
  });

  it("lists only the buyer's items in stable createdAt order", async () => {
    const cartItems = fakeCartItems();
    const stored = document();
    cartItems.cursor.toArray.mockResolvedValue([stored]);
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    const result = await repository.findByBuyerId(buyerId);

    expect(cartItems.stubs.find).toHaveBeenCalledWith({ buyerId: new ObjectId(buyerId) });
    expect(cartItems.cursor.sort).toHaveBeenCalledWith({ createdAt: 1, _id: 1 });
    expect(result).toEqual([
      {
        id: stored._id.toHexString(),
        buyerId,
        productId,
        quantity: 2,
        createdAt: stored.createdAt,
        updatedAt: stored.updatedAt,
      },
    ]);
  });

  it("scopes item lookups to both buyer and product", async () => {
    const cartItems = fakeCartItems();
    const stored = document();
    cartItems.stubs.findOne.mockResolvedValue(stored);
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    const result = await repository.findItem(buyerId, productId);

    expect(cartItems.stubs.findOne).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
      productId: new ObjectId(productId),
    });
    expect(result?.quantity).toBe(2);
  });

  it("returns null when the buyer has no matching item", async () => {
    const cartItems = fakeCartItems();
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.findItem(buyerId, productId)).resolves.toBeNull();
  });

  it("atomically upserts a cart item with a capped quantity pipeline", async () => {
    const cartItems = fakeCartItems();
    const stored = document({ quantity: 4 });
    cartItems.stubs.findOneAndUpdate.mockResolvedValue(stored);
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    const result = await repository.addItem(buyerId, productId, 3, 5);

    expect(cartItems.stubs.findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [filter, update, options] = cartItems.stubs.findOneAndUpdate.mock.calls[0] ?? [];
    expect(filter).toEqual({
      buyerId: new ObjectId(buyerId),
      productId: new ObjectId(productId),
    });
    expect(update).toEqual([
      {
        $set: expect.objectContaining({
          buyerId: new ObjectId(buyerId),
          productId: new ObjectId(productId),
          quantity: { $min: [5, { $add: [{ $ifNull: ["$quantity", 0] }, 3] }] },
          createdAt: { $ifNull: ["$createdAt", expect.any(Date)] },
          updatedAt: expect.any(Date),
        }),
      },
    ]);
    expect(options).toEqual({ upsert: true, returnDocument: "after" });
    expect(result.quantity).toBe(4);
  });

  it("retries once when a concurrent upsert hits the duplicate-key index", async () => {
    const cartItems = fakeCartItems();
    cartItems.stubs.findOneAndUpdate
      .mockRejectedValueOnce(new MongoServerError({ message: "duplicate key", code: 11000, ok: 0 }))
      .mockResolvedValueOnce(document({ quantity: 2 }));
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    const result = await repository.addItem(buyerId, productId, 1);

    expect(cartItems.stubs.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(result.quantity).toBe(2);
  });

  it("surfaces non-duplicate add errors without retrying", async () => {
    const cartItems = fakeCartItems();
    const failure = new Error("database unavailable");
    cartItems.stubs.findOneAndUpdate.mockRejectedValue(failure);
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.addItem(buyerId, productId, 1)).rejects.toBe(failure);
    expect(cartItems.stubs.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid quantities and ObjectIds before querying", async () => {
    const cartItems = fakeCartItems();
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.addItem(buyerId, productId, 0)).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(repository.addItem(buyerId, productId, 5, 4)).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(repository.addItem(buyerId, productId, 100)).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(repository.addItem("not-an-object-id", productId, 1)).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    await expect(repository.findByBuyerId(otherBuyerId)).resolves.toBeDefined();
    await expect(repository.findItem(buyerId, "not-an-object-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    expect(cartItems.stubs.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("treats a non-canonical ObjectId string as invalid", async () => {
    const cartItems = fakeCartItems();
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.addItem(` ${buyerId}`, productId, 1)).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
  });

  it("rejects malformed stored documents instead of exposing corrupt data", async () => {
    const cartItems = fakeCartItems();
    cartItems.stubs.findOne.mockResolvedValue(
      document({ quantity: 0, productId: productId as unknown as ObjectId }),
    );
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.findItem(buyerId, productId)).rejects.toMatchObject({
      statusCode: 500,
      code: "INVALID_CART",
    });
  });

  it("sets the quantity only for the buyer's matching item", async () => {
    const cartItems = fakeCartItems();
    const stored = document({ quantity: 5 });
    cartItems.stubs.findOneAndUpdate.mockResolvedValue(stored);
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    const result = await repository.setItemQuantity(buyerId, productId, 5);

    expect(cartItems.stubs.findOneAndUpdate).toHaveBeenCalledWith(
      { buyerId: new ObjectId(buyerId), productId: new ObjectId(productId) },
      { $set: { quantity: 5, updatedAt: expect.any(Date) } },
      { returnDocument: "after" },
    );
    expect(result?.quantity).toBe(5);
  });

  it("returns null when updating a missing item", async () => {
    const cartItems = fakeCartItems();
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.setItemQuantity(buyerId, otherProductId, 2)).resolves.toBeNull();
  });

  it("removes a single owned item and reports whether it existed", async () => {
    const cartItems = fakeCartItems();
    cartItems.stubs.deleteOne.mockResolvedValueOnce({ deletedCount: 1 });
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.removeItem(buyerId, productId)).resolves.toBe(true);

    expect(cartItems.stubs.deleteOne).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
      productId: new ObjectId(productId),
    });
  });

  it("reports false when removing an item the buyer does not own", async () => {
    const cartItems = fakeCartItems();
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.removeItem(buyerId, productId)).resolves.toBe(false);
  });

  it("clears only the buyer's cart", async () => {
    const cartItems = fakeCartItems();
    cartItems.stubs.deleteMany.mockResolvedValue({ deletedCount: 3 });
    const repository = createCartRepository({ cartItems: () => cartItems.collection });

    await expect(repository.clear(buyerId)).resolves.toBe(3);

    expect(cartItems.stubs.deleteMany).toHaveBeenCalledWith({
      buyerId: new ObjectId(buyerId),
    });
  });
});
