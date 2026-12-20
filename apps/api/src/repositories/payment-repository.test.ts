import { ObjectId, type Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { PaymentDocument } from "../types/payment-documents.js";
import { createPaymentRepository, type PaymentCreateRecord } from "./payment-repository.js";

const buyerId = "507f1f77bcf86cd799439017";
const orderId = "507f1f77bcf86cd799439020";
const paymentId = "507f1f77bcf86cd799439099";

function createRecord(overrides: Partial<PaymentCreateRecord> = {}): PaymentCreateRecord {
  return {
    orderId,
    buyerId,
    amount: 78,
    currency: "BDT",
    status: "INITIATED",
    ...overrides,
  };
}

function fakePayments() {
  const stubs = {
    createIndexes: vi.fn(async (): Promise<void> => undefined),
    insertOne: vi.fn(async (): Promise<{ insertedId: ObjectId }> => ({
      insertedId: new ObjectId(),
    })),
    findOne: vi.fn(async (): Promise<PaymentDocument | null> => null),
    findOneAndUpdate: vi.fn(async (): Promise<PaymentDocument | null> => null),
    find: vi.fn(() => {
      const cursor = {
        sort: vi.fn(() => cursor),
        limit: vi.fn(() => cursor),
        next: vi.fn(async (): Promise<PaymentDocument | null> => null),
      };
      return cursor;
    }),
  };

  return { collection: stubs as unknown as Collection<PaymentDocument>, stubs };
}

function storedDocument(overrides: Partial<PaymentDocument> = {}): PaymentDocument {
  const now = new Date("2026-01-03T01:00:00.000Z");
  return {
    _id: new ObjectId(paymentId),
    orderId: new ObjectId(orderId),
    buyerId: new ObjectId(buyerId),
    checkoutSessionId: "cs_test_123",
    paymentIntentId: null,
    amount: 78,
    currency: "BDT",
    status: "INITIATED",
    failureReason: null,
    createdAt: now,
    updatedAt: now,
    paidAt: null,
    ...overrides,
  } as PaymentDocument;
}

describe("payment repository", () => {
  it("creates unique session/payment-intent and order listing indexes", async () => {
    const payments = fakePayments();
    const repository = createPaymentRepository({ payments: () => payments.collection });

    await repository.ensureIndexes();

    expect(payments.stubs.createIndexes).toHaveBeenCalledWith([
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
  });

  it("inserts an initiated attempt before the Stripe session id exists", async () => {
    const payments = fakePayments();
    let inserted: PaymentDocument | undefined;
    payments.stubs.insertOne.mockImplementation(async (document?: unknown) => {
      inserted = document as PaymentDocument;
      return { insertedId: inserted._id };
    });
    const repository = createPaymentRepository({ payments: () => payments.collection });

    const record = await repository.create(createRecord());

    expect(inserted?.orderId).toBeInstanceOf(ObjectId);
    expect(inserted?.orderId.toHexString()).toBe(orderId);
    expect(inserted?.checkoutSessionId).toBeNull();
    expect(record).toMatchObject({
      amount: 78,
      currency: "BDT",
      status: "INITIATED",
      checkoutSessionId: null,
      paymentIntentId: null,
      paidAt: null,
    });
  });

  it("records the checkout session id on the initiated attempt only", async () => {
    const payments = fakePayments();
    payments.stubs.findOneAndUpdate.mockResolvedValue(
      storedDocument({ checkoutSessionId: "cs_test_123" }),
    );
    const repository = createPaymentRepository({ payments: () => payments.collection });

    const record = await repository.markInitiated(paymentId, "cs_test_123");

    const [filter, update] = payments.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toMatchObject({ status: "INITIATED" });
    expect((filter._id as ObjectId).toHexString()).toBe(paymentId);
    expect((update.$set as Record<string, unknown>).checkoutSessionId).toBe("cs_test_123");
    expect(record?.checkoutSessionId).toBe("cs_test_123");
  });

  it("marks success only from a non-success status (atomic guard)", async () => {
    const payments = fakePayments();
    const repository = createPaymentRepository({ payments: () => payments.collection });

    await repository.markSuccess("cs_test_123", { paymentIntentId: "pi_123" });

    const [filter, update] = payments.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toEqual({
      checkoutSessionId: "cs_test_123",
      status: { $in: ["INITIATED", "FAILED", "CANCELLED"] },
    });
    expect((update.$set as Record<string, unknown>).status).toBe("SUCCESS");
    expect((update.$set as Record<string, unknown>).paymentIntentId).toBe("pi_123");
    expect((update.$set as Record<string, unknown>).paidAt).toBeInstanceOf(Date);
  });

  it("never overrides a SUCCESS attempt when marking unsuccessful", async () => {
    const payments = fakePayments();
    const repository = createPaymentRepository({ payments: () => payments.collection });

    await repository.markUnsuccessfulById(paymentId, "FAILED", "gateway failed");

    const [filter, update] = payments.stubs.findOneAndUpdate.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(filter).toMatchObject({ status: { $in: ["INITIATED", "FAILED", "CANCELLED"] } });
    expect((filter._id as ObjectId).toHexString()).toBe(paymentId);
    expect((update.$set as Record<string, unknown>).status).toBe("FAILED");
  });

  it("maps legacy gateway documents without a Stripe session instead of throwing", async () => {
    const payments = fakePayments();
    const validatedAt = new Date("2026-01-03T02:00:00.000Z");
    payments.stubs.findOne.mockResolvedValue({
      _id: new ObjectId(paymentId),
      orderId: new ObjectId(orderId),
      buyerId: new ObjectId(buyerId),
      tranId: "PM_legacy1",
      sessionKey: "SESSION1",
      amount: 78,
      currency: "BDT",
      status: "SUCCESS",
      valId: "VAL1",
      bankTranId: "B1",
      cardType: "VISA",
      failureReason: null,
      createdAt: new Date("2026-01-03T01:00:00.000Z"),
      updatedAt: validatedAt,
      validatedAt,
    } as unknown as PaymentDocument);
    const repository = createPaymentRepository({ payments: () => payments.collection });

    const record = await repository.findByCheckoutSessionId("cs_test_missing");

    expect(payments.stubs.findOne).toHaveBeenCalledWith({ checkoutSessionId: "cs_test_missing" });
    expect(record).toMatchObject({
      checkoutSessionId: null,
      paymentIntentId: null,
      paidAt: validatedAt,
    });
  });

  it("rejects invalid order ids", async () => {
    const payments = fakePayments();
    const repository = createPaymentRepository({ payments: () => payments.collection });

    await expect(repository.findLatestByOrderId("nope")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
  });
});
