/** Builds a URL-safe slug from a category name. Returns "" when no ASCII slug can be derived. */
export function toCategorySlug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Case-insensitive key used to prevent duplicate category names. */
export function toCategoryNameKey(value: string): string {
  return value.trim().toLowerCase();
}
