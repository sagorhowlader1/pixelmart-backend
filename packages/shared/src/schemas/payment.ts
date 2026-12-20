import { z } from "zod";

/**
 * Payment initiation payload. Amount, currency, buyer identity, and order totals are
 * server-owned; any client-supplied field (for example `amount` or `buyerId`) is rejected.
 */
export const paymentInitiationSchema = z.object({}).strict();

/** Stripe Checkout Session ids look like `cs_test_...` / `cs_live_...`. */
export const checkoutSessionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^cs_[A-Za-z0-9_]+$/, "Checkout session id is invalid.");

export type PaymentInitiationInput = z.input<typeof paymentInitiationSchema>;
