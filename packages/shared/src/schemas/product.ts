import { z } from "zod";

import {
  PRODUCT_FILE_NAME_MAX_LENGTH,
  PRODUCT_FILE_TYPE_MAX_LENGTH,
  PRODUCT_FULL_DESCRIPTION_MAX_LENGTH,
  PRODUCT_IMAGE_ALT_MAX_LENGTH,
  PRODUCT_IMAGE_MIME_TYPE_MAX_LENGTH,
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_PREVIEW_IMAGES_MAX_COUNT,
  PRODUCT_REJECTION_REASON_MAX_LENGTH,
  PRODUCT_SHORT_DESCRIPTION_MAX_LENGTH,
  PRODUCT_SLUG_MAX_LENGTH,
  PRODUCT_SLUG_MIN_LENGTH,
  PRODUCT_SLUG_PATTERN,
  PRODUCT_STORAGE_KEY_MAX_LENGTH,
  PRODUCT_TAG_MAX_LENGTH,
  PRODUCT_TAGS_MAX_COUNT,
  PUBLIC_PRODUCT_DEFAULT_LIMIT,
  PUBLIC_PRODUCT_DEFAULT_PAGE,
  PUBLIC_PRODUCT_MAX_LIMIT,
  PUBLIC_PRODUCT_SEARCH_MAX_LENGTH,
  PUBLIC_PRODUCT_SORTS,
} from "../constants/product.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

function requiredString(label: string, maxLength: number) {
  return z.string().trim().min(1, `${label} is required`).max(maxLength, `${label} is too long`);
}

function positiveNumber(label: string) {
  return z
    .number()
    .refine(Number.isFinite, `${label} must be a finite number`)
    .positive(`${label} must be greater than 0`);
}

const httpUrlSchema = z
  .string()
  .trim()
  .pipe(z.url("Enter a valid URL"))
  .refine((value) => value.startsWith("http://") || value.startsWith("https://"), {
    message: "URL must use HTTP or HTTPS",
  });

export const productNameSchema = requiredString("Product name", PRODUCT_NAME_MAX_LENGTH);

export const productCategoryIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Category ID must be a valid MongoDB ObjectId");

export const productSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(PRODUCT_SLUG_MIN_LENGTH, "Slug is too short")
  .max(PRODUCT_SLUG_MAX_LENGTH, "Slug is too long")
  .regex(PRODUCT_SLUG_PATTERN, "Use lowercase letters, numbers, and single hyphens");

const optionalProductSlugSchema = z
  .union([z.literal(""), productSlugSchema])
  .transform((value) => (value === "" ? undefined : value))
  .optional();

export const productShortDescriptionSchema = requiredString(
  "Short description",
  PRODUCT_SHORT_DESCRIPTION_MAX_LENGTH,
);

export const productFullDescriptionSchema = requiredString(
  "Full description",
  PRODUCT_FULL_DESCRIPTION_MAX_LENGTH,
);

export const productImageMetadataSchema = z
  .object({
    url: httpUrlSchema,
    storageKey: requiredString("Image storage key", PRODUCT_STORAGE_KEY_MAX_LENGTH),
    mimeType: requiredString("Image MIME type", PRODUCT_IMAGE_MIME_TYPE_MAX_LENGTH),
    size: positiveNumber("Image size"),
    width: positiveNumber("Image width").optional(),
    height: positiveNumber("Image height").optional(),
    alt: z
      .string()
      .trim()
      .max(PRODUCT_IMAGE_ALT_MAX_LENGTH, "Image alt text is too long")
      .optional(),
  })
  .strict();

export const productPreviewImagesSchema = z
  .array(productImageMetadataSchema)
  .max(PRODUCT_PREVIEW_IMAGES_MAX_COUNT, "Too many preview images");

export const productDigitalFileMetadataSchema = z
  .object({
    storageKey: requiredString("File storage key", PRODUCT_STORAGE_KEY_MAX_LENGTH),
    originalName: requiredString("File name", PRODUCT_FILE_NAME_MAX_LENGTH).optional(),
    mimeType: requiredString("File MIME type", PRODUCT_IMAGE_MIME_TYPE_MAX_LENGTH).optional(),
    size: positiveNumber("File size").optional(),
  })
  .strict();

export const productPriceSchema = positiveNumber("Price");

const createDiscountPriceSchema = z
  .union([z.literal(""), z.null(), productPriceSchema])
  .transform((value) => (value === "" || value === null ? undefined : value))
  .optional();

/** `null` explicitly clears an existing discount price during an update. */
const updateDiscountPriceSchema = z
  .union([z.literal(""), z.null(), productPriceSchema])
  .transform((value) => (value === "" || value === null ? null : value))
  .optional();

export const productTagSchema = requiredString("Tag", PRODUCT_TAG_MAX_LENGTH);

export const productTagsSchema = z
  .array(productTagSchema)
  .min(1, "Add at least one tag")
  .max(PRODUCT_TAGS_MAX_COUNT, "Too many tags");

export const productFileTypeSchema = requiredString("File type", PRODUCT_FILE_TYPE_MAX_LENGTH);

export const productFileSizeSchema = positiveNumber("File size");

/**
 * Validates a regular/discount price pair. Use this in services when merging a partial
 * update with the stored price that was not included in the request.
 */
export function isValidProductPricePair(
  regularPrice: number,
  discountPrice?: number | null,
): boolean {
  if (!Number.isFinite(regularPrice) || regularPrice <= 0) {
    return false;
  }

  if (discountPrice === undefined || discountPrice === null) {
    return true;
  }

  return Number.isFinite(discountPrice) && discountPrice > 0 && discountPrice < regularPrice;
}

