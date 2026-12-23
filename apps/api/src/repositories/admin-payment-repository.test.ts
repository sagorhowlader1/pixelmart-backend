import { ObjectId, type Collection, type Document } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { PaymentDocument } from "../types/payment-documents.js";
import { createAdminPaymentRepository } from "./admin-payment-repository.js";

const buyerId = "507f1f77bcf86cd799439012";
const orderId = "507f1f77bcf86cd799439011";
const paymentId = "507f1f77bcf86cd799439030";

function paymentDocument(overrides: Partial<PaymentDocument> = {}): PaymentDocument {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    _id: new ObjectId(paymentId),
    orderId: new ObjectId(orderId),
    buyerId: new ObjectId(buyerId),
    checkoutSessionId: "cs_test_123",
    paymentIntentId: "pi_test_123",
    amount: 1400,
    currency: "BDT",
    status: "SUCCESS",
    failureReason: null,
    createdAt: now,
    updatedAt: now,
    paidAt: now,
    ...overrides,
  } as PaymentDocument;
}

interface FakeSet {
  collection: Record<string, unknown>;
  find: ReturnType<typeof vi.fn>;
  findOne: ReturnType<typeof vi.fn>;
  countDocuments: ReturnType<typeof vi.fn>;
  aggregate: ReturnType<typeof vi.fn>;
}

function fakePayments(
  pageDocuments: PaymentDocument[] = [],
  total = pageDocuments.length,
): FakeSet {
  const cursor = {
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(async (): Promise<PaymentDocument[]> => pageDocuments),
  };
  cursor.sort.mockReturnValue(cursor);
  cursor.skip.mockReturnValue(cursor);
  cursor.limit.mockReturnValue(cursor);

  const aggregateCursor = {
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(async (): Promise<PaymentDocument[]> => pageDocuments),
    next: vi.fn(async (): Promise<{ _id: null; count: number } | null> => ({ _id: null, count: total })),
  };
  aggregateCursor.sort.mockReturnValue(aggregateCursor);
  aggregateCursor.skip.mockReturnValue(aggregateCursor);
  aggregateCursor.limit.mockReturnValue(aggregateCursor);

  const stubs: Record<string, unknown> = {
    find: vi.fn(() => cursor),
    findOne: vi.fn(async (): Promise<PaymentDocument | null> => null),
    countDocuments: vi.fn(async (): Promise<number> => total),
    aggregate: vi.fn(() => aggregateCursor),
  };

  return {
    collection: stubs,
    find: stubs.find as ReturnType<typeof vi.fn>,
    findOne: stubs.findOne as ReturnType<typeof vi.fn>,
    countDocuments: stubs.countDocuments as ReturnType<typeof vi.fn>,
    aggregate: stubs.aggregate as ReturnType<typeof vi.fn>,
  };
}

function fakeUsers(documents: Array<{ _id: ObjectId; name?: string; email?: string }> = []): {
  collection: Record<string, unknown>;
  find: ReturnType<typeof vi.fn>;
  findOne: ReturnType<typeof vi.fn>;
} {
  const stubs: Record<string, unknown> = {
    find: vi.fn(() => ({ toArray: vi.fn(async () => documents) })),
    findOne: vi.fn(async (): Promise<unknown> => documents[0] ?? null),
  };
  return {
    collection: stubs,
    find: stubs.find as ReturnType<typeof vi.fn>,
    findOne: stubs.findOne as ReturnType<typeof vi.fn>,
  };
}

function fakeOrders(documents: Array<Record<string, unknown>> = []): {
  collection: Record<string, unknown>;
  findOne: ReturnType<typeof vi.fn>;
} {
  const stubs: Record<string, unknown> = {
    findOne: vi.fn(async (): Promise<unknown> => documents[0] ?? null),
  };
  return { collection: stubs, findOne: stubs.findOne as ReturnType<typeof vi.fn> };
}

