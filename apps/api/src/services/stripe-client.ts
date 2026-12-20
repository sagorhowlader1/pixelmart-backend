import Stripe from "stripe";

/**
 * Thin wrapper around the official Stripe Node.js SDK (`stripe` package).
 * Only the calls PixelMart needs are exposed, with narrow summary types so the
 * payment service can be unit-tested with a mocked gateway. Credentials are sent
 * only to Stripe over HTTPS and never logged or returned.
 */
export interface StripeCheckoutLineItemInput {
  name: string;
  /** Unit amount in the currency's minor units (cents for BDT). */
  unitAmountMinor: number;
  quantity: number;
}

export interface StripeCreateCheckoutInput {
  lineItems: StripeCheckoutLineItemInput[];
  /** Canonical uppercase currency (e.g. "BDT"); sent to Stripe lowercase. */
  currency: string;
  successUrl: string;
  cancelUrl: string;
  orderId: string;
  buyerId: string;
  customerEmail?: string | null;
  /** Stable key so a retried creation for the same attempt cannot duplicate a session. */
  idempotencyKey: string;
}

export interface StripeCheckoutSessionSummary {
  id: string;
  url: string | null;
  status: string | null;
  /** Stripe `payment_status`: "paid" | "unpaid" | "no_payment_required". */
  paymentStatus: string | null;
  /** Total charged, in minor units, or null when Stripe did not report one. */
  amountTotalMinor: number | null;
  /** Currency reported by Stripe (lowercase, e.g. "bdt"). */
  currency: string | null;
  clientReferenceId: string | null;
  metadata: Record<string, string> | null;
  paymentIntentId: string | null;
  /** Unix seconds when the session expires, or null when unspecified. */
  expiresAt: number | null;
}

export interface StripeGateway {
  createCheckoutSession(input: StripeCreateCheckoutInput): Promise<{ id: string; url: string }>;
  retrieveCheckoutSession(id: string): Promise<StripeCheckoutSessionSummary>;
  /**
   * Verifies a webhook delivery against `STRIPE_WEBHOOK_SECRET` and returns the
   * parsed event. Throws a sanitized {@link StripeGatewayError} on bad signatures
   * or missing configuration; callers must not process the payload in that case.
   */
  constructWebhookEvent(rawBody: Buffer | string, signature: string): unknown;
}

export type StripeGatewayErrorCode = "NOT_CONFIGURED" | "INVALID_SIGNATURE" | "GATEWAY_ERROR";

export class StripeGatewayError extends Error {
  public readonly code: StripeGatewayErrorCode;

  public constructor(code: StripeGatewayErrorCode, message: string) {
    super(message);
    this.name = "StripeGatewayError";
    this.code = code;
  }
}

/** Converts a major-unit amount (e.g. BDT 78.00) to integer minor units (7800). */
export function toMinorUnits(amountMajor: number): number {
  return Math.round(amountMajor * 100);
}

/** Minimal structural view of the Stripe SDK surface used here (allows test fakes). */
export interface StripeLike {
  checkout: {
    sessions: {
      create(
        params: Record<string, unknown>,
        options?: { idempotencyKey?: string },
      ): Promise<{ id?: unknown; url?: unknown }>;
      retrieve(id: string): Promise<Record<string, unknown>>;
    };
  };
  webhooks: {
    constructEvent(payload: Buffer | string, signature: string, secret: string): unknown;
  };
}

export interface StripeClientConfig {
  secretKey: string;
  webhookSecret?: string | null;
  /** Injectable SDK instance for tests; defaults to the real Stripe client. */
  stripe?: StripeLike;
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function numberField(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function paymentIntentIdField(record: Record<string, unknown>): string | null {
  const value = record["payment_intent"];
  if (typeof value === "string" && value.trim() !== "") {
    return value.trim();
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return stringField(value as Record<string, unknown>, "id");
  }
  return null;
}

function metadataField(record: Record<string, unknown>): Record<string, string> | null {
  const value = record["metadata"];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const metadata: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== "string") {
      return null;
    }
    metadata[key] = entry;
  }
  return metadata;
}

