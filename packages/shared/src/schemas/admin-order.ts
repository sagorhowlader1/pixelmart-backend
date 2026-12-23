import { z } from "zod";

import { ORDER_LIST_MAX_LIMIT, isOrderStatus } from "../constants/order.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

/** Admin order id must be a valid MongoDB ObjectId. */
export const adminOrderIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Order ID must be a valid MongoDB ObjectId");

const emptyStringToUndefined = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalQueryText = (label: string, maxLength: number) =>
  z.preprocess(
    emptyStringToUndefined,
    z.string().trim().max(maxLength, `${label} must be ${maxLength} characters or fewer.`).optional(),
  );

const optionalQueryPositiveInteger = (label: string, max: number) =>
  z.preprocess(
    emptyStringToUndefined,
    z
      .union([
        z.number(),
        z.string().trim().regex(/^\d+$/, `${label} must be a positive integer.`).transform(Number),
      ])
      .refine((value) => Number.isInteger(value) && value >= 1, `${label} must be a positive integer.`)
      .refine((value) => value <= max, `${label} must be at most ${max}.`)
      .optional(),
  );

const optionalOrderStatus = z.preprocess(
  emptyStringToUndefined,
  z
    .string()
    .refine((value) => isOrderStatus(value), "Invalid order status.")
    .optional(),
);

/**
 * Admin order-list query. Unknown keys are rejected so clients cannot request
 * server-owned fields. `search` matches an order id or a buyer email server-side;
 * `status` filters by order status. `limit` is bounded by ORDER_LIST_MAX_LIMIT.
 */
export const adminOrderListQuerySchema = z
  .object({
    search: optionalQueryText("Search", 100),
    status: optionalOrderStatus,
    page: optionalQueryPositiveInteger("Page", 100_000).default(1),
    limit: optionalQueryPositiveInteger("Limit", ORDER_LIST_MAX_LIMIT).default(20),
  })
  .strict()
  .transform((data) => ({
    search: data.search,
    status: data.status,
    page: data.page,
    limit: data.limit,
  }));

export type AdminOrderListQueryInput = z.input<typeof adminOrderListQuerySchema>;
export type AdminOrderListQuery = z.output<typeof adminOrderListQuerySchema>;