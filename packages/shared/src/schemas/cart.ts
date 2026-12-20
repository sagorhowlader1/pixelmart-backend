import { z } from "zod";

import { CART_MAX_QUANTITY_PER_ITEM, CART_MIN_QUANTITY } from "../constants/cart.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export const cartProductIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Product ID must be a valid MongoDB ObjectId");

export const cartQuantitySchema = z
  .number()
  .int("Quantity must be a whole number.")
  .min(CART_MIN_QUANTITY, `Quantity must be at least ${CART_MIN_QUANTITY}.`)
  .max(CART_MAX_QUANTITY_PER_ITEM, `Quantity must be at most ${CART_MAX_QUANTITY_PER_ITEM}.`);

/**
 * Add-to-cart payload. Buyer identity, product prices, and totals are server-owned and
 * rejected by `.strict()`. Quantity defaults to one when omitted.
 */
export const cartAddItemSchema = z
  .object({
    productId: cartProductIdSchema,
    quantity: cartQuantitySchema.default(1),
  })
  .strict();

/** Quantity update payload. Only the quantity may be changed by the client. */
export const cartUpdateItemSchema = z
  .object({
    quantity: cartQuantitySchema,
  })
  .strict();

export type CartAddItemSchemaInput = z.input<typeof cartAddItemSchema>;
export type CartAddItemData = z.output<typeof cartAddItemSchema>;
export type CartUpdateItemSchemaInput = z.input<typeof cartUpdateItemSchema>;
export type CartUpdateItemData = z.output<typeof cartUpdateItemSchema>;
