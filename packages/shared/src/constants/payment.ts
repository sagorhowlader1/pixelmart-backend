/**
 * Default payment currency for PixelMart orders. Stripe must be configured with the
 * same currency (and the Stripe account must support it); mismatches fail safely
 * instead of charging a different amount/currency than the stored order.
 */
export const PAYMENT_CURRENCY = "BDT";

/** Sole payment provider used by PixelMart. */
export const PAYMENT_PROVIDER = "stripe" as const;

/** Internal lifecycle of one Stripe Checkout payment attempt. */
export const PAYMENT_ATTEMPT_STATUSES = ["INITIATED", "SUCCESS", "FAILED", "CANCELLED"] as const;

export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number];

export function isPaymentAttemptStatus(value: unknown): value is PaymentAttemptStatus {
  return (
    typeof value === "string" && (PAYMENT_ATTEMPT_STATUSES as readonly string[]).includes(value)
  );
}

/** Stripe webhook event types that can mark an order paid (after full verification). */
export const STRIPE_PAID_WEBHOOK_EVENT_TYPES = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
] as const;

export type StripePaidWebhookEventType = (typeof STRIPE_PAID_WEBHOOK_EVENT_TYPES)[number];

export function isStripePaidWebhookEventType(value: unknown): value is StripePaidWebhookEventType {
  return (
    typeof value === "string" &&
    (STRIPE_PAID_WEBHOOK_EVENT_TYPES as readonly string[]).includes(value)
  );
}

/** Order statuses that may start (or retry) a payment attempt. */
export const PAYABLE_ORDER_STATUS = "PENDING_PAYMENT" as const;

/** Payment statuses from which a new payment attempt may be started. */
export const PAYABLE_PAYMENT_STATUSES = ["UNPAID", "FAILED"] as const;

/** Admin payment-list defaults and limit cap. */
export const ADMIN_PAYMENT_DEFAULT_PAGE = 1;
export const ADMIN_PAYMENT_DEFAULT_LIMIT = 20;
export const ADMIN_PAYMENT_MAX_LIMIT = 100;
