import { API_ROUTES, type AuthenticatedUser } from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import type { StripeConfig } from "../config/stripe.js";
import type { OrderRecord, OrderRepository } from "../repositories/order-repository.js";
import type { PaymentRecord, PaymentRepository } from "../repositories/payment-repository.js";
import { createPaymentService, type PaymentService } from "../services/payment-service.js";
import { StripeGatewayError, type StripeGateway } from "../services/stripe-client.js";
import { createPaymentsRouter } from "./payments.js";

const SECRET = "sk_test_fake_secret_value";
const WEBHOOK_SECRET = "whsec_fake_secret_value";
const buyerId = "507f1f77bcf86cd799439017";
const otherBuyerId = "507f1f77bcf86cd799439018";
const orderId = "507f1f77bcf86cd799439020";
const WEB_ORIGIN = "https://www.example.com";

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

function sessionObject(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "cs_test_1",
    object: "checkout.session",
    status: "complete",
    payment_status: "paid",
    amount_total: 7800,
    currency: "bdt",
    client_reference_id: orderId,
    metadata: { orderId, buyerId },
    payment_intent: "pi_123",
    ...overrides,
  };
}

function webhookEvent(
  overrides: Record<string, unknown> = {},
  sessionOverrides: Record<string, unknown> = {},
) {
  return {
    id: "evt_test_1",
    type: "checkout.session.completed",
    data: { object: sessionObject(sessionOverrides) },
    ...overrides,
  };
}

function gateway(overrides: Partial<StripeGateway> = {}): StripeGateway {
  let created = 0;
  return {
    createCheckoutSession: vi.fn(async () => {
      created += 1;
      return {
        id: `cs_test_${created}`,
        url: `https://checkout.stripe.com/c/pay/cs_test_${created}`,
      };
    }),
    retrieveCheckoutSession: vi.fn(async (id: string) => ({
      id,
      url: `https://checkout.stripe.com/c/pay/${id}`,
      status: "open",
      paymentStatus: "unpaid",
      amountTotalMinor: 7800,
      currency: "bdt",
      clientReferenceId: orderId,
      metadata: { orderId, buyerId },
      paymentIntentId: null,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    })),
    constructWebhookEvent: vi.fn((rawBody: Buffer | string, signature: string) => {
      if (signature !== "t=1,v1=valid") {
        throw new StripeGatewayError("INVALID_SIGNATURE", "Invalid Stripe webhook signature.");
      }
      return JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody) as unknown;
    }),
    ...overrides,
  };
}

function config(overrides: Partial<StripeConfig> = {}): StripeConfig {
  return {
    secretKey: SECRET,
    webhookSecret: WEBHOOK_SECRET,
    currency: "BDT",
    webOrigin: WEB_ORIGIN,
    ...overrides,
  };
}

