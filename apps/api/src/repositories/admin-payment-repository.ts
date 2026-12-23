import type {
  AdminPaymentDetail,
  AdminPaymentListItem,
  AdminPaymentPagination,
} from "@pixelmart/shared";
import { ObjectId, type Collection, type Document, type Filter } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { PaymentDocument } from "../types/payment-documents.js";

const PAYMENT_COLLECTION = "payments";
const USER_COLLECTION = "user";
const ORDER_COLLECTION = "orders";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface AdminPaymentRepositoryDependencies {
  payments?: () => Collection<PaymentDocument>;
  users?: () => Collection<Document>;
  orders?: () => Collection<Document>;
}

export interface AdminPaymentRepository {
  list(options: {
    page: number;
    limit: number;
    search?: string;
    status?: string;
  }): Promise<{ payments: AdminPaymentListItem[]; pagination: AdminPaymentPagination }>;
  findDetail(id: string): Promise<AdminPaymentDetail | null>;
}

interface UserRecord {
  _id: ObjectId;
  name?: unknown;
  email?: unknown;
}

interface OrderRecord {
  _id: ObjectId;
  orderStatus: unknown;
  total: unknown;
  currency: unknown;
}

interface PaymentRecord {
  _id: ObjectId;
  orderId: ObjectId;
  buyerId: ObjectId;
  checkoutSessionId?: unknown;
  paymentIntentId?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
  failureReason?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  paidAt?: unknown;
}

function isObjectId(value: string): value is string {
  return OBJECT_ID_PATTERN.test(value);
}

