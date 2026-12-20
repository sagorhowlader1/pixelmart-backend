import type { PaymentAttemptStatus } from "@pixelmart/shared";
import type { Document, ObjectId } from "mongodb";

/**
 * One Stripe Checkout payment attempt for an order. Never exposed raw to clients.
 * Fields from the previous gateway integration are optional so legacy documents
 * remain readable (they are ignored for payments — only Stripe sessions can pay).
 */
export interface PaymentDocument extends Document {
  _id: ObjectId;
  orderId: ObjectId;
  buyerId: ObjectId;
  /** Stripe Checkout Session id (`cs_...`); null until Stripe creates the session. */
  checkoutSessionId?: string | null;
  /** Stripe PaymentIntent id (`pi_...`) once payment is verified; unique when set. */
  paymentIntentId?: string | null;
  amount: number;
  currency: string;
  status: PaymentAttemptStatus;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Set when a verified Stripe webhook marks the attempt SUCCESS. */
  paidAt?: Date | null;
  // Legacy gateway fields (read-only tolerance for pre-Stripe documents).
  tranId?: string;
  sessionKey?: string | null;
  valId?: string | null;
  bankTranId?: string | null;
  cardType?: string | null;
  validatedAt?: Date | null;
}
