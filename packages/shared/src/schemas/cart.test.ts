import { describe, expect, it } from "vitest";

import { CART_MAX_QUANTITY_PER_ITEM, CART_MIN_QUANTITY } from "../constants/cart.js";
import { cartAddItemSchema, cartProductIdSchema, cartUpdateItemSchema } from "./cart.js";

const productId = "507f1f77bcf86cd799439015";
const buyerId = "507f1f77bcf86cd799439017";

describe("cart constants", () => {
  it("defines a valid quantity range", () => {
    expect(CART_MIN_QUANTITY).toBe(1);
    expect(CART_MAX_QUANTITY_PER_ITEM).toBeGreaterThan(CART_MIN_QUANTITY);
  });
});

describe("cartProductIdSchema", () => {
  it("trims and accepts a valid MongoDB ObjectId", () => {
    expect(cartProductIdSchema.parse(`  ${productId}  `)).toBe(productId);
    expect(cartProductIdSchema.parse(productId.toUpperCase())).toBe(productId.toUpperCase());
  });

  it.each([
    "",
    "   ",
    "not-an-object-id",
    "507f1f77bcf86cd79943901",
    "507f1f77bcf86cd7994390150",
    "507f1f77bcf86cd79943901g",
  ])("rejects an invalid product ID: %j", (value) => {
    expect(cartProductIdSchema.safeParse(value).success).toBe(false);
  });

  it("rejects non-string product IDs", () => {
    for (const value of [undefined, null, 123, ["507f1f77bcf86cd799439015"]]) {
      expect(cartProductIdSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("cartAddItemSchema", () => {
  it("defaults quantity to one when omitted", () => {
    expect(cartAddItemSchema.parse({ productId })).toEqual({ productId, quantity: 1 });
  });

  it("trims the product ID and accepts valid quantities", () => {
    expect(
      cartAddItemSchema.parse({ productId: ` ${productId} `, quantity: CART_MIN_QUANTITY }),
    ).toEqual({ productId, quantity: 1 });
    expect(cartAddItemSchema.parse({ productId, quantity: CART_MAX_QUANTITY_PER_ITEM })).toEqual({
      productId,
      quantity: CART_MAX_QUANTITY_PER_ITEM,
    });
  });

  it.each([
    { productId, quantity: 0 },
    { productId, quantity: -1 },
    { productId, quantity: CART_MAX_QUANTITY_PER_ITEM + 1 },
    { productId, quantity: 1.5 },
    { productId, quantity: "1" },
    { productId, quantity: Number.NaN },
    { productId, quantity: Number.POSITIVE_INFINITY },
    { productId: "bad-id", quantity: 1 },
    { quantity: 2 },
    {},
    null,
    undefined,
  ])("rejects an invalid add-to-cart payload: %j", (payload) => {
    expect(cartAddItemSchema.safeParse(payload).success).toBe(false);
  });

  it("rejects client-supplied buyer, price, and total fields", () => {
    const forbidden = [
      { buyerId },
      { buyerId, productId },
      { productId, price: 0 },
      { productId, unitPrice: 1 },
      { productId, lineTotal: 3 },
      { productId, total: 3 },
      { productId, subtotal: 3 },
      { productId, quantity: 1, buyerId },
      { productId, extra: "value" },
    ];

    for (const extra of forbidden) {
      expect(cartAddItemSchema.safeParse(extra).success).toBe(false);
    }
  });
});

describe("cartUpdateItemSchema", () => {
  it("accepts a valid quantity update", () => {
    expect(cartUpdateItemSchema.parse({ quantity: 3 })).toEqual({ quantity: 3 });
  });

  it.each([
    {},
    null,
    undefined,
    { quantity: 0 },
    { quantity: -1 },
    { quantity: CART_MAX_QUANTITY_PER_ITEM + 1 },
    { quantity: 1.25 },
    { quantity: "2" },
    { quantity: Number.NaN },
    { quantity: 2, buyerId },
    { quantity: 2, productId },
    { quantity: 2, productName: "Updated" },
    { quantity: 2, price: 0 },
  ])("rejects an invalid quantity update: %j", (payload) => {
    expect(cartUpdateItemSchema.safeParse(payload).success).toBe(false);
  });
});
