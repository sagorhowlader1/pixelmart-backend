import type { AuthenticatedUser, PaymentStatus } from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";

import type { StripeConfig } from "../config/stripe.js";
import type { OrderRecord, OrderRepository } from "../repositories/order-repository.js";
import type {
  PaymentCreateRecord,
  PaymentRecord,
  PaymentRepository,
} from "../repositories/payment-repository.js";
import { createPaymentService } from "./payment-service.js";
import {
  StripeGatewayError,
  type StripeCheckoutSessionSummary,
  type StripeGateway,
} from "./stripe-client.js";

const SECRET = "sk_test_fake_secret_value";
const WEBHOOK_SECRET = "whsec_fake_secret_value";
const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const orderId = "507f1f77bcf86cd799439020";
const secondOrderId = "507f1f77bcf86cd799439021";

function buyer(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: buyerId,
    name: "Buyer",
    email: "buyer@example.com",
    role: "buyer",
    blocked: false,
    ...overrides,
  };
}

function orderRecord(overrides: Partial<OrderRecord> = {}): OrderRecord {
  const now = new Date("2026-01-03T00:00:00.000Z");

  return {
    id: orderId,
    buyerId,
    items: [
      {
        productId: "507f1f77bcf86cd799439015",
        name: "Pro Creator Bundle",
        slug: "pro-creator-bundle",
        thumbnail: { url: "https://example.com/thumb.png" },
        fileType: "ZIP",
        quantity: 2,
        regularPrice: 49,
        discountPrice: 39,
        unitPrice: 39,
        lineTotal: 78,
      },
    ],
    itemCount: 2,
    subtotal: 98,
    discount: 20,
    total: 78,
    currency: "BDT",
    orderStatus: "PENDING_PAYMENT",
    paymentStatus: "UNPAID",
    idempotencyKeyHash: "hash",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

interface FakeStores {
  orders: OrderRecord[];
  payments: PaymentRecord[];
}

function fakeOrderRepository(store: FakeStores): OrderRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async () => orderRecord()),
    findById: vi.fn(async (id: string) => store.orders.find((o) => o.id === id) ?? null),
    findByIdempotencyKey: vi.fn(async () => null),
    findByBuyerId: vi.fn(async (ownerId: string) =>
      store.orders.filter((o) => o.buyerId === ownerId),
    ),
    countByBuyerId: vi.fn(
      async (ownerId: string) => store.orders.filter((o) => o.buyerId === ownerId).length,
    ),
    findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
    markPaidIfPayable: vi.fn(
      async (id: string, transition: { amount: number; currency: string }) => {
        const order = store.orders.find((o) => o.id === id);
        if (
          !order ||
          order.orderStatus !== "PENDING_PAYMENT" ||
          !["UNPAID", "FAILED"].includes(order.paymentStatus) ||
          order.total !== transition.amount ||
          order.currency !== transition.currency
        ) {
          return null;
        }
        order.paymentStatus = "PAID";
        order.orderStatus = "COMPLETED";
        order.updatedAt = new Date();
        return { ...order };
      },
    ),
    markPaymentFailedIfPayable: vi.fn(async (id: string) => {
      const order = store.orders.find((o) => o.id === id);
      if (
        !order ||
        order.orderStatus !== "PENDING_PAYMENT" ||
        !["UNPAID", "FAILED"].includes(order.paymentStatus)
      ) {
        return null;
      }
      order.paymentStatus = "FAILED" as PaymentStatus;
      return { ...order };
    }),
  };
}

