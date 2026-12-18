export const USER_ROLES = ["admin", "seller", "buyer"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const DEFAULT_USER_ROLE: UserRole = "buyer";

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  seller: "Seller",
  buyer: "Buyer",
};

export const AUTH_COOKIE_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export const AUTH_JWT_LIFETIME = "15m";
