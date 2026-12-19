import { z } from "zod";

import {
  CATEGORY_DESCRIPTION_MAX_LENGTH,
  CATEGORY_NAME_MAX_LENGTH,
  CATEGORY_NAME_MIN_LENGTH,
  CATEGORY_SLUG_MAX_LENGTH,
  CATEGORY_SLUG_MIN_LENGTH,
  CATEGORY_SLUG_PATTERN,
} from "../constants/category.js";

export const categoryNameSchema = z
  .string()
  .trim()
  .min(CATEGORY_NAME_MIN_LENGTH, "Category name is too short")
  .max(CATEGORY_NAME_MAX_LENGTH, "Category name is too long");

export const categorySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(CATEGORY_SLUG_MIN_LENGTH, "Slug is too short")
  .max(CATEGORY_SLUG_MAX_LENGTH, "Slug is too long")
  .regex(CATEGORY_SLUG_PATTERN, "Use lowercase letters, numbers, and single hyphens");

const optionalCategorySlugSchema = z
  .union([z.literal(""), categorySlugSchema])
  .transform((value) => (value === "" ? undefined : value))
  .optional();

export const categoryDescriptionSchema = z
  .string()
  .trim()
  .max(CATEGORY_DESCRIPTION_MAX_LENGTH, "Category description is too long");

/** Slug is optional; the server derives it from the name when it is omitted. */
export const categoryCreateSchema = z
  .object({
    name: categoryNameSchema,
    slug: optionalCategorySlugSchema,
    description: categoryDescriptionSchema.optional(),
  })
  .strict();

/** At least one field is required. Active is server-owned state, never supplied by a client role. */
export const categoryUpdateSchema = z
  .object({
    name: categoryNameSchema.optional(),
    slug: optionalCategorySlugSchema,
    description: categoryDescriptionSchema.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update.",
    path: [],
  });

export type CategoryCreateInput = z.input<typeof categoryCreateSchema>;
export type CategoryCreateData = z.output<typeof categoryCreateSchema>;
export type CategoryUpdateInput = z.input<typeof categoryUpdateSchema>;
export type CategoryUpdateData = z.output<typeof categoryUpdateSchema>;
