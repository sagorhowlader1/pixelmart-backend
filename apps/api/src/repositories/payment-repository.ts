import {
  PAYMENT_CURRENCY,
  isPaymentAttemptStatus,
  type PaymentAttemptStatus,
} from "@pixelmart/shared";
import { ObjectId, type Collection } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { PaymentDocument } from "../types/payment-documents.js";

const PAYMENT_COLLECTION = "payments";

/** Internal payment-attempt record. Stripe identifiers stay server-side. */
export interface PaymentRecord {
  id: string;
  orderId: string;
  buyerId: string;
  /** Stripe Checkout Session id; null until the session has been created. */
  checkoutSessionId: string | null;
  /** Stripe PaymentIntent id recorded after verified payment. */
  paymentIntentId: string | null;
  amount: number;
  currency: string;
  status: PaymentAttemptStatus;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  paidAt: Date | null;
}

export interface PaymentCreateRecord {
  orderId: string;
  buyerId: string;
  amount: number;
  currency: string;
  status: PaymentAttemptStatus;
}

export interface PaymentSuccessRecord {
  paymentIntentId: string | null;
}

export interface PaymentRepositoryDependencies {
  /** Lazy accessor keeps collection lookups out of module import time. */
  payments?: () => Collection<PaymentDocument>;
}

export interface PaymentRepository {
  ensureIndexes(): Promise<void>;
  create(data: PaymentCreateRecord): Promise<PaymentRecord>;
  findByCheckoutSessionId(checkoutSessionId: string): Promise<PaymentRecord | null>;
  findByPaymentIntentId(paymentIntentId: string): Promise<PaymentRecord | null>;
  findLatestByOrderId(orderId: string): Promise<PaymentRecord | null>;
  /** Records the Stripe Checkout Session id after a successful creation call. */
  markInitiated(paymentId: string, checkoutSessionId: string): Promise<PaymentRecord | null>;
  /**
   * Atomically transitions a non-success attempt to SUCCESS. Returns null when the
   * attempt is unknown or already SUCCESS, so repeated webhook deliveries converge
   * without duplicate effects.
   */
  markSuccess(
    checkoutSessionId: string,
    success: PaymentSuccessRecord,
  ): Promise<PaymentRecord | null>;
  /** Atomically transitions a non-success attempt to FAILED/CANCELLED. Never overrides SUCCESS. */
  markUnsuccessfulById(
    paymentId: string,
    status: "FAILED" | "CANCELLED",
    failureReason: string | null,
  ): Promise<PaymentRecord | null>;
}