function validatePricePair(
  data: { regularPrice?: number; discountPrice?: number | null },
  ctx: z.RefinementCtx,
): void {
  if (
    data.regularPrice !== undefined &&
    data.discountPrice !== undefined &&
    data.discountPrice !== null &&
    data.discountPrice >= data.regularPrice
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["discountPrice"],
      message: "Discount price must be lower than the regular price.",
    });
  }
}

/**
 * Seller product submission payload. Seller identity, product identity, review state,
 * rejection reason, and status are server-owned and rejected by `.strict()`.
 */
export const productCreateSchema = z
  .object({
    name: productNameSchema,
    slug: optionalProductSlugSchema,
    categoryId: productCategoryIdSchema,
    shortDescription: productShortDescriptionSchema,
    fullDescription: productFullDescriptionSchema,
    thumbnail: productImageMetadataSchema,
    previewImages: productPreviewImagesSchema.optional().default([]),
    digitalFile: productDigitalFileMetadataSchema,
    regularPrice: productPriceSchema,
    discountPrice: createDiscountPriceSchema,
    tags: productTagsSchema,
    fileType: productFileTypeSchema,
    fileSize: productFileSizeSchema,
  })
  .strict()
  .superRefine(validatePricePair);

/** Partial seller update. Server-owned identity, status, and review fields are rejected. */
export const productUpdateSchema = z
  .object({
    name: productNameSchema.optional(),
    slug: optionalProductSlugSchema,
    categoryId: productCategoryIdSchema.optional(),
    shortDescription: productShortDescriptionSchema.optional(),
    fullDescription: productFullDescriptionSchema.optional(),
    thumbnail: productImageMetadataSchema.optional(),
    previewImages: productPreviewImagesSchema.optional(),
    digitalFile: productDigitalFileMetadataSchema.optional(),
    regularPrice: productPriceSchema.optional(),
    discountPrice: updateDiscountPriceSchema,
    tags: productTagsSchema.optional(),
    fileType: productFileTypeSchema.optional(),
    fileSize: productFileSizeSchema.optional(),
  })
  .strict()
  .superRefine(validatePricePair)
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update.",
    path: [],
  });

/** Admin rejection payload. Reviewer identity is derived from the authenticated request. */
export const productRejectSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, "Enter a rejection reason.")
      .max(
        PRODUCT_REJECTION_REASON_MAX_LENGTH,
        `Rejection reason must be ${PRODUCT_REJECTION_REASON_MAX_LENGTH} characters or fewer.`,
      ),
  })
  .strict();

/** Empty query values such as `?search=` are treated as omitted. */
function emptyQueryStringToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const optionalQueryText = (label: string, maxLength: number) =>
  z.preprocess(
    emptyQueryStringToUndefined,
    z
      .string()
      .trim()
      .max(maxLength, `${label} must be ${maxLength} characters or fewer.`)
      .optional(),
  );

const optionalQueryCategoryId = z.preprocess(
  emptyQueryStringToUndefined,
  z.string().trim().regex(OBJECT_ID_PATTERN, "Category must be a valid category ID.").optional(),
);

const optionalQueryPrice = (label: string) =>
  z.preprocess(
    emptyQueryStringToUndefined,
    z
      .union([
        z.number(),
        z
          .string()
          .trim()
          .regex(/^\d+(?:\.\d+)?$/, `${label} must be a non-negative number.`)
          .transform((value) => Number(value)),
      ])
      .refine(
        (value) => Number.isFinite(value) && value >= 0,
        `${label} must be a non-negative number.`,
      )
      .optional(),
  );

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

const optionalQuerySort = z.preprocess(
  emptyQueryStringToUndefined,
  z.enum(PUBLIC_PRODUCT_SORTS).optional(),
);

/**
 * Public catalog query parameters. Unknown keys (including status and sellerId) are rejected
 * so clients cannot request non-published products or scope results to a seller.
 */
export const publicProductQuerySchema = z
  .object({
    search: optionalQueryText("Search", PUBLIC_PRODUCT_SEARCH_MAX_LENGTH),
    categoryId: optionalQueryCategoryId,
    minPrice: optionalQueryPrice("Minimum price"),
    maxPrice: optionalQueryPrice("Maximum price"),
    sort: optionalQuerySort,
    page: optionalQueryPositiveInteger("Page"),
    limit: optionalQueryPositiveInteger("Limit", PUBLIC_PRODUCT_MAX_LIMIT),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.minPrice !== undefined &&
      data.maxPrice !== undefined &&
      data.maxPrice < data.minPrice
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["maxPrice"],
        message: "Maximum price must be greater than or equal to minimum price.",
      });
    }
  })
  .transform((data) => ({
    search: data.search,
    categoryId: data.categoryId,
    minPrice: data.minPrice,
    maxPrice: data.maxPrice,
    sort: data.sort ?? "newest",
    page: data.page ?? PUBLIC_PRODUCT_DEFAULT_PAGE,
    limit: data.limit ?? PUBLIC_PRODUCT_DEFAULT_LIMIT,
  }));

export type PublicProductQueryInput = z.input<typeof publicProductQuerySchema>;
export type PublicProductQueryData = z.output<typeof publicProductQuerySchema>;

export type ProductCreateInput = z.input<typeof productCreateSchema>;
export type ProductCreateData = z.output<typeof productCreateSchema>;
export type ProductUpdateInput = z.input<typeof productUpdateSchema>;
export type ProductUpdateData = z.output<typeof productUpdateSchema>;
export type ProductRejectInput = z.input<typeof productRejectSchema>;
export type ProductRejectData = z.output<typeof productRejectSchema>;
