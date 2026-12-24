export const PRODUCT_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "PUBLISHED",
  "REJECTED",
  "ARCHIVED",
] as const;

export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** Newly submitted products always enter review; sellers cannot choose another status. */
export const NEW_PRODUCT_STATUS: ProductStatus = "PENDING_REVIEW";

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  DRAFT: "Draft",
  PENDING_REVIEW: "Pending review",
  PUBLISHED: "Published",
  REJECTED: "Rejected",
  ARCHIVED: "Archived",
};

export function isProductStatus(value: unknown): value is ProductStatus {
  return typeof value === "string" && (PRODUCT_STATUSES as readonly string[]).includes(value);
}

export const PRODUCT_NAME_MAX_LENGTH = 150;
export const PRODUCT_SLUG_MIN_LENGTH = 2;
export const PRODUCT_SLUG_MAX_LENGTH = 120;
export const PRODUCT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PRODUCT_SHORT_DESCRIPTION_MAX_LENGTH = 500;
export const PRODUCT_FULL_DESCRIPTION_MAX_LENGTH = 10_000;
export const PRODUCT_TAGS_MAX_COUNT = 20;
export const PRODUCT_TAG_MAX_LENGTH = 50;
export const PRODUCT_PREVIEW_IMAGES_MAX_COUNT = 10;
export const PRODUCT_FILE_TYPE_MAX_LENGTH = 100;
export const PRODUCT_STORAGE_KEY_MAX_LENGTH = 500;
export const PRODUCT_FILE_NAME_MAX_LENGTH = 255;
export const PRODUCT_IMAGE_MIME_TYPE_MAX_LENGTH = 100;
export const PRODUCT_IMAGE_ALT_MAX_LENGTH = 200;
export const PRODUCT_IMAGE_UPLOAD_FIELD_NAME = "image";
export const PRODUCT_IMAGE_MAX_SIZE_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PRODUCT_REJECTION_REASON_MAX_LENGTH = 1000;

/** Public catalog sort options. Values are validated by the shared query schema. */
export const PUBLIC_PRODUCT_SORTS = [
  "newest",
  "oldest",
  "price-asc",
  "price-desc",
  "popular",
] as const;

export type PublicProductSort = (typeof PUBLIC_PRODUCT_SORTS)[number];

export const PUBLIC_PRODUCT_SORT_LABELS: Record<PublicProductSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
  popular: "Most popular",
};

export const PUBLIC_PRODUCT_SEARCH_MAX_LENGTH = 100;
export const PUBLIC_PRODUCT_DEFAULT_PAGE = 1;
export const PUBLIC_PRODUCT_DEFAULT_LIMIT = 12;
export const PUBLIC_PRODUCT_MAX_LIMIT = 100;

export function isPublicProductSort(value: unknown): value is PublicProductSort {
  return typeof value === "string" && (PUBLIC_PRODUCT_SORTS as readonly string[]).includes(value);
}

export type ProductImageMimeType = (typeof PRODUCT_IMAGE_ALLOWED_MIME_TYPES)[number];

export function isProductImageMimeType(value: unknown): value is ProductImageMimeType {
  return (
    typeof value === "string" &&
    (PRODUCT_IMAGE_ALLOWED_MIME_TYPES as readonly string[]).includes(value)
  );
}
