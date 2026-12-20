import { describe, expect, it } from "vitest";

import {
  checkoutSchema,
  idempotencyKeySchema,
  orderIdSchema,
  orderListQuerySchema,
} from "./order.js";

describe("orderIdSchema", () => {
  it("accepts valid ObjectIds and rejects anything else", () => {
    expect(orderIdSchema.parse("507f1f77bcf86cd799439011")).toBe("507f1f77bcf86cd799439011");

    expect(() => orderIdSchema.parse("not-an-id")).toThrow();
    expect(() => orderIdSchema.parse("507f1f77bcf86cd79943901")).toThrow();
    expect(() => orderIdSchema.parse("")).toThrow();
    expect(() => orderIdSchema.parse(123)).toThrow();
  });
});

describe("checkoutSchema", () => {
  it("accepts an empty payload", () => {
    expect(checkoutSchema.parse({})).toEqual({});
  });

  it("rejects client-supplied buyer identity, prices, and totals", () => {
    expect(() => checkoutSchema.parse({ buyerId: "507f1f77bcf86cd799439011" })).toThrow();
    expect(() => checkoutSchema.parse({ total: 0 })).toThrow();
    expect(() => checkoutSchema.parse({ subtotal: 10, discount: 10 })).toThrow();
    expect(() => checkoutSchema.parse({ items: [] })).toThrow();
  });
});

describe("idempotencyKeySchema", () => {
  it("accepts UUID-shaped keys", () => {
    const key = "3f8a1c2e-1234-4abc-9def-0123456789ab";
    expect(idempotencyKeySchema.parse(key)).toBe(key);
  });

  it("rejects missing, short, overlong, and malformed keys", () => {
    expect(() => idempotencyKeySchema.parse(undefined)).toThrow();
    expect(() => idempotencyKeySchema.parse("short")).toThrow();
    expect(() => idempotencyKeySchema.parse("x".repeat(129))).toThrow();
    expect(() => idempotencyKeySchema.parse("has spaces in it")).toThrow();
    expect(() => idempotencyKeySchema.parse("slash/key/value")).toThrow();
  });
});

describe("orderListQuerySchema", () => {
  it("applies defaults when parameters are omitted", () => {
    expect(orderListQuerySchema.parse({})).toEqual({ page: 1, limit: 12 });
    expect(orderListQuerySchema.parse({ page: "", limit: "" })).toEqual({ page: 1, limit: 12 });
  });

  it("parses numeric strings and numbers", () => {
    expect(orderListQuerySchema.parse({ page: "2", limit: "5" })).toEqual({ page: 2, limit: 5 });
    expect(orderListQuerySchema.parse({ page: 3, limit: 100 })).toEqual({ page: 3, limit: 100 });
  });

  it("rejects invalid pagination and unknown keys", () => {
    expect(() => orderListQuerySchema.parse({ page: "0" })).toThrow();
    expect(() => orderListQuerySchema.parse({ page: "-1" })).toThrow();
    expect(() => orderListQuerySchema.parse({ page: "1.5" })).toThrow();
    expect(() => orderListQuerySchema.parse({ page: "abc" })).toThrow();
    expect(() => orderListQuerySchema.parse({ limit: "101" })).toThrow();
    expect(() => orderListQuerySchema.parse({ buyerId: "507f1f77bcf86cd799439011" })).toThrow();
    expect(() => orderListQuerySchema.parse({ status: "PENDING_PAYMENT" })).toThrow();
  });
});
