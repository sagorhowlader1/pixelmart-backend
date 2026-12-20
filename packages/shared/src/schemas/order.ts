import { z } from "zod";

import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
  IDEMPOTENCY_KEY_PATTERN,
  ORDER_LIST_DEFAULT_LIMIT,
  ORDER_LIST_DEFAULT_PAGE,
  ORDER_LIST_MAX_LIMIT,
} from "../constants/order.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export const orderIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Order ID must be a valid MongoDB ObjectId");

/**
 * Checkout payload. Buyer identity, prices, and totals are server-owned:
 * the server loads the buyer's cart and recomputes every amount. Any field a
 * client sends here (for example `total` or `buyerId`) is rejected by `.strict()`.
 */
export const checkoutSchema = z.object({}).strict();

/**
 * `Idempotency-Key` header value. Retrying a checkout with the same key returns
 * the order created by the first attempt instead of creating a duplicate.
 */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(IDEMPOTENCY_KEY_MIN_LENGTH, "Idempotency key is too short.")
  .max(IDEMPOTENCY_KEY_MAX_LENGTH, "Idempotency key is too long.")
  .regex(IDEMPOTENCY_KEY_PATTERN, "Idempotency key contains unsupported characters.");

/** Empty query values such as `?page=` are treated as omitted. */
function emptyQueryStringToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const optionalQueryPositiveInteger = (label: string, max?: number) =>
  z.preprocess(
    emptyQueryStringToUndefined,
    z
      .union([
        z.number(),
        z
          .string()
          .trim()
          .regex(/^\d+$/, `${label} must be a positive integer.`)
          .transform((value) => Number(value)),
      ])
      .refine(
        (value) => Number.isInteger(value) && value >= 1,
        `${label} must be a positive integer.`,
      )
      .refine((value) => max === undefined || value <= max, `${label} must be at most ${max}.`)
      .optional(),
  );

/** Buyer order-list query parameters. Unknown keys are rejected. */
export const orderListQuerySchema = z
  .object({
    page: optionalQueryPositiveInteger("Page"),
    limit: optionalQueryPositiveInteger("Limit", ORDER_LIST_MAX_LIMIT),
  })
  .strict()
  .transform((data) => ({
    page: data.page ?? ORDER_LIST_DEFAULT_PAGE,
    limit: data.limit ?? ORDER_LIST_DEFAULT_LIMIT,
  }));

export type CheckoutInput = z.input<typeof checkoutSchema>;
export type OrderListQueryInput = z.input<typeof orderListQuerySchema>;
export type OrderListQueryData = z.output<typeof orderListQuerySchema>;