function fakePaymentRepository(store: FakeStores): PaymentRepository {
  let sequence = 0;

  const toRecord = (data: PaymentCreateRecord): PaymentRecord => {
    sequence += 1;
    const now = new Date("2026-01-03T01:00:00.000Z");
    return {
      id: `507f1f77bcf86cd7994390${40 + sequence}`,
      orderId: data.orderId,
      buyerId: data.buyerId,
      checkoutSessionId: null,
      paymentIntentId: null,
      amount: data.amount,
      currency: data.currency,
      status: data.status,
      failureReason: null,
      createdAt: now,
      updatedAt: now,
      paidAt: null,
    };
  };

  return {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (data: PaymentCreateRecord) => {
      const record = toRecord(data);
      store.payments.push(record);
      return record;
    }),
    findByCheckoutSessionId: vi.fn(
      async (sessionId: string) =>
        store.payments.find((p) => p.checkoutSessionId === sessionId) ?? null,
    ),
    findByPaymentIntentId: vi.fn(
      async (paymentIntentId: string) =>
        store.payments.find((p) => p.paymentIntentId === paymentIntentId) ?? null,
    ),
    findLatestByOrderId: vi.fn(
      async (forOrderId: string) =>
        store.payments.filter((p) => p.orderId === forOrderId).at(-1) ?? null,
    ),
    markInitiated: vi.fn(async (paymentId: string, checkoutSessionId: string) => {
      const payment = store.payments.find((p) => p.id === paymentId);
      if (!payment || payment.status !== "INITIATED") return null;
      payment.checkoutSessionId = checkoutSessionId;
      return payment;
    }),
    markSuccess: vi.fn(
      async (checkoutSessionId: string, success: { paymentIntentId: string | null }) => {
        const payment = store.payments.find((p) => p.checkoutSessionId === checkoutSessionId);
        if (!payment || payment.status === "SUCCESS") return null;
        payment.status = "SUCCESS";
        payment.paymentIntentId = success.paymentIntentId;
        payment.paidAt = new Date();
        return payment;
      },
    ),
    markUnsuccessfulById: vi.fn(
      async (paymentId: string, status: "FAILED" | "CANCELLED", reason: string | null) => {
        const payment = store.payments.find((p) => p.id === paymentId);
        if (!payment || payment.status === "SUCCESS") return null;
        payment.status = status;
        payment.failureReason = reason;
        return payment;
      },
    ),
  };
}

function sessionSummary(
  overrides: Partial<StripeCheckoutSessionSummary> = {},
): StripeCheckoutSessionSummary {
  return {
    id: "cs_test_1",
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
    status: "open",
    paymentStatus: "unpaid",
    amountTotalMinor: 7800,
    currency: "bdt",
    clientReferenceId: orderId,
    metadata: { orderId, buyerId },
    paymentIntentId: null,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  };
}

function fakeGateway(overrides: Partial<StripeGateway> = {}): StripeGateway & {
  createCount: () => number;
} {
  let created = 0;
  const gateway: StripeGateway = {
    createCheckoutSession: vi.fn(async () => {
      created += 1;
      return {
        id: `cs_test_${created}`,
        url: `https://checkout.stripe.com/c/pay/cs_test_${created}`,
      };
    }),
    retrieveCheckoutSession: vi.fn(async (id: string) => sessionSummary({ id })),
    constructWebhookEvent: vi.fn(() => paidEvent()),
    ...overrides,
  };
  return Object.assign(gateway, { createCount: () => created });
}

function fakeConfig(overrides: Partial<StripeConfig> = {}): StripeConfig {
  return {
    secretKey: SECRET,
    webhookSecret: WEBHOOK_SECRET,
    currency: "BDT",
    webOrigin: "https://www.example.com",
    ...overrides,
  };
}

function setup(
  options: {
    orders?: OrderRecord[];
    gateway?: StripeGateway | null;
    config?: StripeConfig;
  } = {},
) {
  const store: FakeStores = {
    orders: options.orders ?? [orderRecord()],
    payments: [],
  };
  const orderRepository = fakeOrderRepository(store);
  const paymentRepository = fakePaymentRepository(store);
  const gateway = options.gateway === undefined ? fakeGateway() : options.gateway;
  const service = createPaymentService({
    orderRepository,
    paymentRepository,
    gateway,
    config: options.config ?? fakeConfig(),
  });

  return { store, orderRepository, paymentRepository, gateway, service };
}

