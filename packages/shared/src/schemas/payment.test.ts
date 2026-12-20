import { describe, expect, it } from "vitest";

import { checkoutSessionIdSchema, paymentInitiationSchema } from "./payment.js";

describe("paymentInitiationSchema", () => {
  it("accepts an empty payload", () => {
    expect(paymentInitiationSchema.parse({})).toEqual({});
  });

  it("rejects client-supplied amount, currency, buyer identity, and totals", () => {
    expect(() => paymentInitiationSchema.parse({ amount: 1 })).toThrow();
    expect(() => paymentInitiationSchema.parse({ currency: "USD" })).toThrow();
    expect(() => paymentInitiationSchema.parse({ buyerId: "507f1f77bcf86cd799439011" })).toThrow();
    expect(() => paymentInitiationSchema.parse({ total: 0 })).toThrow();
    expect(() => paymentInitiationSchema.parse({ orderId: "507f1f77bcf86cd799439011" })).toThrow();
  });
});

describe("checkoutSessionIdSchema", () => {
  it("accepts Stripe Checkout Session ids", () => {
    expect(checkoutSessionIdSchema.parse("cs_test_a1B2c3")).toBe("cs_test_a1B2c3");
    expect(checkoutSessionIdSchema.parse("cs_live_a1B2c3XYZ_9")).toBe("cs_live_a1B2c3XYZ_9");
  });

  it("rejects unsafe session ids", () => {
    expect(() => checkoutSessionIdSchema.parse("")).toThrow();
    expect(() => checkoutSessionIdSchema.parse("has spaces")).toThrow();
    expect(() => checkoutSessionIdSchema.parse("pi_123")).toThrow();
    expect(() => checkoutSessionIdSchema.parse("x".repeat(256))).toThrow();
  });
});