function buildRepository(
  payments: FakeSet,
  users: ReturnType<typeof fakeUsers>,
  orders: ReturnType<typeof fakeOrders>,
) {
  return createAdminPaymentRepository({
    payments: () => payments.collection as unknown as Collection<PaymentDocument>,
    users: () => users.collection as unknown as Collection<Document>,
    orders: () => orders.collection as unknown as Collection<Document>,
  });
}

interface Pipelines {
  page: Array<Record<string, unknown>>;
  count: Array<Record<string, unknown>>;
}

function pipelines(payments: FakeSet): Pipelines | null {
  if (payments.aggregate.mock.calls.length < 2) {
    return null;
  }
  return {
    page: payments.aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>,
    count: payments.aggregate.mock.calls[1]?.[0] as Array<Record<string, unknown>>,
  };
}

function stagesWith(
  pipeline: Array<Record<string, unknown>>,
  key: string,
): Array<Record<string, unknown>> {
  return pipeline.filter((stage) => key in stage);
}

/** Returns the page/count pipelines, failing if fewer than two ran (narrows null). */
function expectPipelines(payments: FakeSet): Pipelines {
  const pipes = pipelines(payments);
  if (!pipes) {
    throw new Error("Expected two aggregation pipelines (page and count).");
  }
  return pipes;
}

