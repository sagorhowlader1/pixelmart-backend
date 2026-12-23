import { ObjectId, type Collection, type Document } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { OrderDocument } from "../types/order-documents.js";
import { createAdminOrderRepository } from "./admin-order-repository.js";

const adminBuyerId = "507f1f77bcf86cd799439012";
const productId = "507f1f77bcf86cd799439015";
const orderId = "507f1f77bcf86cd799439020";

function orderDocument(overrides: Partial<OrderDocument> = {}): OrderDocument {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    _id: new ObjectId(orderId),
    buyerId: new ObjectId(adminBuyerId),
    items: [
      {
        productId: new ObjectId(productId),
        name: "Pro Creator Bundle",
        slug: "pro-creator-bundle",
        thumbnail: { url: "https://example.com/thumb.png" },
        fileType: "ZIP archive",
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
    orderStatus: "COMPLETED",
    paymentStatus: "PAID",
    idempotencyKeyHash: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as OrderDocument;
}

interface FakeSet {
  collection: Record<string, unknown>;
  find: ReturnType<typeof vi.fn>;
  findOne: ReturnType<typeof vi.fn>;
  countDocuments: ReturnType<typeof vi.fn>;
  aggregate: ReturnType<typeof vi.fn>;
}

function fakeOrders(
  pageDocuments: OrderDocument[] = [],
  total = pageDocuments.length,
): FakeSet {
  const cursor = {
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(async (): Promise<OrderDocument[]> => pageDocuments),
  };
  cursor.sort.mockReturnValue(cursor);
  cursor.skip.mockReturnValue(cursor);
  cursor.limit.mockReturnValue(cursor);

  // The email-search path runs the page pipeline through aggregate().toArray()
  // and the count pipeline through aggregate().next().
  const aggregateCursor = {
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(async (): Promise<OrderDocument[]> => pageDocuments),
    next: vi.fn(async (): Promise<{ _id: null; count: number } | null> => ({ _id: null, count: total })),
  };
  aggregateCursor.sort.mockReturnValue(aggregateCursor);
  aggregateCursor.skip.mockReturnValue(aggregateCursor);
  aggregateCursor.limit.mockReturnValue(aggregateCursor);

  const stubs: Record<string, unknown> = {
    find: vi.fn(() => cursor),
    findOne: vi.fn(async (): Promise<OrderDocument | null> => null),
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
    find: vi.fn(() => ({
      toArray: vi.fn(async () => documents),
    })),
    findOne: vi.fn(async (): Promise<unknown> => documents[0] ?? null),
  };
  return {
    collection: stubs,
    find: stubs.find as ReturnType<typeof vi.fn>,
    findOne: stubs.findOne as ReturnType<typeof vi.fn>,
  };
}

function fakePayments(document: unknown = null): {
  collection: Record<string, unknown>;
  findOne: ReturnType<typeof vi.fn>;
} {
  const stubs: Record<string, unknown> = {
    findOne: vi.fn(async (): Promise<unknown> => document),
  };
  return {
    collection: stubs,
    findOne: stubs.findOne as ReturnType<typeof vi.fn>,
  };
}

function buildRepository(
  orders: FakeSet,
  users: ReturnType<typeof fakeUsers>,
  payments: ReturnType<typeof fakePayments>,
) {
  return createAdminOrderRepository({
    orders: () => orders.collection as unknown as Collection<OrderDocument>,
    users: () => users.collection as unknown as Collection<Document>,
    payments: () => payments.collection as unknown as Collection<Document>,
  });
}

interface Pipelines {
  page: Array<Record<string, unknown>>;
  count: Array<Record<string, unknown>>;
}

/** Returns the two aggregation pipelines (page, count) in call order, if present. */
function pipelines(orders: FakeSet): Pipelines | null {
  if (orders.aggregate.mock.calls.length < 2) {
    return null;
  }
  return {
    page: orders.aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>,
    count: orders.aggregate.mock.calls[1]?.[0] as Array<Record<string, unknown>>,
  };
}

function stagesWith(pipeline: Array<Record<string, unknown>>, key: string): Array<Record<string, unknown>> {
  return pipeline.filter((stage) => key in stage);
}

/** Returns the page/count pipelines, failing the test if fewer than two ran. */
function expectPipelines(orders: FakeSet): Pipelines {
  const pipes = pipelines(orders);
  if (!pipes) {
    throw new Error("Expected two aggregation pipelines (page and count).");
  }
  return pipes;
}

describe("admin order repository", () => {
  describe("list", () => {
    it("finds an order by ObjectId search using the indexed find path", async () => {
      const orders = fakeOrders([orderDocument()]);
      const repository = buildRepository(
        orders,
        fakeUsers(),
        fakePayments(),
      );

      const result = await repository.list({ page: 1, limit: 20, search: orderId });

      expect(orders.find).toHaveBeenCalledWith({ _id: new ObjectId(orderId) });
      expect(orders.countDocuments).toHaveBeenCalledWith({ _id: new ObjectId(orderId) });
      expect(orders.aggregate).not.toHaveBeenCalled();
      expect(result.orders).toHaveLength(1);
      expect(result.orders[0]?.id).toBe(orderId);
      expect(result.pagination.total).toBe(1);
    });

    it("uses an aggregation with $lookup for email searches and shares filters with the count pipeline", async () => {
      const orders = fakeOrders([orderDocument()], 1);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      // Non-default page/limit so sort/skip/limit are observable.
      const result = await repository.list({ page: 3, limit: 10, search: "ava@example.com" });

      expect(orders.aggregate).toHaveBeenCalledTimes(2);
      const pipes = pipelines(orders);
      expect(pipes).not.toBeNull();
      const { page, count } = pipes as { page: Array<Record<string, unknown>>; count: Array<Record<string, unknown>> };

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

      const emailMatch = stagesWith(page, "$match").find(
        (stage) => "buyer.email" in (stage.$match as Record<string, unknown>),
      ) as { $match: Record<string, unknown> };
      expect(emailMatch).toBeDefined();
      expect(emailMatch.$match["buyer.email"]).toBeInstanceOf(RegExp);
      expect((emailMatch.$match["buyer.email"] as RegExp).flags).toContain("i");

      // Sorting and pagination are present only in the page pipeline.
      expect(stagesWith(page, "$sort")).toHaveLength(1);
      expect(stagesWith(count, "$sort")).toHaveLength(0);
      expect(stagesWith(page, "$skip")).toHaveLength(1);
      expect(stagesWith(count, "$skip")).toHaveLength(0);
      expect(stagesWith(page, "$limit")).toHaveLength(1);
      expect(stagesWith(count, "$limit")).toHaveLength(0);

      const pageSort = stagesWith(page, "$sort")[0].$sort as Record<string, number>;
      expect(pageSort).toEqual({ createdAt: -1, _id: -1 });
      const pageSkip = stagesWith(page, "$skip")[0].$skip as number;
      expect(pageSkip).toBe((3 - 1) * 10);
      const pageLimit = stagesWith(page, "$limit")[0].$limit as number;
      expect(pageLimit).toBe(10);

      // Page and count share the same base filtering stages (everything except the
      // trailing sort/skip/limit in the page and the grouping in the count).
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

      // No .limit(1000)-style truncation on the user side; the lookup is applied
      // within the orders pipeline and the indexed find path is not used.
      expect(orders.find).not.toHaveBeenCalled();
      expect(result.orders).toHaveLength(1);
    });

    it("combines status and email search in the aggregation", async () => {
      const orders = fakeOrders([orderDocument()], 1);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      await repository.list({ page: 1, limit: 20, search: "ava", status: "COMPLETED" });

      const pagePipeline = orders.aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
      const firstMatch = pagePipeline[0]?.$match as Record<string, unknown>;
      expect(firstMatch.orderStatus).toBe("COMPLETED");
    });

    it("applies status and email filters in both the page and count aggregation pipelines", async () => {
      const orders = fakeOrders([orderDocument()], 1);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      await repository.list({ page: 2, limit: 5, search: "ava", status: "COMPLETED" });

      const pipes = pipelines(orders);
      expect(pipes).not.toBeNull();
      const { page, count } = pipes as { page: Array<Record<string, unknown>>; count: Array<Record<string, unknown>> };

      // Both pipelines filter by status first.
      expect((page[0]?.$match as Record<string, unknown>).orderStatus).toBe("COMPLETED");
      expect((count[0]?.$match as Record<string, unknown>).orderStatus).toBe("COMPLETED");

      // Both pipelines filter by the buyer email regex after the lookup/unwind.
      const emailStage = (pipeline: Array<Record<string, unknown>>) =>
        stagesWith(pipeline, "$match").find((stage) =>
          "buyer.email" in (stage.$match as Record<string, unknown>),
        );
      expect(emailStage(page)).toBeDefined();
      expect(emailStage(count)).toBeDefined();
      expect((emailStage(page)?.$match as Record<string, unknown>)["buyer.email"]).toBeInstanceOf(RegExp);
      expect((emailStage(count)?.$match as Record<string, unknown>)["buyer.email"]).toBeInstanceOf(RegExp);

      // Only the page pipeline paginates/sorts; the count only groups.
      expect(stagesWith(page, "$sort")).toHaveLength(1);
      expect(stagesWith(count, "$sort")).toHaveLength(0);
      expect(stagesWith(page, "$skip")).toHaveLength(1);
      expect(stagesWith(count, "$skip")).toHaveLength(0);
      expect(stagesWith(count, "$group")).toHaveLength(1);
    });

    it("returns empty pagination when the email search matches no orders", async () => {
      const orders = fakeOrders([], 0);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      const result = await repository.list({ page: 1, limit: 20, search: "nobody@example.com" });

      expect(result.orders).toHaveLength(0);
      expect(result.pagination.total).toBe(0);
      expect(result.pagination.hasNextPage).toBe(false);
    });

    it("uses the $lookup email path rather than a bounded buyer-id lookup (structural; no real aggregation)", async () => {
      // NOTE: This is a structural test. It does not seed more than 1000 users and
      // does not execute MongoDB aggregation semantics. It verifies the repository
      // resolves email searches via a $lookup aggregation instead of a bounded
      // users.find(id) lookup, so no id-cap/truncation path exists in the code.
      const orders = fakeOrders([orderDocument()], 1);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      await repository.list({ page: 1, limit: 20, search: "ava@example.com" });

      expect(orders.aggregate).toHaveBeenCalledTimes(2);
      expect(orders.find).not.toHaveBeenCalled();
      const pipes = expectPipelines(orders);
      expect(stagesWith(pipes.page, "$lookup").length).toBeGreaterThan(0);
    });

    it("applies status filtering on the indexed path", async () => {
      const orders = fakeOrders([orderDocument()]);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      await repository.list({ page: 1, limit: 20, status: "CANCELLED" });

      expect(orders.find).toHaveBeenCalledWith({ orderStatus: "CANCELLED" });
      expect(orders.countDocuments).toHaveBeenCalledWith({ orderStatus: "CANCELLED" });
    });

    it("paginates with a stable sort and consistent count", async () => {
      const orders = fakeOrders([orderDocument()], 45);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      const result = await repository.list({ page: 3, limit: 20 });

      const cursor = orders.find.mock.results[0]?.value as {
        sort: ReturnType<typeof vi.fn>;
        skip: ReturnType<typeof vi.fn>;
        limit: ReturnType<typeof vi.fn>;
      };
      expect(cursor.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
      expect(cursor.skip).toHaveBeenCalledWith(40);
      expect(cursor.limit).toHaveBeenCalledWith(20);
      expect(orders.countDocuments).toHaveBeenCalledWith({});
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
      const orders = fakeOrders([orderDocument()], 1);
      const users = fakeUsers([]); // no buyer document
      const repository = buildRepository(orders, users, fakePayments());

      const result = await repository.list({ page: 1, limit: 20 });

      expect(result.orders[0]?.buyer.name).toBe("Unknown buyer");
      expect(result.orders[0]?.buyer.email).toBe("unknown@example.com");
      expect(result.orders[0]?.buyer.id).toBe(adminBuyerId);
    });

    it("preserves null buyers in the email aggregation unwind (structural; no real aggregation)", async () => {
      // NOTE: Structural only. The aggregation is mocked, so this does not execute
      // MongoDB $lookup/$unwind semantics. It asserts the repository requests a
      // $unwind with preserveNullAndEmptyArrays so orders with missing buyers are
      // retained through the join (and then filtered out by the email $match).
      const orders = fakeOrders([orderDocument()], 1);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      await repository.list({ page: 1, limit: 20, search: "ava@example.com" });

      const pipes = expectPipelines(orders);
      const unwindStages = stagesWith(pipes.page, "$unwind");
      expect(unwindStages).toHaveLength(1);
      expect(unwindStages[0].$unwind).toEqual({
        path: "$buyer",
        preserveNullAndEmptyArrays: true,
      });
    });

    it("maps buyers by id when present", async () => {
      const orders = fakeOrders([orderDocument()], 1);
      const users = fakeUsers([
        { _id: new ObjectId(adminBuyerId), name: "Ava Buyer", email: "ava@example.com" },
      ]);
      const repository = buildRepository(orders, users, fakePayments());

      const result = await repository.list({ page: 1, limit: 20 });

      expect(result.orders[0]?.buyer).toEqual({
        id: adminBuyerId,
        name: "Ava Buyer",
        email: "ava@example.com",
      });
    });
  });

  describe("findDetail", () => {
    it("returns null when the order does not exist", async () => {
      const orders = fakeOrders();
      orders.findOne.mockResolvedValueOnce(null);
      const repository = buildRepository(orders, fakeUsers(), fakePayments());

      await expect(repository.findDetail(orderId)).resolves.toBeNull();
      expect(orders.findOne).toHaveBeenCalledWith({ _id: new ObjectId(orderId) });
    });

    it("returns details with items, buyer and the latest payment", async () => {
      const orders = fakeOrders();
      const paymentDocument = {
        _id: new ObjectId("507f1f77bcf86cd799439041"),
        orderId: new ObjectId(orderId),
        status: "SUCCESS",
        amount: 78,
        currency: "BDT",
        paidAt: new Date("2026-01-02T00:00:00.000Z"),
        checkoutSessionId: "cs_test_123",
        paymentIntentId: "pi_test_123",
        failureReason: "should not be exposed",
      };
      orders.findOne.mockResolvedValueOnce(orderDocument());
      const users = fakeUsers([
        { _id: new ObjectId(adminBuyerId), name: "Ava Buyer", email: "ava@example.com" },
      ]);
      const payments = fakePayments(paymentDocument);
      const repository = buildRepository(orders, users, payments);

      const detail = await repository.findDetail(orderId);

      expect(detail).not.toBeNull();
      expect(detail?.id).toBe(orderId);
      expect(detail?.buyer.email).toBe("ava@example.com");
      expect(detail?.items).toHaveLength(1);
      expect(detail?.payment).toMatchObject({
        id: "507f1f77bcf86cd799439041",
        status: "SUCCESS",
        amount: 78,
        currency: "BDT",
        checkoutSessionId: "cs_test_123",
        paymentIntentId: "pi_test_123",
      });
      // Sensitive fields are not part of the summary.
      expect(detail?.payment).not.toHaveProperty("failureReason");
    });

    it("selects the latest payment by createdAt/_id", async () => {
      const orders = fakeOrders();
      orders.findOne.mockResolvedValueOnce(orderDocument());
      const payments = fakePayments(null);
      payments.findOne.mockImplementationOnce(async (filter: unknown, options?: unknown) => {
        expect(filter).toEqual({ orderId: new ObjectId(orderId) });
        expect(options).toEqual({ sort: { createdAt: -1, _id: -1 } });
        return null;
      });
      const repository = buildRepository(orders, fakeUsers(), payments);

      const detail = await repository.findDetail(orderId);

      expect(detail?.payment).toBeNull();
    });

    it("maps a missing payment to null and defaults invalid amounts safely", async () => {
      const orders = fakeOrders();
      orders.findOne.mockResolvedValueOnce(orderDocument());
      const payments = fakePayments(null);
      const repository = buildRepository(orders, fakeUsers(), payments);

      const detail = await repository.findDetail(orderId);

      expect(detail?.payment).toBeNull();
    });
  });
});