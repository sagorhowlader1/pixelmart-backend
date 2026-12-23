/** Order lifecycle status. Payment status is tracked separately. */
export const ORDER_STATUSES = ["PENDING_PAYMENT", "COMPLETED", "CANCELLED"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Pending payment",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

/** Payment lifecycle status, independent from the order status. Orders are never
 * marked PAID by this application yet; payment integration arrives in a later task. */
export const PAYMENT_STATUSES = ["UNPAID", "PAID", "FAILED", "REFUNDED"] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  UNPAID: "Unpaid",
  PAID: "Paid",
  FAILED: "Payment failed",
  REFUNDED: "Refunded",
};

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === "string" && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

/** Status assigned when an order is created at checkout. */
export const NEW_ORDER_STATUS: OrderStatus = "PENDING_PAYMENT";

/** Payment status assigned when an order is created at checkout. */
export const NEW_PAYMENT_STATUS: PaymentStatus = "UNPAID";

export const ORDER_LIST_DEFAULT_PAGE = 1;
export const ORDER_LIST_DEFAULT_LIMIT = 12;
export const ORDER_LIST_MAX_LIMIT = 100;

/** Admin order-list defaults and limit cap. */
export const ADMIN_ORDER_DEFAULT_PAGE = 1;
export const ADMIN_ORDER_DEFAULT_LIMIT = 20;
export const ADMIN_ORDER_MAX_LIMIT = 100;

/** Idempotency keys are opaque client-generated identifiers (for example UUIDs). */
export const IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._-]+$/;