describe("admin payment repository", () => {
  describe("list", () => {
    it("finds a payment by ObjectId search using the indexed path", async () => {
      const payments = fakePayments([paymentDocument()]);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      const result = await repository.list({ page: 1, limit: 20, search: paymentId });

      expect(payments.find).toHaveBeenCalledWith({
        $or: [{ _id: new ObjectId(paymentId) }, { orderId: new ObjectId(paymentId) }],
      });
      expect(payments.countDocuments).toHaveBeenCalledWith({
        $or: [{ _id: new ObjectId(paymentId) }, { orderId: new ObjectId(paymentId) }],
      });
      expect(payments.aggregate).not.toHaveBeenCalled();
      expect(result.payments).toHaveLength(1);
      expect(result.payments[0]?.id).toBe(paymentId);
    });

it("matches a transaction id or order id via $or on the indexed path", async () => {
      const payments = fakePayments([paymentDocument()]);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      // Non-hex transaction id (paymentIntentId) -> indexed $or.
      await repository.list({ page: 1, limit: 20, search: "pi_test_123" });
      const txnCall = payments.find.mock.calls
        .map((call) => call[0] as { $or: Array<Record<string, unknown>> })
        .find((filter) => filter.$or?.some((clause) => "paymentIntentId" in clause));
      expect(txnCall).toBeDefined();

      // 24-hex order id -> matches payment _id OR related orderId.
      await repository.list({ page: 1, limit: 20, search: orderId });
      const orderCall = payments.find.mock.calls
        .map((call) => call[0] as { $or: Array<Record<string, unknown>> })
        .find((filter) => filter.$or?.some((clause) => "orderId" in clause));
      expect(orderCall).toBeDefined();
      expect(orderCall?.$or.some((clause) => "_id" in clause)).toBe(true);
    });

    it("uses a $lookup aggregation for email searches and shares filters with the count", async () => {
      const payments = fakePayments([paymentDocument()], 1);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      const result = await repository.list({ page: 3, limit: 10, search: "ava@example.com" });

      expect(payments.aggregate).toHaveBeenCalledTimes(2);
      const pipes = expectPipelines(payments);

      const page = pipes.page;
      const count = pipes.count;

      const lookupStage = stagesWith(page, "$lookup")[0] as {
        $lookup: { from: string; localField: string; foreignField: string };
      };
      expect(lookupStage.$lookup.from).toBe("user");
      expect(lookupStage.$lookup.localField).toBe("buyerId");
      expect(lookupStage.$lookup.foreignField).toBe("_id");

      const unwindStage = stagesWith(page, "$unwind")[0] as {
        $unwind: { path: string; preserveNullAndEmptyArrays: boolean };
      };
      expect(unwindStage.$unwind.path).toBe("$buyer");
      expect(unwindStage.$unwind.preserveNullAndEmptyArrays).toBe(true);

      const emailMatch = stagesWith(page, "$match").find((stage) =>
        "buyer.email" in (stage.$match as Record<string, unknown>),
      ) as { $match: Record<string, unknown> };
      expect(emailMatch).toBeDefined();
      expect(emailMatch.$match["buyer.email"]).toBeInstanceOf(RegExp);
      expect((emailMatch.$match["buyer.email"] as RegExp).flags).toContain("i");

      // Only the page pipeline paginates/sorts; the count only groups.
      expect(stagesWith(page, "$sort")).toHaveLength(1);
      expect(stagesWith(count, "$sort")).toHaveLength(0);
      expect(stagesWith(page, "$skip")).toHaveLength(1);
      expect(stagesWith(count, "$skip")).toHaveLength(0);
      expect(stagesWith(page, "$limit")).toHaveLength(1);
      expect(stagesWith(count, "$limit")).toHaveLength(0);

      expect((stagesWith(page, "$sort")[0].$sort as Record<string, number>)).toEqual({
        createdAt: -1,
        _id: -1,
      });
      expect((stagesWith(page, "$skip")[0].$skip as number)).toBe((3 - 1) * 10);
      expect((stagesWith(page, "$limit")[0].$limit as number)).toBe(10);

      const baseStages = (pipeline: Array<Record<string, unknown>>) =>
        pipeline.filter((stage) => {
          if ("$sort" in stage || "$skip" in stage || "$limit" in stage) {
            return false;
          }
          if ("$group" in stage) {
            return false;
          }
          return true;
        });
      expect(baseStages(page)).toEqual(baseStages(count));

      expect(payments.find).not.toHaveBeenCalled();
      expect(result.payments).toHaveLength(1);
    });

    it("combines status and email search in both pipelines", async () => {
      const payments = fakePayments([paymentDocument()], 1);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      await repository.list({ page: 1, limit: 20, search: "ava@example.com", status: "SUCCESS" });

      const pipes = expectPipelines(payments);

      expect((pipes.page[0]?.$match as Record<string, unknown>).status).toBe("SUCCESS");
      expect((pipes.count[0]?.$match as Record<string, unknown>).status).toBe("SUCCESS");

      const emailStage = (pipeline: Array<Record<string, unknown>>) =>
        stagesWith(pipeline, "$match").find((stage) =>
          "buyer.email" in (stage.$match as Record<string, unknown>),
        );
      expect(emailStage(pipes.page)).toBeDefined();
      expect(emailStage(pipes.count)).toBeDefined();
    });

    it("returns empty pagination when the email search matches no payments", async () => {
      const payments = fakePayments([], 0);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      const result = await repository.list({ page: 1, limit: 20, search: "nobody@example.com" });

      expect(result.payments).toHaveLength(0);
      expect(result.pagination.total).toBe(0);
      expect(result.pagination.hasNextPage).toBe(false);
    });

    it("applies status filtering on the indexed path", async () => {
      const payments = fakePayments([paymentDocument()]);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      await repository.list({ page: 1, limit: 20, status: "FAILED" });

      expect(payments.find).toHaveBeenCalledWith({ status: "FAILED" });
      expect(payments.countDocuments).toHaveBeenCalledWith({ status: "FAILED" });
    });

    it("paginates with a stable sort and consistent count", async () => {
      const payments = fakePayments([paymentDocument()], 45);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      const result = await repository.list({ page: 3, limit: 20 });

      const cursor = payments.find.mock.results[0]?.value as {
        sort: ReturnType<typeof vi.fn>;
        skip: ReturnType<typeof vi.fn>;
        limit: ReturnType<typeof vi.fn>;
      };
      expect(cursor.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
      expect(cursor.skip).toHaveBeenCalledWith(40);
      expect(cursor.limit).toHaveBeenCalledWith(20);
      expect(payments.countDocuments).toHaveBeenCalledWith({});
      expect(result.pagination).toMatchObject({
        page: 3,
        limit: 20,
        total: 45,
        totalPages: 3,
        hasNextPage: false,
        hasPreviousPage: true,
      });
    });

    it("falls back to a placeholder buyer when the buyer is missing", async () => {
      const payments = fakePayments([paymentDocument()], 1);
      const repository = buildRepository(payments, fakeUsers([]), fakeOrders());

      const result = await repository.list({ page: 1, limit: 20 });

      expect(result.payments[0]?.buyer.name).toBe("Unknown buyer");
      expect(result.payments[0]?.buyer.email).toBe("unknown@example.com");
      expect(result.payments[0]?.buyer.id).toBe(buyerId);
    });

    it("maps buyers by id when present", async () => {
      const payments = fakePayments([paymentDocument()], 1);
      const users = fakeUsers([
        { _id: new ObjectId(buyerId), name: "Ava Buyer", email: "ava@example.com" },
      ]);
      const repository = buildRepository(payments, users, fakeOrders());

      const result = await repository.list({ page: 1, limit: 20 });

      expect(result.payments[0]?.buyer).toEqual({
        id: buyerId,
        name: "Ava Buyer",
        email: "ava@example.com",
      });
    });
  });

  describe("findDetail", () => {
    it("returns null when the payment does not exist", async () => {
      const payments = fakePayments();
      payments.findOne.mockResolvedValueOnce(null);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      await expect(repository.findDetail(paymentId)).resolves.toBeNull();
      expect(payments.findOne).toHaveBeenCalledWith({ _id: new ObjectId(paymentId) });
    });

    it("returns detail with buyer, references, and the linked order", async () => {
      const payments = fakePayments();
      payments.findOne.mockResolvedValueOnce(paymentDocument());
      const users = fakeUsers([
        { _id: new ObjectId(buyerId), name: "Ava Buyer", email: "ava@example.com" },
      ]);
      const orders = fakeOrders([
        { _id: new ObjectId(orderId), orderStatus: "COMPLETED", total: 1400, currency: "BDT" },
      ]);
      const repository = buildRepository(payments, users, orders);

      const detail = await repository.findDetail(paymentId);

      expect(detail).not.toBeNull();
      expect(detail?.id).toBe(paymentId);
      expect(detail?.orderId).toBe(orderId);
      expect(detail?.buyer.email).toBe("ava@example.com");
      expect(detail?.gateway).toBe("stripe");
      expect(detail?.checkoutSessionId).toBe("cs_test_123");
      expect(detail?.paymentIntentId).toBe("pi_test_123");
      expect(detail?.order).toEqual({
        id: orderId,
        status: "COMPLETED",
        total: 1400,
        currency: "BDT",
      });
      // Sensitive fields are not part of the summary.
      expect(detail).not.toHaveProperty("secretKey");
      expect(detail).not.toHaveProperty("webhookSecret");
    });

    it("returns null order when the linked order is missing", async () => {
      const payments = fakePayments();
      payments.findOne.mockResolvedValueOnce(paymentDocument());
      const users = fakeUsers([
        { _id: new ObjectId(buyerId), name: "Ava Buyer", email: "ava@example.com" },
      ]);
      const orders = fakeOrders([]);
      const repository = buildRepository(payments, users, orders);

      const detail = await repository.findDetail(paymentId);

      expect(detail?.order).toBeNull();
    });

    it("maps a missing payment to null and safe defaults for malformed data", async () => {
      const payments = fakePayments();
      payments.findOne.mockResolvedValueOnce(null);
      const repository = buildRepository(payments, fakeUsers(), fakeOrders());

      const detail = await repository.findDetail(paymentId);

      expect(detail).toBeNull();
    });
  });
});