function paidEvent(
  overrides: Record<string, unknown> = {},
  sessionOverrides: Record<string, unknown> = {},
) {
  return {
    id: "evt_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        object: "checkout.session",
        status: "complete",
        payment_status: "paid",
        amount_total: 7800,
        currency: "bdt",
        client_reference_id: orderId,
        metadata: { orderId, buyerId },
        payment_intent: "pi_123",
        ...sessionOverrides,
      },
    },
    ...overrides,
  };
}

async function initiatedSetup(options: Parameters<typeof setup>[0] = {}) {
  const ctx = setup(options);
  const payment = await ctx.service.initiatePayment(buyer(), orderId);
  return { ...ctx, payment };
}

describe("payment initiation", () => {
  it("creates a Stripe session from server order data and returns only safe fields", async () => {
    const { service, gateway, store } = setup();

    const payment = await service.initiatePayment(buyer(), orderId);

    expect(payment).toEqual({
      orderId,
      checkoutSessionId: "cs_test_1",
      amount: 78,
      currency: "BDT",
      gatewayUrl: "https://checkout.stripe.com/c/pay/cs_test_1",
    });
    expect(JSON.stringify(payment)).not.toContain(SECRET);
    expect(JSON.stringify(payment)).not.toContain(WEBHOOK_SECRET);
    expect(gateway?.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: "BDT",
        orderId,
        buyerId,
        customerEmail: "buyer@example.com",
        lineItems: [{ name: "Pro Creator Bundle", unitAmountMinor: 3900, quantity: 2 }],
        successUrl: `https://www.example.com/orders/${orderId}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `https://www.example.com/orders/${orderId}?payment=cancelled`,
        idempotencyKey: store.payments[0]?.id,
      }),
    );
    expect(store.payments[0]).toMatchObject({
      amount: 78,
      status: "INITIATED",
      checkoutSessionId: "cs_test_1",
    });
  });

  it("reuses a still-open session instead of creating a duplicate", async () => {
    const gateway = fakeGateway();
    const { service, store } = setup({ gateway });

    const first = await service.initiatePayment(buyer(), orderId);
    const second = await service.initiatePayment(buyer(), orderId);

    expect(second).toEqual(first);
    expect(gateway.createCount()).toBe(1);
    expect(store.payments).toHaveLength(1);
  });

  it("creates a fresh session when the previous one expired", async () => {
    const gateway = fakeGateway({
      retrieveCheckoutSession: vi.fn(async (id: string) =>
        sessionSummary({ id, status: "expired" }),
      ),
    });
    const { service, store } = setup({ gateway });

    await service.initiatePayment(buyer(), orderId);
    const second = await service.initiatePayment(buyer(), orderId);

    expect(second.checkoutSessionId).toBe("cs_test_2");
    expect(store.payments).toHaveLength(2);
  });

  it("rejects another buyer's order and non-buyers without calling Stripe", async () => {
    const gateway = fakeGateway();
    const { service } = setup({ gateway });

    await expect(
      service.initiatePayment(buyer({ id: otherBuyerId }), orderId),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: "ORDER_NOT_FOUND",
    });
    await expect(service.initiatePayment(buyer({ role: "seller" }), orderId)).rejects.toMatchObject(
      {
        statusCode: 403,
        code: "FORBIDDEN",
      },
    );
    await expect(service.initiatePayment(buyer({ role: "admin" }), orderId)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    await expect(service.initiatePayment(buyer({ blocked: true }), orderId)).rejects.toMatchObject({
      statusCode: 403,
      code: "ACCOUNT_BLOCKED",
    });
    await expect(service.initiatePayment(buyer(), "not-an-id")).rejects.toThrow();
    expect(gateway.createCount()).toBe(0);
  });

  it("rejects already-paid, cancelled, mismatched-currency, and zero-total orders", async () => {
    const paidCtx = setup({
      orders: [orderRecord({ paymentStatus: "PAID", orderStatus: "COMPLETED" })],
    });
    await expect(paidCtx.service.initiatePayment(buyer(), orderId)).rejects.toMatchObject({
      statusCode: 409,
      code: "ORDER_ALREADY_PAID",
    });

    const cancelled = setup({ orders: [orderRecord({ orderStatus: "CANCELLED" })] });
    await expect(cancelled.service.initiatePayment(buyer(), orderId)).rejects.toMatchObject({
      statusCode: 409,
      code: "ORDER_NOT_PAYABLE",
    });

    const currency = setup({ orders: [orderRecord({ currency: "USD" })] });
    await expect(currency.service.initiatePayment(buyer(), orderId)).rejects.toMatchObject({
      statusCode: 409,
      code: "PAYMENT_CURRENCY_MISMATCH",
    });

    const zero = setup({ orders: [orderRecord({ total: 0, subtotal: 0 })] });
    await expect(zero.service.initiatePayment(buyer(), orderId)).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_TOTAL",
    });
  });

  it("allows retrying after a failed payment and reports unconfigured gateways safely", async () => {
    const failed = setup({ orders: [orderRecord({ paymentStatus: "FAILED" })] });
    const payment = await failed.service.initiatePayment(buyer(), orderId);
    expect(payment.amount).toBe(78);

    const unconfigured = setup({ gateway: null });
    await expect(unconfigured.service.initiatePayment(buyer(), orderId)).rejects.toMatchObject({
      statusCode: 503,
      code: "PAYMENT_NOT_CONFIGURED",
    });
  });

  it("marks the attempt failed and hides Stripe details when creation fails", async () => {
    const gateway = fakeGateway({
      createCheckoutSession: vi.fn(async () => {
        throw new StripeGatewayError("GATEWAY_ERROR", `gateway exploded with ${SECRET}`);
      }),
    });
    const { service, store } = setup({ gateway });

    const error = await service
      .initiatePayment(buyer(), orderId)
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ statusCode: 502, code: "PAYMENT_INIT_FAILED" });
    expect(String((error as Error).message)).not.toContain(SECRET);
    expect(store.payments[0]?.status).toBe("FAILED");
    expect(store.orders[0]?.paymentStatus).toBe("FAILED");
  });
});

