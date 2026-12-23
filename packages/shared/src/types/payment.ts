/** Safe payment-initiation result returned to the buyer. Contains no gateway credentials. */
export interface PaymentInitiationView {
  orderId: string;
  /** Stripe Checkout Session id (`cs_...`) backing this payment attempt. */
  checkoutSessionId: string;
  amount: number;
  currency: string;
  /** Stripe-hosted Checkout URL the browser should be redirected to. */
  gatewayUrl: string;
}

/** Outcome category for a processed Stripe webhook event. */
export type PaymentWebhookOutcome =
  "PAID" | "ALREADY_PAID" | "UNPAID" | "IGNORED" | "MISMATCH" | "UNKNOWN_SESSION";

/** Buyer-facing hint derived from the post-payment return, never from URL parameters alone. */
export type PaymentReturnHint = "success" | "failed" | "cancelled" | "pending";

/** Buyer identity included in admin payment views (name/email only; no secrets). */
export interface AdminPaymentBuyer {
  id: string;
  name: string;
  email: string;
}

/** Safe gateway/provider label for admin views (never secrets). */
export type AdminPaymentGateway = "stripe";

/** Summary row for admin payment listings (alias of AdminPaymentSummary). */
export type AdminPaymentListItem = AdminPaymentSummary;

/** Pagination metadata shared by admin payment listings. */
export interface AdminPaymentPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/** Summary row for admin payment listings. */
export interface AdminPaymentSummary {
  id: string;
  orderId: string;
  buyer: AdminPaymentBuyer;
  gateway: AdminPaymentGateway;
  amount: number;
  currency: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
}

/** Admin payment detail, including the latest related order summary and a payment reference. */
export interface AdminPaymentDetail extends AdminPaymentSummary {
  /** Stripe Checkout Session id (null when not yet created); not a secret. */
  checkoutSessionId: string | null;
  /** Stripe PaymentIntent id (null until verified); not a secret. */
  paymentIntentId: string | null;
  failureReason: string | null;
  updatedAt: string;
  /** Minimal linked-order summary when resolvable; null if the order is missing. */
  order: {
    id: string;
    status: string;
    total: number;
    currency: string;
  } | null;
}

/** Paginated admin payment list response. */
export interface AdminPaymentListResult {
  payments: AdminPaymentSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}