function toObjectId(id: string, label: string): ObjectId {
  if (!ObjectId.isValid(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return new ObjectId(id);
}

function invalidStoredDocument(): never {
  throw new ApiError(500, "INVALID_PAYMENT", "Stored payment data is invalid.");
}

function isNonNegativeFinite(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNullableString(value: unknown): boolean {
  return value === null || value === undefined || typeof value === "string";
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function toPaymentRecord(document: PaymentDocument | null): PaymentRecord | null {
  if (!document) {
    return null;
  }

  if (
    !(document.orderId instanceof ObjectId) ||
    !(document.buyerId instanceof ObjectId) ||
    !isNullableString(document.checkoutSessionId) ||
    !isNullableString(document.paymentIntentId) ||
    !isNonNegativeFinite(document.amount) ||
    typeof document.currency !== "string" ||
    document.currency.trim() === "" ||
    !isPaymentAttemptStatus(document.status) ||
    !isNullableString(document.failureReason) ||
    !(document.createdAt instanceof Date) ||
    !(document.updatedAt instanceof Date) ||
    !(
      document.paidAt === null ||
      document.paidAt === undefined ||
      document.paidAt instanceof Date
    ) ||
    !(
      document.validatedAt === null ||
      document.validatedAt === undefined ||
      document.validatedAt instanceof Date
    )
  ) {
    invalidStoredDocument();
  }

  return {
    id: document._id.toHexString(),
    orderId: document.orderId.toHexString(),
    buyerId: document.buyerId.toHexString(),
    // Legacy gateway documents have no Stripe session; they can never be reused
    // or matched by a Stripe webhook.
    checkoutSessionId: nullableString(document.checkoutSessionId),
    paymentIntentId: nullableString(document.paymentIntentId),
    amount: document.amount,
    currency: document.currency,
    status: document.status,
    failureReason: nullableString(document.failureReason),
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    paidAt: document.paidAt ?? document.validatedAt ?? null,
  };
}

export function createPaymentRepository(
  dependencies: PaymentRepositoryDependencies = {},
): PaymentRepository {
  const payments =
    dependencies.payments ?? (() => getCollection<PaymentDocument>(PAYMENT_COLLECTION));

  return {
    async ensureIndexes(): Promise<void> {
      await payments().createIndexes([
        {
          key: { checkoutSessionId: 1 },
          name: "payment_checkout_session_unique",
          unique: true,
          partialFilterExpression: { checkoutSessionId: { $type: "string" } },
        },
        {
          key: { paymentIntentId: 1 },
          name: "payment_intent_unique",
          unique: true,
          partialFilterExpression: { paymentIntentId: { $type: "string" } },
        },
        { key: { orderId: 1, createdAt: -1, _id: -1 }, name: "payment_order_created_at" },
        { key: { buyerId: 1, createdAt: -1 }, name: "payment_buyer_created_at" },
      ]);
    },

    async create(data: PaymentCreateRecord): Promise<PaymentRecord> {
      const now = new Date();
      const document: PaymentDocument = {
        _id: new ObjectId(),
        orderId: toObjectId(data.orderId, "Order ID"),
        buyerId: toObjectId(data.buyerId, "Buyer ID"),
        checkoutSessionId: null,
        paymentIntentId: null,
        amount: data.amount,
        currency: data.currency || PAYMENT_CURRENCY,
        status: data.status,
        failureReason: null,
        createdAt: now,
        updatedAt: now,
        paidAt: null,
      };

      await payments().insertOne(document);

      const record = toPaymentRecord(document);
      if (!record) {
        invalidStoredDocument();
      }

      return record;
    },

    async findByCheckoutSessionId(checkoutSessionId: string): Promise<PaymentRecord | null> {
      const document = await payments().findOne({ checkoutSessionId });
      return toPaymentRecord(document);
    },

    async findByPaymentIntentId(paymentIntentId: string): Promise<PaymentRecord | null> {
      const document = await payments().findOne({ paymentIntentId });
      return toPaymentRecord(document);
    },

    async findLatestByOrderId(orderId: string): Promise<PaymentRecord | null> {
      const document = await payments()
        .find({ orderId: toObjectId(orderId, "Order ID") })
        .sort({ createdAt: -1, _id: -1 })
        .limit(1)
        .next();

      return toPaymentRecord(document);
    },

    async markInitiated(
      paymentId: string,
      checkoutSessionId: string,
    ): Promise<PaymentRecord | null> {
      const document = await payments().findOneAndUpdate(
        { _id: toObjectId(paymentId, "Payment ID"), status: "INITIATED" },
        { $set: { checkoutSessionId, updatedAt: new Date() } },
        { returnDocument: "after" },
      );

      return toPaymentRecord(document);
    },

    async markSuccess(
      checkoutSessionId: string,
      success: PaymentSuccessRecord,
    ): Promise<PaymentRecord | null> {
      const now = new Date();
      const document = await payments().findOneAndUpdate(
        { checkoutSessionId, status: { $in: ["INITIATED", "FAILED", "CANCELLED"] } },
        {
          $set: {
            status: "SUCCESS",
            paymentIntentId: success.paymentIntentId,
            failureReason: null,
            paidAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      return toPaymentRecord(document);
    },

    async markUnsuccessfulById(
      paymentId: string,
      status: "FAILED" | "CANCELLED",
      failureReason: string | null,
    ): Promise<PaymentRecord | null> {
      const document = await payments().findOneAndUpdate(
        {
          _id: toObjectId(paymentId, "Payment ID"),
          status: { $in: ["INITIATED", "FAILED", "CANCELLED"] },
        },
        { $set: { status, failureReason, updatedAt: new Date() } },
        { returnDocument: "after" },
      );

      return toPaymentRecord(document);
    },
  };
}

export const paymentRepository = createPaymentRepository();
