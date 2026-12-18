export const SELLER_APPLICATION_STATUSES = ["pending", "approved", "rejected"] as const;

export type SellerApplicationStatus = (typeof SELLER_APPLICATION_STATUSES)[number];

export const ACTIVE_SELLER_APPLICATION_STATUSES: readonly SellerApplicationStatus[] = [
  "pending",
  "approved",
];

export const EDITABLE_SELLER_APPLICATION_STATUSES: readonly SellerApplicationStatus[] = [
  "pending",
  "rejected",
];

export const SELLER_APPLICATION_STATUS_LABELS: Record<SellerApplicationStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

export const SELLER_APPLICATION_CATEGORIES = [
  "design",
  "development",
  "templates",
  "photography",
  "music",
  "writing",
  "other",
] as const;

export type SellerApplicationCategory = (typeof SELLER_APPLICATION_CATEGORIES)[number];

export const SELLER_APPLICATION_CATEGORY_LABELS: Record<SellerApplicationCategory, string> = {
  design: "Design",
  development: "Development",
  templates: "Templates",
  photography: "Photography",
  music: "Music",
  writing: "Writing",
  other: "Other",
};

export function isSellerApplicationStatus(value: unknown): value is SellerApplicationStatus {
  return (
    typeof value === "string" &&
    (SELLER_APPLICATION_STATUSES as readonly string[]).includes(value)
  );
}

export function isSellerApplicationCategory(value: unknown): value is SellerApplicationCategory {
  return (
    typeof value === "string" &&
    (SELLER_APPLICATION_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isActiveSellerApplicationStatus(status: SellerApplicationStatus): boolean {
  return ACTIVE_SELLER_APPLICATION_STATUSES.includes(status);
}

export function canEditSellerApplication(status: SellerApplicationStatus): boolean {
  return EDITABLE_SELLER_APPLICATION_STATUSES.includes(status);
}