function createTestApp(service: PaymentService): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "seller" || role === "buyer" || role === "admin") {
      const user: AuthenticatedUser = {
        id:
          req.header("x-test-user-id") ?? (role === "buyer" ? buyerId : "507f1f77bcf86cd799439019"),
        name: "Test User",
        email: `${role}@example.com`,
        role,
        blocked: req.header("x-test-blocked") === "true",
      };
      req.authUser = user;
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();
  // Mounted before any JSON parser, exactly like production app.ts.
  app.use(createPaymentsRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

function createDefaultApp(
  options: {
    order?: OrderRecord;
    gateway?: StripeGateway;
    config?: StripeConfig;
    service?: PaymentService;
  } = {},
) {
  const orders = [options.order ?? orderRecord()];
  const payments: PaymentRecord[] = [];

  const orderRepository: OrderRepository = {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async () => orders[0]!),
    findById: vi.fn(async (id: string) => orders.find((o) => o.id === id) ?? null),
    findByIdempotencyKey: vi.fn(async () => null),
    findByBuyerId: vi.fn(async () => orders),
    countByBuyerId: vi.fn(async () => orders.length),
    findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
    markPaidIfPayable: vi.fn(
      async (id: string, transition: { amount: number; currency: string }) => {
        const order = orders.find((o) => o.id === id);
        if (!order || order.paymentStatus === "PAID" || order.total !== transition.amount)
          return null;
        order.paymentStatus = "PAID";
        order.orderStatus = "COMPLETED";
        return { ...order };
      },
    ),
    markPaymentFailedIfPayable: vi.fn(async (id: string) => {
      const order = orders.find((o) => o.id === id);
      if (!order || order.paymentStatus === "PAID") return null;
      order.paymentStatus = "FAILED";
      return { ...order };
    }),
  };

  const paymentRepository: PaymentRepository = {
    ensureIndexes: vi.fn(async () => undefined),
    create: vi.fn(async (data) => {
      const now = new Date();
      const record: PaymentRecord = {
        id: `507f1f77bcf86cd7994390${50 + payments.length}`,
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
      payments.push(record);
      return record;
    }),
    findByCheckoutSessionId: vi.fn(
      async (sessionId: string) => payments.find((p) => p.checkoutSessionId === sessionId) ?? null,
    ),
    findByPaymentIntentId: vi.fn(
      async (pi: string) => payments.find((p) => p.paymentIntentId === pi) ?? null,
    ),
    findLatestByOrderId: vi.fn(async () => payments.at(-1) ?? null),
    markInitiated: vi.fn(async (paymentId: string, checkoutSessionId: string) => {
      const payment = payments.find((p) => p.id === paymentId);
      if (!payment) return null;
      payment.checkoutSessionId = checkoutSessionId;
      return payment;
    }),
    markSuccess: vi.fn(async (sessionId: string, success) => {
      const payment = payments.find((p) => p.checkoutSessionId === sessionId);
      if (!payment || payment.status === "SUCCESS") return null;
      payment.status = "SUCCESS";
      payment.paymentIntentId = success.paymentIntentId;
      payment.paidAt = new Date();
      return payment;
    }),
    markUnsuccessfulById: vi.fn(async (paymentId: string, status) => {
      const payment = payments.find((p) => p.id === paymentId);
      if (!payment || payment.status === "SUCCESS") return null;
      payment.status = status;
      return payment;
    }),
  };

  const gw = options.gateway ?? gateway();
  const service =
    options.service ??
    createPaymentService({
      orderRepository,
      paymentRepository,
      gateway: gw,
      config: options.config ?? config(),
    });

  return { app: createTestApp(service), orders, payments, gateway: gw, service };
}

function initiatePath(id = orderId): string {
  return API_ROUTES.ORDERS.PAYMENT_INITIATE.replace(":id", id);
}

async function initiate(
  app: express.Express,
  headers: Record<string, string> = {},
): Promise<request.Response> {
  return request(app).post(initiatePath()).set("x-test-role", "buyer").set(headers).send({});
}

async function postWebhook(
  app: express.Express,
  body: unknown,
  signature: string | null = "t=1,v1=valid",
): Promise<request.Response> {
  let req = request(app)
    .post(API_ROUTES.PAYMENTS.STRIPE_WEBHOOK)
    .set("Content-Type", "application/json");
  if (signature !== null) {
    req = req.set("Stripe-Signature", signature);
  }
  return req.send(typeof body === "string" ? body : JSON.stringify(body));
}

describe("payment routes", () => {
  it("rejects unauthenticated initiation with 401", async () => {
    const { app } = createDefaultApp();

    const response = await request(app).post(initiatePath()).send({});

    expect(response.status).toBe(401);
  });

  it("rejects seller and admin initiation with 403", async () => {
    const { app } = createDefaultApp();

    for (const role of ["seller", "admin"] as const) {
      const response = await request(app).post(initiatePath()).set("x-test-role", role).send({});
      expect(response.status).toBe(403);
    }
  });

  it("initiates Stripe Checkout with the server amount and returns only safe fields", async () => {
    const { app } = createDefaultApp();

    const response = await initiate(app);

    expect(response.status).toBe(201);
    expect(response.body.data.payment).toEqual({
      orderId,
      checkoutSessionId: "cs_test_1",
      amount: 78,
      currency: "BDT",
      gatewayUrl: "https://checkout.stripe.com/c/pay/cs_test_1",
    });
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain(WEBHOOK_SECRET);
    expect(serialized).not.toContain("sk_test");
  });

  it("rejects client-supplied amount/currency/buyer identity on initiation", async () => {
    const { app, gateway: gw } = createDefaultApp();

    for (const body of [
      { amount: 1 },
      { currency: "USD" },
      { buyerId: otherBuyerId },
      { total: 0 },
    ]) {
      const response = await request(app)
        .post(initiatePath())
        .set("x-test-role", "buyer")
        .send(body);
      expect(response.status).toBe(400);
    }
    expect(gw.createCheckoutSession).not.toHaveBeenCalled();
  });

  it("hides another buyer's order behind 404 on initiation", async () => {
    const { app } = createDefaultApp();

    const response = await initiate(app, { "x-test-user-id": otherBuyerId });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("ORDER_NOT_FOUND");
  });

  it("reports 503 when Stripe is not configured", async () => {
    const nullGatewayApp = createDefaultApp({
      service: createPaymentService({
        orderRepository: {
          ensureIndexes: vi.fn(async () => undefined),
          create: vi.fn(async () => orderRecord()),
          findById: vi.fn(async () => orderRecord()),
          findByIdempotencyKey: vi.fn(async () => null),
          findByBuyerId: vi.fn(async () => []),
          countByBuyerId: vi.fn(async () => 0),
          findPaidCompletedByBuyerAndProduct: vi.fn(async () => null),
          markPaidIfPayable: vi.fn(async () => null),
          markPaymentFailedIfPayable: vi.fn(async () => null),
        },
        paymentRepository: {
          ensureIndexes: vi.fn(async () => undefined),
          create: vi.fn(async () => {
            throw new Error("must not be called");
          }),
          findByCheckoutSessionId: vi.fn(async () => null),
          findByPaymentIntentId: vi.fn(async () => null),
          findLatestByOrderId: vi.fn(async () => null),
          markInitiated: vi.fn(async () => null),
          markSuccess: vi.fn(async () => null),
          markUnsuccessfulById: vi.fn(async () => null),
        },
        gateway: null,
        config: config({ secretKey: null, webhookSecret: null }),
      }),
    });

    const response = await initiate(nullGatewayApp.app);
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("PAYMENT_NOT_CONFIGURED");
  });

  it("rejects webhooks without a webhook secret while Checkout stays configured", async () => {
    const gw = gateway();
    const { app, orders } = createDefaultApp({
      gateway: gw,
      config: config({ webhookSecret: null }),
    });

    const initiation = await initiate(app);
    expect(initiation.status).toBe(201);

    const response = await postWebhook(app, webhookEvent());
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("PAYMENT_NOT_CONFIGURED");
    expect(orders[0]?.paymentStatus).toBe("UNPAID");
    expect(gw.constructWebhookEvent).not.toHaveBeenCalled();
  });

  it("marks paid from a signature-verified webhook using the exact raw body", async () => {
    const gw = gateway();
    const { app, orders } = createDefaultApp({ gateway: gw });
    await initiate(app);

    const raw = JSON.stringify(webhookEvent(), null, 2);
    const response = await postWebhook(app, raw);

    expect(response.status).toBe(200);
    expect(response.body.data.outcome).toBe("PAID");
    expect(orders[0]?.paymentStatus).toBe("PAID");

    const [rawArg] = (gw.constructWebhookEvent as ReturnType<typeof vi.fn>).mock.calls[0] as [
      Buffer | string,
      string,
    ];
    expect(Buffer.isBuffer(rawArg) ? rawArg.toString("utf8") : rawArg).toBe(raw);
  });

  it("rejects webhooks with invalid or missing signatures without paying", async () => {
    const { app, orders } = createDefaultApp();
    await initiate(app);

    const invalid = await postWebhook(app, webhookEvent(), "t=1,v1=forged");
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("INVALID_WEBHOOK_SIGNATURE");
    expect(orders[0]?.paymentStatus).toBe("UNPAID");

    const missing = await postWebhook(app, webhookEvent(), null);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("INVALID_WEBHOOK_SIGNATURE");
    expect(orders[0]?.paymentStatus).toBe("UNPAID");
    expect(JSON.stringify(invalid.body)).not.toContain(SECRET);
    expect(JSON.stringify(invalid.body)).not.toContain(WEBHOOK_SECRET);
  });

  it("does not pay for unpaid sessions and acknowledges unsupported events", async () => {
    const { app, orders } = createDefaultApp();
    await initiate(app);

    const unpaid = await postWebhook(
      app,
      webhookEvent({}, { payment_status: "unpaid", status: "open" }),
    );
    expect(unpaid.status).toBe(200);
    expect(unpaid.body.data.outcome).toBe("UNPAID");
    expect(orders[0]?.paymentStatus).toBe("UNPAID");

    const unsupported = await postWebhook(app, webhookEvent({ type: "payment_intent.succeeded" }));
    expect(unsupported.status).toBe(200);
    expect(unsupported.body.data.outcome).toBe("IGNORED");
    expect(orders[0]?.paymentStatus).toBe("UNPAID");
  });

  it("acknowledges unknown sessions and mismatches without paying", async () => {
    const { app, orders } = createDefaultApp();
    await initiate(app);

    const unknown = await postWebhook(app, webhookEvent({}, { id: "cs_test_unknown" }));
    expect(unknown.status).toBe(200);
    expect(unknown.body.data.outcome).toBe("UNKNOWN_SESSION");

    const mismatch = await postWebhook(app, webhookEvent({ id: "evt_2" }, { amount_total: 100 }));
    expect(mismatch.status).toBe(200);
    expect(mismatch.body.data.outcome).toBe("MISMATCH");
    expect(orders[0]?.paymentStatus).toBe("UNPAID");
  });

  it("handles duplicate webhook deliveries idempotently", async () => {
    const { app, orders } = createDefaultApp();
    await initiate(app);

    const first = await postWebhook(app, webhookEvent());
    const second = await postWebhook(app, webhookEvent({ id: "evt_test_2" }));

    expect(first.body.data.outcome).toBe("PAID");
    expect(second.body.data.outcome).toBe("ALREADY_PAID");
    expect(orders[0]?.paymentStatus).toBe("PAID");
  });
});
