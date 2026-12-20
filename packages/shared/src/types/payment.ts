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
