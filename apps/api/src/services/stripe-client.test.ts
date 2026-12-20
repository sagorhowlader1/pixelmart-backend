import { describe, expect, it, vi } from "vitest";

import {
  StripeGatewayError,
  createStripeClient,
  summarizeCheckoutSession,
  toMinorUnits,
  type StripeCreateCheckoutInput,
  type StripeLike,
} from "./stripe-client.js";

const SECRET = "sk_test_fake_secret_value";
const WEBHOOK_SECRET = "whsec_fake_secret_value";

function createInput(
  overrides: Partial<StripeCreateCheckoutInput> = {},
): StripeCreateCheckoutInput {
  return {
    lineItems: [{ name: "Pro Creator Bundle", unitAmountMinor: 3900, quantity: 2 }],
    currency: "BDT",
    successUrl:
      "https://www.example.com/orders/abc?payment=success&session_id={CHECKOUT_SESSION_ID}",
    cancelUrl: "https://www.example.com/orders/abc?payment=cancelled",
    orderId: "507f1f77bcf86cd799439020",
    buyerId: "507f1f77bcf86cd799439017",
    customerEmail: "buyer@example.com",
    idempotencyKey: "payment-1",
    ...overrides,
  };
}

function fakeStripe(overrides: Partial<StripeLike["checkout"]["sessions"]> = {}): {
  stripe: StripeLike;
  create: ReturnType<typeof vi.fn>;
  retrieve: ReturnType<typeof vi.fn>;
  constructEvent: ReturnType<typeof vi.fn>;
} {
  const create = vi.fn(async () => ({
    id: "cs_test_123",
    url: "https://checkout.stripe.com/c/pay/cs_test_123",
  }));
  const retrieve = vi.fn(async () => ({
    id: "cs_test_123",
    url: "https://checkout.stripe.com/c/pay/cs_test_123",
    status: "open",
    payment_status: "unpaid",
    amount_total: 7800,
    currency: "bdt",
    client_reference_id: "507f1f77bcf86cd799439020",
    metadata: { orderId: "507f1f77bcf86cd799439020", buyerId: "507f1f77bcf86cd799439017" },
    payment_intent: null,
    expires_at: 4_102_444_800,
  }));
  const constructEvent = vi.fn(() => ({ id: "evt_1", type: "checkout.session.completed" }));

  const stripe: StripeLike = {
    checkout: {
      sessions: { create, retrieve, ...overrides },
    },
    webhooks: { constructEvent },
  };
  return { stripe, create, retrieve, constructEvent };
}

describe("toMinorUnits", () => {
  it("converts major amounts to integer minor units", () => {
    expect(toMinorUnits(78)).toBe(7800);
    expect(toMinorUnits(10.5)).toBe(1050);
    expect(toMinorUnits(0.01)).toBe(1);
  });
});

describe("stripe client createCheckoutSession", () => {
  it("maps server line items, lowercase currency, metadata, and idempotency key to the SDK", async () => {
    const { stripe, create } = fakeStripe();
    const client = createStripeClient({ secretKey: SECRET, webhookSecret: WEBHOOK_SECRET, stripe });

    const session = await client.createCheckoutSession(createInput());

    expect(session).toEqual({
      id: "cs_test_123",
      url: "https://checkout.stripe.com/c/pay/cs_test_123",
    });
    const [params, options] = create.mock.calls[0] as [
      Record<string, unknown>,
      { idempotencyKey?: string },
    ];
    expect(params).toMatchObject({
      mode: "payment",
      client_reference_id: "507f1f77bcf86cd799439020",
      customer_email: "buyer@example.com",
      metadata: { orderId: "507f1f77bcf86cd799439020", buyerId: "507f1f77bcf86cd799439017" },
      payment_intent_data: {
        metadata: { orderId: "507f1f77bcf86cd799439020", buyerId: "507f1f77bcf86cd799439017" },
      },
      line_items: [
        {
          quantity: 2,
          price_data: {
            currency: "bdt",
            unit_amount: 3900,
            product_data: { name: "Pro Creator Bundle" },
          },
        },
      ],
    });
    expect(String(params["success_url"])).toContain("{CHECKOUT_SESSION_ID}");
    expect(options).toEqual({ idempotencyKey: "payment-1" });
    expect(JSON.stringify(session)).not.toContain(SECRET);
  });

  it("omits customer_email when absent", async () => {
    const { stripe, create } = fakeStripe();
    const client = createStripeClient({ secretKey: SECRET, stripe });

    await client.createCheckoutSession(createInput({ customerEmail: null }));

    const [params] = create.mock.calls[0] as [Record<string, unknown>];
    expect(params).not.toHaveProperty("customer_email");
  });

  it("rejects missing ids and non-Stripe redirect URLs", async () => {
    const missing = fakeStripe({
      create: vi.fn(async () => ({ id: "", url: "" })),
    });
    const missingClient = createStripeClient({ secretKey: SECRET, stripe: missing.stripe });
    await expect(missingClient.createCheckoutSession(createInput())).rejects.toMatchObject({
      code: "GATEWAY_ERROR",
    });

    const evil = fakeStripe({
      create: vi.fn(async () => ({ id: "cs_test_1", url: "https://example.com/pay" })),
    });
    const evilClient = createStripeClient({ secretKey: SECRET, stripe: evil.stripe });
    await expect(evilClient.createCheckoutSession(createInput())).rejects.toMatchObject({
      code: "GATEWAY_ERROR",
    });
  });

  it("sanitizes SDK errors without leaking the secret key", async () => {
    const failing = fakeStripe({
      create: vi.fn(async () => {
        throw new Error(`stripe exploded with ${SECRET}`);
      }),
    });
    const client = createStripeClient({ secretKey: SECRET, stripe: failing.stripe });

    const error = await client
      .createCheckoutSession(createInput())
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StripeGatewayError);
    expect((error as Error).message).not.toContain(SECRET);
    expect((error as Error).message).not.toContain("exploded");
  });
});

