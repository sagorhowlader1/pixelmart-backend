import {
  PAYMENT_CURRENCY,
  isStripePaidWebhookEventType,
  orderIdSchema,
  type AuthenticatedUser,
  type PaymentInitiationView,
  type PaymentWebhookOutcome,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import { logger } from "../common/logger.js";
import type { StripeConfig } from "../config/stripe.js";
import { isDuplicateKeyError, type OrderRepository } from "../repositories/order-repository.js";
import type { PaymentRepository } from "../repositories/payment-repository.js";
import {
  StripeGatewayError,
  isTrustedStripeCheckoutUrl,
  toMinorUnits,
  type StripeCheckoutSessionSummary,
  type StripeGateway,
} from "./stripe-client.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface PaymentWebhookResult {
  outcome: PaymentWebhookOutcome;
  orderId: string | null;
  checkoutSessionId: string | null;
  eventId: string | null;
  eventType: string | null;
}

export interface PaymentService {
  initiatePayment(buyer: AuthenticatedUser, orderId: string): Promise<PaymentInitiationView>;
  /**
   * Verifies a Stripe webhook signature over the exact raw body, then processes the
   * event. Throws ApiError 400 for invalid signatures and 503 when the webhook is
   * not configured; the payload is never trusted before verification.
   */
  handleWebhook(
    rawBody: Buffer | string,
    signature: string | null | undefined,
  ): Promise<PaymentWebhookResult>;
  /** Processes an already signature-verified Stripe event object. */
  handleWebhookEvent(event: unknown): Promise<PaymentWebhookResult>;
}

export interface PaymentServiceDependencies {
  orderRepository: OrderRepository;
  paymentRepository: PaymentRepository;
  gateway: StripeGateway | null;
  config: StripeConfig;
}

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return value;
}

/** Buyer identity is always derived from the authenticated request context. */
function assertBuyer(user: AuthenticatedUser): string {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "buyer") {
    throw new ApiError(403, "FORBIDDEN", "Only Buyer accounts can pay for orders.");
  }

  return assertObjectId(user.id, "Buyer ID");
}

function orderNotFound(): ApiError {
  return new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
}

function paymentNotConfigured(): ApiError {
  return new ApiError(
    503,
    "PAYMENT_NOT_CONFIGURED",
    "Payments are not configured. Try again later.",
  );
}