function toObjectId(id: string, label: string): ObjectId {
  if (!isObjectId(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }
  return new ObjectId(id);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function asDate(value: unknown): Date | null {
  return value instanceof Date ? value : null;
}

function toSummary(
  record: PaymentRecord,
  buyer: { id: string; name: string; email: string },
): AdminPaymentListItem {
  if (
    !(record._id instanceof ObjectId) ||
    !(record.orderId instanceof ObjectId) ||
    !(record.buyerId instanceof ObjectId) ||
    !isNonNegativeFinite(record.amount) ||
    typeof record.currency !== "string" ||
    record.currency.trim() === "" ||
    typeof record.status !== "string" ||
    asDate(record.createdAt) === null
  ) {
    throw new ApiError(500, "INVALID_PAYMENT", "Stored payment data is invalid.");
  }

  return {
    id: record._id.toHexString(),
    orderId: record.orderId.toHexString(),
    buyer,
    gateway: "stripe",
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    createdAt: (record.createdAt as Date).toISOString(),
    paidAt: asDate(record.paidAt)?.toISOString() ?? null,
  };
}

function toPaymentDetail(record: PaymentRecord, buyer: { id: string; name: string; email: string }): AdminPaymentDetail {
  if (
    !(record._id instanceof ObjectId) ||
    !(record.orderId instanceof ObjectId) ||
    !(record.buyerId instanceof ObjectId) ||
    !isNonNegativeFinite(record.amount) ||
    typeof record.currency !== "string" ||
    record.currency.trim() === "" ||
    typeof record.status !== "string" ||
    asDate(record.createdAt) === null ||
    asDate(record.updatedAt) === null
  ) {
    throw new ApiError(500, "INVALID_PAYMENT", "Stored payment data is invalid.");
  }

  return {
    id: record._id.toHexString(),
    orderId: record.orderId.toHexString(),
    buyer,
    gateway: "stripe",
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    createdAt: (record.createdAt as Date).toISOString(),
    paidAt: asDate(record.paidAt)?.toISOString() ?? null,
    updatedAt: (record.updatedAt as Date).toISOString(),
    checkoutSessionId: typeof record.checkoutSessionId === "string" ? record.checkoutSessionId : null,
    paymentIntentId: typeof record.paymentIntentId === "string" ? record.paymentIntentId : null,
    failureReason: typeof record.failureReason === "string" ? record.failureReason : null,
    order: null,
  };
}

function fallbackBuyer(buyerId: string): { id: string; name: string; email: string } {
  return { id: buyerId, name: "Unknown buyer", email: "unknown@example.com" };
}

export function createAdminPaymentRepository(
  dependencies: AdminPaymentRepositoryDependencies = {},
): AdminPaymentRepository {
  const paymentsCollection =
    dependencies.payments ?? (() => getCollection<PaymentDocument>(PAYMENT_COLLECTION));
  const usersCollection =
    dependencies.users ?? (() => getCollection<UserRecord>(USER_COLLECTION));
  const ordersCollection =
    dependencies.orders ?? (() => getCollection<OrderRecord>(ORDER_COLLECTION));

  async function attachBuyers(
    records: PaymentRecord[],
  ): Promise<Map<string, { id: string; name: string; email: string }>> {
    const buyerIds = [...new Set(records.map((record) => record.buyerId.toHexString()))];
    if (buyerIds.length === 0) {
      return new Map();
    }
    const documents = await usersCollection()
      .find(
        { _id: { $in: buyerIds.map((id) => new ObjectId(id)) } },
        { projection: { _id: 1, name: 1, email: 1 } },
      )
      .toArray();
    const map = new Map<string, { id: string; name: string; email: string }>();
    for (const document of documents) {
      if (typeof document.name === "string" && typeof document.email === "string") {
        map.set(document._id.toHexString(), {
          id: document._id.toHexString(),
          name: document.name,
          email: document.email,
        });
      }
    }
    return map;
  }

  return {
    async list({ page, limit, search, status }): Promise<{
      payments: AdminPaymentListItem[];
      pagination: AdminPaymentPagination;
    }> {
      const trimmedSearch = search?.trim();
      const isObjectIdSearch = trimmedSearch ? isObjectId(trimmedSearch) : false;
      // An email contains "@"; everything else is treated as an id/transaction
      // search (payment id, order id, Stripe session/intent id) on the indexed path.
      const emailQuery =
        trimmedSearch && trimmedSearch.includes("@") && !isObjectIdSearch ? trimmedSearch : null;
      const emailSearch = emailQuery !== null;

      if (emailSearch) {
        // Email searches use a $lookup so matching buyers are never truncated by
        // an id cap and we never build an oversized $in array.
        const pattern = new RegExp(escapeRegExp(emailQuery), "i");
        const basePipeline: Document[] = [
          { $match: { ...(status ? { status } : {}) } },
          {
            $lookup: {
              from: USER_COLLECTION,
              localField: "buyerId",
              foreignField: "_id",
              as: "buyer",
            },
          },
          { $unwind: { path: "$buyer", preserveNullAndEmptyArrays: true } },
          { $match: { "buyer.email": pattern } },
        ];
        const sortStage: Document = { $sort: { createdAt: -1, _id: -1 } };
        const paginateStage: Document[] = [
          { $skip: (page - 1) * limit },
          { $limit: limit },
        ];

        const [documents, total] = await Promise.all([
          paymentsCollection()
            .aggregate<PaymentRecord>([...basePipeline, sortStage, ...paginateStage])
            .toArray(),
          paymentsCollection()
            .aggregate<{ _id: null; count: number }>([
              ...basePipeline,
              { $group: { _id: null, count: { $sum: 1 } } },
            ])
            .next(),
        ]);

        const totalCount = total?.count ?? 0;
        const records = documents.map((document) => document as PaymentRecord);
        const buyerMap = await attachBuyers(records);

        const payments: AdminPaymentListItem[] = records.map((record) =>
          toSummary(record, buyerMap.get(record.buyerId.toHexString()) ?? fallbackBuyer(record.buyerId.toHexString())),
        );

        const totalPages = Math.ceil(totalCount / limit);
        return {
          payments,
          pagination: {
            page,
            limit,
            total: totalCount,
            totalPages,
            hasNextPage: page < totalPages,
            hasPreviousPage: page > 1,
          },
        };
      }

      const filter: Filter<PaymentDocument> = {};
      if (status) {
        filter.status = status as PaymentDocument["status"];
      }

      if (trimmedSearch) {
        if (isObjectIdSearch) {
          // 24-hex matches either the payment id itself or a related order id.
          filter.$or = [{ _id: toObjectId(trimmedSearch as string, "Payment ID") }, { orderId: new ObjectId(trimmedSearch) }];
        } else {
          // Match transaction ids (paymentIntentId), checkout session ids, or order ids.
          const clauses: Document[] = [
            { paymentIntentId: trimmedSearch },
            { checkoutSessionId: trimmedSearch },
          ];
          const orderId = toObjectIdSafe(trimmedSearch);
          if (orderId) {
            clauses.push({ orderId });
          }
          filter.$or = clauses;
        }
      }

      const skip = (page - 1) * limit;
      const [documents, total] = await Promise.all([
        paymentsCollection()
          .find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .toArray(),
        paymentsCollection().countDocuments(filter),
      ]);

      const records = documents.map((document) => document as unknown as PaymentRecord);
      const buyerMap = await attachBuyers(records);

      const payments: AdminPaymentListItem[] = records.map((record) =>
        toSummary(record, buyerMap.get(record.buyerId.toHexString()) ?? fallbackBuyer(record.buyerId.toHexString())),
      );

      const totalPages = Math.ceil(total / limit);
      return {
        payments,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1,
        },
      };
    },

    async findDetail(id: string): Promise<AdminPaymentDetail | null> {
      const document = await paymentsCollection().findOne({ _id: toObjectId(id, "Payment ID") });
      if (!document) {
        return null;
      }

      const record = document as unknown as PaymentRecord;
      const buyer = await usersCollection().findOne(
        { _id: new ObjectId(record.buyerId.toHexString()) },
        { projection: { _id: 1, name: 1, email: 1 } },
      );
      const order = await ordersCollection().findOne(
        { _id: record.orderId },
        { projection: { _id: 1, orderStatus: 1, total: 1, currency: 1 } },
      );

      const buyerView =
        buyer && typeof buyer.name === "string" && typeof buyer.email === "string"
          ? { id: record.buyerId.toHexString(), name: buyer.name, email: buyer.email }
          : fallbackBuyer(record.buyerId.toHexString());

      const detail = toPaymentDetail(record, buyerView);
      detail.order = order
        ? {
            id: order._id.toHexString(),
            status: typeof order.orderStatus === "string" ? order.orderStatus : "UNKNOWN",
            total: isNonNegativeFinite(order.total) ? order.total : 0,
            currency: typeof order.currency === "string" ? order.currency : "",
          }
        : null;

      return detail;
    },
  };
}

function toObjectIdSafe(value: string): ObjectId | null {
  if (!isObjectId(value)) {
    return null;
  }
  try {
    return new ObjectId(value);
  } catch {
    return null;
  }
}

export const adminPaymentRepository = createAdminPaymentRepository();