describe("stripe client retrieveCheckoutSession", () => {
  it("summarizes status, payment status, amount, currency, metadata, and expiry", async () => {
    const { stripe, retrieve } = fakeStripe();
    const client = createStripeClient({ secretKey: SECRET, stripe });

    const summary = await client.retrieveCheckoutSession("cs_test_123");

    expect(retrieve).toHaveBeenCalledWith("cs_test_123");
    expect(summary).toMatchObject({
      id: "cs_test_123",
      status: "open",
      paymentStatus: "unpaid",
      amountTotalMinor: 7800,
      currency: "bdt",
      clientReferenceId: "507f1f77bcf86cd799439020",
      paymentIntentId: null,
    });
    expect(summary.metadata).toEqual({
      orderId: "507f1f77bcf86cd799439020",
      buyerId: "507f1f77bcf86cd799439017",
    });
  });

  it("extracts a PaymentIntent id from an expanded object", () => {
    const summary = summarizeCheckoutSession({
      id: "cs_test_9",
      payment_intent: { id: "pi_999" },
      metadata: { orderId: "o", buyerId: "b", extra: 42 },
    });
    expect(summary.paymentIntentId).toBe("pi_999");
    // Non-string metadata values make the whole metadata unusable for matching.
    expect(summary.metadata).toBeNull();
  });
});

describe("stripe client constructWebhookEvent", () => {
  it("delegates to the SDK with the exact raw body and webhook secret", () => {
    const { stripe, constructEvent } = fakeStripe();
    const client = createStripeClient({ secretKey: SECRET, webhookSecret: WEBHOOK_SECRET, stripe });
    const raw = Buffer.from('{"id":"evt_1"}', "utf8");

    const event = client.constructWebhookEvent(raw, "t=1,v1=sig");

    expect(constructEvent).toHaveBeenCalledWith(raw, "t=1,v1=sig", WEBHOOK_SECRET);
    expect(event).toMatchObject({ id: "evt_1" });
  });

  it("throws NOT_CONFIGURED without a webhook secret and INVALID_SIGNATURE on bad signatures", () => {
    const unconfigured = createStripeClient({ secretKey: SECRET, stripe: fakeStripe().stripe });
    expect(() => unconfigured.constructWebhookEvent("{}-depth", "sig")).toThrowError(
      expect.objectContaining({ code: "NOT_CONFIGURED" }),
    );
    expect(() => unconfigured.constructWebhookEvent("{}", "sig")).toThrowError(
      expect.objectContaining({ message: expect.not.stringContaining(WEBHOOK_SECRET) }),
    );

    const rejecting = fakeStripe({
      // constructEvent override lives outside sessions; build manually below.
    });
    rejecting.stripe.webhooks.constructEvent = vi.fn(() => {
      throw new Error(`bad signature for ${WEBHOOK_SECRET}`);
    });
    const client = createStripeClient({
      secretKey: SECRET,
      webhookSecret: WEBHOOK_SECRET,
      stripe: rejecting.stripe,
    });

    const error = ((): unknown => {
      try {
        client.constructWebhookEvent("{}", "bad");
        return null;
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toMatchObject({ code: "INVALID_SIGNATURE" });
    expect(String((error as Error).message)).not.toContain(WEBHOOK_SECRET);
    expect(String((error as Error).message)).not.toContain("bad signature");
  });
});