describe("stripe webhook events", () => {
  it("marks paid only for a verified paid session matching attempt and order", async () => {
    const { service, store } = await initiatedSetup();

    const result = await service.handleWebhookEvent(paidEvent());

    expect(result).toMatchObject({ outcome: "PAID", orderId, checkoutSessionId: "cs_test_1" });
    expect(store.orders[0]).toMatchObject({ paymentStatus: "PAID", orderStatus: "COMPLETED" });
    expect(store.payments[0]).toMatchObject({
      status: "SUCCESS",
      paymentIntentId: "pi_123",
    });
    expect(store.payments[0]?.paidAt).toBeInstanceOf(Date);
  });

  it("accepts checkout.session.async_payment_succeeded as paid proof", async () => {
    const { service, store } = await initiatedSetup();

    const result = await service.handleWebhookEvent(
      paidEvent({ type: "checkout.session.async_payment_succeeded" }),
    );

    expect(result.outcome).toBe("PAID");
    expect(store.orders[0]?.paymentStatus).toBe("PAID");
  });

  it("does not mark paid for an unpaid completed session", async () => {
    const { service, store } = await initiatedSetup();

    const result = await service.handleWebhookEvent(paidEvent({}, { payment_status: "unpaid" }));

    expect(result.outcome).toBe("UNPAID");
    expect(store.orders[0]?.paymentStatus).toBe("UNPAID");
    expect(store.payments[0]?.status).toBe("INITIATED");
  });

  it("treats duplicate webhook deliveries as idempotent no-ops", async () => {
    const { service, store } = await initiatedSetup();
    await service.handleWebhookEvent(paidEvent());

    const duplicate = await service.handleWebhookEvent(paidEvent({ id: "evt_2" }));
    const duplicateAsync = await service.handleWebhookEvent(
      paidEvent({ id: "evt_3", type: "checkout.session.async_payment_succeeded" }),
    );

    expect(duplicate.outcome).toBe("ALREADY_PAID");
    expect(duplicateAsync.outcome).toBe("ALREADY_PAID");
    expect(store.payments.filter((p) => p.status === "SUCCESS")).toHaveLength(1);
    expect(store.orders[0]?.paymentStatus).toBe("PAID");
  });

  it("handles concurrent duplicate deliveries with exactly one PAID transition", async () => {
    const { service, store } = await initiatedSetup();

    const [first, second] = await Promise.all([
      service.handleWebhookEvent(paidEvent()),
      service.handleWebhookEvent(paidEvent({ id: "evt_2" })),
    ]);

    expect([first.outcome, second.outcome].sort()).toEqual(["ALREADY_PAID", "PAID"]);
    expect(store.orders[0]?.paymentStatus).toBe("PAID");
    expect(store.payments[0]?.status).toBe("SUCCESS");
  });

  it("rejects amount, currency, metadata, and client-reference mismatches", async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["amount", { amount_total: 100 }],
      ["currency", { currency: "usd" }],
      ["buyer metadata", { metadata: { orderId, buyerId: otherBuyerId } }],
      ["order metadata", { metadata: { orderId: secondOrderId, buyerId } }],
      ["client reference", { client_reference_id: secondOrderId }],
      ["missing metadata", { metadata: null }],
    ];

    for (const [label, overrides] of cases) {
      const ctx = await initiatedSetup();
      const result = await ctx.service.handleWebhookEvent(paidEvent({}, overrides));
      expect(result.outcome, label).toBe("MISMATCH");
      expect(ctx.store.orders[0]?.paymentStatus, label).toBe("UNPAID");
      expect(ctx.store.payments[0]?.status, label).toBe("INITIATED");
    }
  });

  it("rejects a PaymentIntent already used by another payment attempt", async () => {
    const second = orderRecord({ id: secondOrderId });
    const { service, store } = setup({ orders: [orderRecord(), second] });
    await service.initiatePayment(buyer(), orderId);
    await service.handleWebhookEvent(paidEvent());
    expect(store.orders[0]?.paymentStatus).toBe("PAID");

    await service.initiatePayment(buyer(), secondOrderId);
    const reused = await service.handleWebhookEvent(
      paidEvent(
        { id: "evt_reused" },
        {
          id: "cs_test_2",
          client_reference_id: secondOrderId,
          metadata: { orderId: secondOrderId, buyerId },
          payment_intent: "pi_123",
        },
      ),
    );

    expect(reused.outcome).toBe("MISMATCH");
    expect(store.orders[1]?.paymentStatus).toBe("UNPAID");
  });

  it("returns UNKNOWN_SESSION for unknown sessions and missing orders", async () => {
    const { service, store } = await initiatedSetup();

    const unknown = await service.handleWebhookEvent(paidEvent({}, { id: "cs_test_unknown" }));
    expect(unknown.outcome).toBe("UNKNOWN_SESSION");

    store.orders.length = 0;
    const orphaned = await service.handleWebhookEvent(paidEvent({ id: "evt_9" }));
    expect(orphaned.outcome).toBe("UNKNOWN_SESSION");
    expect(orphaned.orderId).toBe(orderId);
  });

  it("ignores unsupported event types without touching orders", async () => {
    const { service, store } = await initiatedSetup();

    const result = await service.handleWebhookEvent(
      paidEvent({ type: "payment_intent.succeeded" }),
    );

    expect(result.outcome).toBe("IGNORED");
    expect(store.orders[0]?.paymentStatus).toBe("UNPAID");
  });

  it("records a second paid session for an already-paid order without re-fulfilling it", async () => {
    const { service, store } = await initiatedSetup();
    await service.handleWebhookEvent(paidEvent());
    expect(store.orders[0]?.paymentStatus).toBe("PAID");

    // Simulate a second attempt created before the first webhook arrived.
    store.payments.push({
      id: "507f1f77bcf86cd799439077",
      orderId,
      buyerId,
      checkoutSessionId: "cs_test_second",
      paymentIntentId: null,
      amount: 78,
      currency: "BDT",
      status: "INITIATED",
      failureReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      paidAt: null,
    });

    const result = await service.handleWebhookEvent(
      paidEvent({ id: "evt_second" }, { id: "cs_test_second", payment_intent: "pi_999" }),
    );

    expect(result.outcome).toBe("ALREADY_PAID");
    expect(store.payments[1]?.status).toBe("SUCCESS");
    expect(store.orders[0]).toMatchObject({ paymentStatus: "PAID", orderStatus: "COMPLETED" });
  });
});