/** Maps a raw Stripe Checkout Session object to the narrow summary PixelMart uses. */
export function summarizeCheckoutSession(raw: unknown): StripeCheckoutSessionSummary {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new StripeGatewayError("GATEWAY_ERROR", "Stripe returned an invalid checkout session.");
  }
  const record = raw as Record<string, unknown>;
  const id = stringField(record, "id");
  if (!id) {
    throw new StripeGatewayError("GATEWAY_ERROR", "Stripe returned an invalid checkout session.");
  }

  return {
    id,
    url: stringField(record, "url"),
    status: stringField(record, "status"),
    paymentStatus: stringField(record, "payment_status"),
    amountTotalMinor: numberField(record, "amount_total"),
    currency: stringField(record, "currency"),
    clientReferenceId: stringField(record, "client_reference_id"),
    metadata: metadataField(record),
    paymentIntentId: paymentIntentIdField(record),
    expiresAt: numberField(record, "expires_at"),
  };
}

/** True only for HTTPS URLs on a Stripe host. */
export function isTrustedStripeCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "checkout.stripe.com" || url.hostname.endsWith(".stripe.com"))
    );
  } catch {
    return false;
  }
}

export function createStripeClient(config: StripeClientConfig): StripeGateway {
  const stripe: StripeLike =
    config.stripe ?? (new Stripe(config.secretKey) as unknown as StripeLike);
  const webhookSecret = config.webhookSecret ?? null;

  async function createCheckoutSession(
    input: StripeCreateCheckoutInput,
  ): Promise<{ id: string; url: string }> {
    const currency = input.currency.trim().toLowerCase();
    const params: Record<string, unknown> = {
      mode: "payment",
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: input.orderId,
      line_items: input.lineItems.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency,
          unit_amount: item.unitAmountMinor,
          product_data: {
            name: item.name.trim().slice(0, 250) || "PixelMart order",
          },
        },
      })),
      metadata: { orderId: input.orderId, buyerId: input.buyerId },
      payment_intent_data: {
        metadata: { orderId: input.orderId, buyerId: input.buyerId },
      },
    };
    if (input.customerEmail && input.customerEmail.trim() !== "") {
      params["customer_email"] = input.customerEmail.trim();
    }

    let session: { id?: unknown; url?: unknown };
    try {
      session = await stripe.checkout.sessions.create(params, {
        idempotencyKey: input.idempotencyKey,
      });
    } catch {
      throw new StripeGatewayError("GATEWAY_ERROR", "Stripe could not create a payment session.");
    }

    const id = typeof session?.id === "string" ? session.id.trim() : "";
    const url = typeof session?.url === "string" ? session.url.trim() : "";
    if (!id || !url || !isTrustedStripeCheckoutUrl(url)) {
      throw new StripeGatewayError("GATEWAY_ERROR", "Stripe returned an invalid checkout session.");
    }

    return { id, url };
  }

  async function retrieveCheckoutSession(id: string): Promise<StripeCheckoutSessionSummary> {
    let raw: Record<string, unknown>;
    try {
      raw = await stripe.checkout.sessions.retrieve(id);
    } catch {
      throw new StripeGatewayError(
        "GATEWAY_ERROR",
        "Stripe checkout session could not be retrieved.",
      );
    }
    return summarizeCheckoutSession(raw);
  }

  function constructWebhookEvent(rawBody: Buffer | string, signature: string): unknown {
    if (!webhookSecret) {
      throw new StripeGatewayError(
        "NOT_CONFIGURED",
        "Stripe webhook verification is not configured.",
      );
    }
    try {
      return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch {
      throw new StripeGatewayError("INVALID_SIGNATURE", "Invalid Stripe webhook signature.");
    }
  }

  return { createCheckoutSession, retrieveCheckoutSession, constructWebhookEvent };
}
