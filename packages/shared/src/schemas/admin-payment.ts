import { z } from "zod";

import {
  ADMIN_PAYMENT_MAX_LIMIT,
  isPaymentAttemptStatus,
} from "../constants/payment.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

/** Admin payment id must be a valid MongoDB ObjectId. */
export const adminPaymentIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Payment ID must be a valid MongoDB ObjectId");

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

const optionalPaymentStatus = z.preprocess(
  emptyStringToUndefined,
  z
    .string()
    .refine((value) => isPaymentAttemptStatus(value), "Invalid payment status.")
    .optional(),
);

/**
 * Admin payment-list query. Unknown keys are rejected. `search` matches a
 * transaction/payment id, order id, or buyer email server-side. `status` filters
 * by payment attempt status. `limit` is bounded by ADMIN_PAYMENT_MAX_LIMIT.
 */
export const adminPaymentListQuerySchema = z
  .object({
    search: optionalQueryText("Search", 100),
    status: optionalPaymentStatus,
    page: optionalQueryPositiveInteger("Page", 100_000).default(1),
    limit: optionalQueryPositiveInteger("Limit", ADMIN_PAYMENT_MAX_LIMIT).default(20),
  })
  .strict()
  .transform((data) => ({
    search: data.search,
    status: data.status,
    page: data.page,
    limit: data.limit,
  }));

export type AdminPaymentListQueryInput = z.input<typeof adminPaymentListQuerySchema>;
export type AdminPaymentListQuery = z.output<typeof adminPaymentListQuerySchema>;