function normalizeCurrency(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringValue(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

interface ParsedCheckoutSession {
  id: string;
  paymentStatus: string | null;
  amountTotalMinor: number | null;
  currency: string | null;
  clientReferenceId: string | null;
  metadataOrderId: string | null;
  metadataBuyerId: string | null;
  paymentIntentId: string | null;
}

function parseCheckoutSession(raw: unknown): ParsedCheckoutSession | null {
  const session = asRecord(raw);
  const id = stringValue(session, "id");
  if (!session || !id) {
    return null;
  }

  const metadata = asRecord(session["metadata"]);
  const paymentIntent = session["payment_intent"];
  const paymentIntentRecord = asRecord(paymentIntent);
  const amountTotal = session["amount_total"];

  return {
    id,
    paymentStatus: stringValue(session, "payment_status"),
    amountTotalMinor:
      typeof amountTotal === "number" && Number.isFinite(amountTotal) ? amountTotal : null,
    currency: stringValue(session, "currency"),
    clientReferenceId: stringValue(session, "client_reference_id"),
    metadataOrderId: stringValue(metadata, "orderId"),
    metadataBuyerId: stringValue(metadata, "buyerId"),
    paymentIntentId:
      typeof paymentIntent === "string" && paymentIntent.trim() !== ""
        ? paymentIntent.trim()
        : stringValue(paymentIntentRecord, "id"),
  };
}

function isReusableOpenSession(
  summary: StripeCheckoutSessionSummary,
  expected: {
    checkoutSessionId: string;
    amount: number;
    currency: string;
    orderId: string;
    buyerId: string;
  },
): boolean {
  return (
    summary.id === expected.checkoutSessionId &&
    summary.status === "open" &&
    summary.paymentStatus === "unpaid" &&
    summary.url !== null &&
    isTrustedStripeCheckoutUrl(summary.url) &&
    summary.amountTotalMinor === toMinorUnits(expected.amount) &&
    normalizeCurrency(summary.currency) === normalizeCurrency(expected.currency) &&
    summary.metadata?.["orderId"] === expected.orderId &&
    summary.metadata?.["buyerId"] === expected.buyerId &&
    (summary.expiresAt === null || summary.expiresAt > Math.floor(Date.now() / 1000))
  );
}

export function createPaymentService(dependencies: PaymentServiceDependencies): PaymentService {
  const orderRepository = dependencies.orderRepository;
  const paymentRepository = dependencies.paymentRepository;
  const gateway = dependencies.gateway;
  const config = dependencies.config;

  async function handleWebhookEvent(eventInput: unknown): Promise<PaymentWebhookResult> {
    const event = asRecord(eventInput);
    const eventId = stringValue(event, "id");
    const eventType = stringValue(event, "type");
    const base = { eventId, eventType };

    if (!eventType || !isStripePaidWebhookEventType(eventType)) {
      return {
        outcome: "IGNORED",
        orderId: null,
        checkoutSessionId: null,
        ...base,
      };
    }

    const session = parseCheckoutSession(asRecord(event?.["data"])?.["object"]);
    if (!session) {
      logger.warn("Stripe webhook without a checkout session ignored", { eventType });
      return { outcome: "IGNORED", orderId: null, checkoutSessionId: null, ...base };
    }

    const checkoutSessionId = session.id;
    const hintedOrderId = session.metadataOrderId ?? session.clientReferenceId;

    // Only a fully paid session can fulfill an order. Async payment methods arrive
    // here unpaid and are completed later by checkout.session.async_payment_succeeded.
    if (session.paymentStatus !== "paid") {
      return { outcome: "UNPAID", orderId: hintedOrderId, checkoutSessionId, ...base };
    }

    const payment = await paymentRepository.findByCheckoutSessionId(checkoutSessionId);
    if (!payment) {
      logger.warn("Stripe webhook for unknown checkout session", { eventType, checkoutSessionId });
      return { outcome: "UNKNOWN_SESSION", orderId: hintedOrderId, checkoutSessionId, ...base };
    }

    const order = await orderRepository.findById(payment.orderId);
    if (!order) {
      logger.warn("Stripe webhook payment has no matching order", { eventType, checkoutSessionId });
      return {
        outcome: "UNKNOWN_SESSION",
        orderId: payment.orderId,
        checkoutSessionId,
        ...base,
      };
    }

    const matches =
      session.metadataOrderId === payment.orderId &&
      session.metadataBuyerId === payment.buyerId &&
      session.clientReferenceId === payment.orderId &&
      session.amountTotalMinor !== null &&
      session.amountTotalMinor === toMinorUnits(payment.amount) &&
      session.amountTotalMinor === toMinorUnits(order.total) &&
      normalizeCurrency(session.currency) === normalizeCurrency(payment.currency) &&
      normalizeCurrency(session.currency) === normalizeCurrency(order.currency);

    if (!matches) {
      logger.warn("Stripe webhook session mismatch", { eventType, checkoutSessionId });
      return { outcome: "MISMATCH", orderId: order.id, checkoutSessionId, ...base };
    }

    // One PaymentIntent may fulfill only one payment attempt/order.
    if (session.paymentIntentId) {
      const existing = await paymentRepository.findByPaymentIntentId(session.paymentIntentId);
      if (existing && existing.id !== payment.id) {
        logger.warn("Stripe webhook PaymentIntent already used by another attempt", {
          eventType,
          checkoutSessionId,
        });
        return { outcome: "MISMATCH", orderId: order.id, checkoutSessionId, ...base };
      }
    }

    if (payment.status === "SUCCESS") {
      if (order.paymentStatus === "PAID") {
        return { outcome: "ALREADY_PAID", orderId: order.id, checkoutSessionId, ...base };
      }
      const paidOrder = await orderRepository.markPaidIfPayable(order.id, {
        amount: payment.amount,
        currency: order.currency,
      });
      if (paidOrder) {
        return { outcome: "PAID", orderId: order.id, checkoutSessionId, ...base };
      }
      const refreshed = await orderRepository.findById(order.id);
      return {
        outcome: refreshed?.paymentStatus === "PAID" ? "ALREADY_PAID" : "MISMATCH",
        orderId: order.id,
        checkoutSessionId,
        ...base,
      };
    }

    let succeeded: Awaited<ReturnType<PaymentRepository["markSuccess"]>>;
    try {
      succeeded = await paymentRepository.markSuccess(checkoutSessionId, {
        paymentIntentId: session.paymentIntentId,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        logger.warn("Stripe webhook PaymentIntent uniqueness conflict", {
          eventType,
          checkoutSessionId,
        });
        return { outcome: "MISMATCH", orderId: order.id, checkoutSessionId, ...base };
      }
      throw error;
    }

    // A second paid session for an already-paid order is recorded on its attempt
    // but must never fulfill the order a second time.
    if (order.paymentStatus === "PAID") {
      return { outcome: "ALREADY_PAID", orderId: order.id, checkoutSessionId, ...base };
    }

    if (!succeeded) {
      // A concurrent delivery recorded the success first; converge via the order.
      const paidOrder = await orderRepository.markPaidIfPayable(order.id, {
        amount: payment.amount,
        currency: order.currency,
      });
      if (paidOrder) {
        return { outcome: "PAID", orderId: order.id, checkoutSessionId, ...base };
      }
      const refreshed = await orderRepository.findById(order.id);
      return {
        outcome: refreshed?.paymentStatus === "PAID" ? "ALREADY_PAID" : "MISMATCH",
        orderId: order.id,
        checkoutSessionId,
        ...base,
      };
    }

    const paidOrder = await orderRepository.markPaidIfPayable(order.id, {
      amount: payment.amount,
      currency: order.currency,
    });

    if (!paidOrder) {
      const refreshed = await orderRepository.findById(order.id);
      return {
        outcome: refreshed?.paymentStatus === "PAID" ? "ALREADY_PAID" : "MISMATCH",
        orderId: order.id,
        checkoutSessionId,
        ...base,
      };
    }

    return { outcome: "PAID", orderId: order.id, checkoutSessionId, ...base };
  }

  return {
    async initiatePayment(buyer, orderIdInput) {
      const buyerId = assertBuyer(buyer);
      const orderId = orderIdSchema.parse(orderIdInput);

      if (!gateway) {
        throw paymentNotConfigured();
      }

      const order = await orderRepository.findById(orderId);

      // Another buyer's order is indistinguishable from a missing one.
      if (!order || order.buyerId.toLowerCase() !== buyerId.toLowerCase()) {
        throw orderNotFound();
      }

      const currency = normalizeCurrency(config.currency) || PAYMENT_CURRENCY;

      if (normalizeCurrency(order.currency) !== currency) {
        throw new ApiError(
          409,
          "PAYMENT_CURRENCY_MISMATCH",
          "This order currency cannot be paid through Stripe right now.",
        );
      }

      if (
        order.paymentStatus === "PAID" ||
        (order.paymentStatus !== "UNPAID" && order.paymentStatus !== "FAILED")
      ) {
        throw new ApiError(409, "ORDER_ALREADY_PAID", "This order has already been paid.");
      }

      if (order.orderStatus !== "PENDING_PAYMENT") {
        throw new ApiError(409, "ORDER_NOT_PAYABLE", "This order cannot be paid right now.");
      }

      if (!Number.isFinite(order.total) || Math.round(order.total * 100) <= 0) {
        throw new ApiError(400, "INVALID_TOTAL", "Order total must be greater than zero.");
      }

      // Reuse a still-open Stripe session instead of piling up conflicting ones
      // when the buyer retries. Expired/changed sessions fall through to a new one.
      const latest = await paymentRepository.findLatestByOrderId(order.id);
      if (latest?.status === "INITIATED" && latest.checkoutSessionId) {
        try {
          const summary = await gateway.retrieveCheckoutSession(latest.checkoutSessionId);
          if (
            isReusableOpenSession(summary, {
              checkoutSessionId: latest.checkoutSessionId,
              amount: latest.amount,
              currency: latest.currency,
              orderId: order.id,
              buyerId,
            })
          ) {
            return {
              orderId: order.id,
              checkoutSessionId: latest.checkoutSessionId,
              amount: latest.amount,
              currency: latest.currency,
              gatewayUrl: summary.url as string,
            };
          }
        } catch {
          // Retrieval failed (network/unknown session): create a fresh session.
        }
      }

      const lineItems = order.items.map((item) => ({
        name: item.name,
        unitAmountMinor: toMinorUnits(item.unitPrice),
        quantity: item.quantity,
      }));
      const lineTotalMinor = lineItems.reduce(
        (sum, item) => sum + item.unitAmountMinor * item.quantity,
        0,
      );
      if (
        lineItems.length === 0 ||
        lineItems.some(
          (item) =>
            !Number.isInteger(item.quantity) ||
            item.quantity < 1 ||
            !Number.isInteger(item.unitAmountMinor) ||
            item.unitAmountMinor <= 0,
        ) ||
        lineTotalMinor !== toMinorUnits(order.total)
      ) {
        throw new ApiError(400, "INVALID_TOTAL", "Order total must be greater than zero.");
      }

      const amount = order.total;
      const payment = await paymentRepository.create({
        orderId: order.id,
        buyerId,
        amount,
        currency,
        status: "INITIATED",
      });

      let session: { id: string; url: string };
      try {
        session = await gateway.createCheckoutSession({
          lineItems,
          currency,
          successUrl:
            `${config.webOrigin}/orders/${encodeURIComponent(order.id)}` +
            `?payment=success&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${config.webOrigin}/orders/${encodeURIComponent(order.id)}?payment=cancelled`,
          orderId: order.id,
          buyerId,
          customerEmail: buyer.email ?? null,
          idempotencyKey: payment.id,
        });
      } catch {
        await paymentRepository
          .markUnsuccessfulById(payment.id, "FAILED", "gateway initiation failed")
          .catch(() => null);
        await orderRepository.markPaymentFailedIfPayable(order.id).catch(() => null);
        logger.warn("Stripe Checkout initiation failed", {
          orderId: order.id,
          paymentId: payment.id,
        });
        throw new ApiError(502, "PAYMENT_INIT_FAILED", "Payment could not be started. Try again.");
      }

      const initiated = await paymentRepository
        .markInitiated(payment.id, session.id)
        .catch(() => null);
      if (!initiated) {
        await paymentRepository
          .markUnsuccessfulById(payment.id, "FAILED", "gateway initiation failed")
          .catch(() => null);
        await orderRepository.markPaymentFailedIfPayable(order.id).catch(() => null);
        logger.warn("Stripe Checkout session could not be recorded", {
          orderId: order.id,
          paymentId: payment.id,
        });
        throw new ApiError(502, "PAYMENT_INIT_FAILED", "Payment could not be started. Try again.");
      }

      return {
        orderId: order.id,
        checkoutSessionId: session.id,
        amount,
        currency,
        gatewayUrl: session.url,
      };
    },

    async handleWebhook(rawBody, signature) {
      if (!signature || signature.trim() === "") {
        throw new ApiError(400, "INVALID_WEBHOOK_SIGNATURE", "Missing Stripe-Signature header.");
      }
      if (!gateway || !config.webhookSecret) {
        throw paymentNotConfigured();
      }

      let event: unknown;
      try {
        event = gateway.constructWebhookEvent(rawBody, signature);
      } catch (error) {
        if (error instanceof StripeGatewayError && error.code === "NOT_CONFIGURED") {
          throw paymentNotConfigured();
        }
        throw new ApiError(400, "INVALID_WEBHOOK_SIGNATURE", "Invalid Stripe webhook signature.");
      }

      return handleWebhookEvent(event);
    },

    handleWebhookEvent,
  };
}