describe("stripe webhook signature handling", () => {
  it("verifies the signature via the gateway before processing the raw body", async () => {
    const gateway = fakeGateway({
      constructWebhookEvent: vi.fn(() => paidEvent()),
    });
    const { service, store } = setup({ gateway });
    await service.initiatePayment(buyer(), orderId);

    const raw = Buffer.from(JSON.stringify(paidEvent()), "utf8");
    const result = await service.handleWebhook(raw, "t=1,v1=valid");

    expect(gateway.constructWebhookEvent).toHaveBeenCalledWith(raw, "t=1,v1=valid");
    expect(result.outcome).toBe("PAID");
    expect(store.orders[0]?.paymentStatus).toBe("PAID");
  });

  it("rejects invalid signatures and missing signature headers safely", async () => {
    const gateway = fakeGateway({
      constructWebhookEvent: vi.fn(() => {
        throw new StripeGatewayError("INVALID_SIGNATURE", `bad signature ${WEBHOOK_SECRET}`);
      }),
    });
    const { service, store } = setup({ gateway });
    await service.initiatePayment(buyer(), orderId);

    const invalid = await service
      .handleWebhook(Buffer.from("{}"), "t=1,v1=bad")
      .catch((c: unknown) => c);
    expect(invalid).toMatchObject({ statusCode: 400, code: "INVALID_WEBHOOK_SIGNATURE" });
    expect(String((invalid as Error).message)).not.toContain(WEBHOOK_SECRET);

    const missing = await service.handleWebhook(Buffer.from("{}"), null).catch((c: unknown) => c);
    expect(missing).toMatchObject({ statusCode: 400, code: "INVALID_WEBHOOK_SIGNATURE" });
    expect(gateway.constructWebhookEvent).toHaveBeenCalledTimes(1);
    expect(store.orders[0]?.paymentStatus).toBe("UNPAID");
  });

  it("reports 503 when the webhook secret or gateway is not configured", async () => {
    const noSecret = setup({ config: fakeConfig({ webhookSecret: null }) });
    await noSecret.service.initiatePayment(buyer(), orderId);
    await expect(
      noSecret.service.handleWebhook(Buffer.from("{}"), "t=1,v1=x"),
    ).rejects.toMatchObject({ statusCode: 503, code: "PAYMENT_NOT_CONFIGURED" });

    const noGateway = setup({ gateway: null, config: fakeConfig({ webhookSecret: null }) });
    await expect(noGateway.service.handleWebhook(Buffer.from("{}"), "sig")).rejects.toMatchObject({
      statusCode: 503,
      code: "PAYMENT_NOT_CONFIGURED",
    });
  });
});
