import { z } from "zod";

import { SELLER_APPLICATION_CATEGORIES } from "../constants/seller-application.js";

const storeNameSchema = z
  .string()
  .trim()
  .min(2, "Enter your store name")
  .max(100, "Store name is too long");

const storeDescriptionSchema = z
  .string()
  .trim()
  .min(20, "Describe your store in at least 20 characters")
  .max(1000, "Store description is too long");

const sellerEmailSchema = z
  .email("Enter a valid contact email")
  .transform((value) => value.toLowerCase());

const optionalSellerUrlSchema = z
  .union([z.literal(""), z.url("Enter a valid store URL")])
  .transform((value) => (value === "" ? undefined : value))
  .optional();

const optionalSellerPhoneSchema = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .min(7, "Enter a valid phone number")
      .max(30, "Phone number is too long")
      .regex(/^[+()\d\s.-]+$/, "Use digits, spaces, +, -, parentheses, or dots only"),
  ])
  .transform((value) => (value === "" ? undefined : value))
  .optional();

const sellerApplicationFields = {
  storeName: storeNameSchema,
  storeDescription: storeDescriptionSchema,
  category: z.enum(SELLER_APPLICATION_CATEGORIES, {
    message: "Choose a store category",
  }),
  contactEmail: sellerEmailSchema,
  contactPhone: optionalSellerPhoneSchema,
  storeUrl: optionalSellerUrlSchema,
};

/** Frontend and backend submission shape. User identity is never part of the payload. */
export const sellerApplicationCreateSchema = z.object(sellerApplicationFields);

/** Editable fields. Status, reviewer, and user identity are server-owned. */
export const sellerApplicationUpdateSchema = z.object(sellerApplicationFields);

export const sellerApplicationRejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, "Give a reason with at least 10 characters")
    .max(1000, "Reason is too long"),
});

export type SellerApplicationCreateInput = z.input<typeof sellerApplicationCreateSchema>;
export type SellerApplicationCreateData = z.output<typeof sellerApplicationCreateSchema>;
export type SellerApplicationUpdateInput = z.input<typeof sellerApplicationUpdateSchema>;
export type SellerApplicationUpdateData = z.output<typeof sellerApplicationUpdateSchema>;
export type SellerApplicationRejectInput = z.input<typeof sellerApplicationRejectSchema>;
