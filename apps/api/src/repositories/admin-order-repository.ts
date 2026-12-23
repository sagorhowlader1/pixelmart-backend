import type {
  AdminOrderDetail,
  AdminOrderListItem,
  AdminOrderPagination,
  AdminOrderPaymentSummary,
  OrderStatus,
} from "@pixelmart/shared";
import { ObjectId, type Collection, type Document, type Filter, type WithId } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { OrderDocument, OrderItemDocument } from "../types/order-documents.js";

const ORDER_COLLECTION = "orders";
const USER_COLLECTION = "user";
const PAYMENT_COLLECTION = "payments";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface AdminOrderRepositoryDependencies {
  orders?: () => Collection<OrderDocument>;
  users?: () => Collection<Document>;
  payments?: () => Collection<Document>;
}

export interface AdminOrderRepository {
  list(options: {
    page: number;
    limit: number;
    search?: string;
    status?: OrderStatus;
  }): Promise<{ orders: AdminOrderListItem[]; pagination: AdminOrderPagination }>;
  findDetail(id: string): Promise<AdminOrderDetail | null>;
}

interface UserRecord {
  _id: ObjectId;
  name?: unknown;
  email?: unknown;
}

interface PaymentRecord {
  _id: ObjectId;
  status?: unknown;
  amount?: unknown;
  currency?: unknown;
  paidAt?: unknown;
  checkoutSessionId?: unknown;
  paymentIntentId?: unknown;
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

function toItemRecord(item: OrderItemDocument): AdminOrderDetail["items"][number] {
  if (
    !(item.productId instanceof ObjectId) ||
    typeof item.name !== "string" ||
    typeof item.slug !== "string" ||
    typeof item.thumbnail?.url !== "string" ||
    typeof item.fileType !== "string" ||
    !Number.isInteger(item.quantity) ||
    !isNonNegativeFinite(item.regularPrice) ||
    !(item.discountPrice === null || isNonNegativeFinite(item.discountPrice)) ||
    !isNonNegativeFinite(item.unitPrice) ||
    !isNonNegativeFinite(item.lineTotal)
  ) {
    throw new ApiError(500, "INVALID_ORDER", "Stored order item data is invalid.");
  }

  return {
    productId: item.productId.toHexString(),
    name: item.name,
    slug: item.slug,
    thumbnail: { url: item.thumbnail.url },
    fileType: item.fileType,
    quantity: item.quantity,
    regularPrice: item.regularPrice,
    discountPrice: item.discountPrice,
    unitPrice: item.unitPrice,
    lineTotal: item.lineTotal,
  };
}

function toSummary(
  record: OrderRecord,
  buyer: { id: string; name: string; email: string },
): AdminOrderListItem {
  if (record.orderStatus !== "PENDING_PAYMENT" && record.orderStatus !== "COMPLETED" && record.orderStatus !== "CANCELLED") {
    throw new ApiError(500, "INVALID_ORDER", "Stored order status is invalid.");
  }

  return {
    id: record.id,
    buyer,
    itemCount: record.itemCount,
    subtotal: record.subtotal,
    discount: record.discount,
    total: record.total,
    currency: record.currency,
    orderStatus: record.orderStatus,
    paymentStatus: record.paymentStatus as AdminOrderListItem["paymentStatus"],
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toPaymentSummary(document: PaymentRecord | null): AdminOrderPaymentSummary | null {
  if (!document || !(document._id instanceof ObjectId)) {
    return null;
  }

  return {
    id: document._id.toHexString(),
    status: typeof document.status === "string" ? document.status : "UNKNOWN",
    amount: isNonNegativeFinite(document.amount) ? document.amount : 0,
    currency: typeof document.currency === "string" ? document.currency : "",
    paidAt: document.paidAt instanceof Date ? document.paidAt.toISOString() : null,
    checkoutSessionId: typeof document.checkoutSessionId === "string" ? document.checkoutSessionId : null,
    paymentIntentId: typeof document.paymentIntentId === "string" ? document.paymentIntentId : null,
  };
}

interface OrderRecord {
  id: string;
  buyerId: string;
  items: OrderItemDocument[];
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  orderStatus: "PENDING_PAYMENT" | "COMPLETED" | "CANCELLED";
  paymentStatus: string;
  createdAt: Date;
  updatedAt: Date;
}

function toOrderRecord(document: WithId<OrderDocument>): OrderRecord {
  return {
    id: document._id.toHexString(),
    buyerId: document.buyerId.toHexString(),
    items: document.items,
    itemCount: document.itemCount,
    subtotal: document.subtotal,
    discount: document.discount,
    total: document.total,
    currency: document.currency ?? "BDT",
    orderStatus: document.orderStatus,
    paymentStatus: document.paymentStatus,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function fallbackBuyer(buyerId: string): { id: string; name: string; email: string } {
  return { id: buyerId, name: "Unknown buyer", email: "unknown@example.com" };
}

export function createAdminOrderRepository(
  dependencies: AdminOrderRepositoryDependencies = {},
): AdminOrderRepository {
  const ordersCollection =
    dependencies.orders ?? (() => getCollection<OrderDocument>(ORDER_COLLECTION));
  const usersCollection =
    dependencies.users ?? (() => getCollection<UserRecord>(USER_COLLECTION));
  const paymentsCollection =
    dependencies.payments ?? (() => getCollection<PaymentRecord>(PAYMENT_COLLECTION));

  async function attachBuyers(
    records: OrderRecord[],
  ): Promise<Map<string, { id: string; name: string; email: string }>> {
    const buyerIds = [...new Set(records.map((record) => record.buyerId))];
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
      orders: AdminOrderListItem[];
      pagination: AdminOrderPagination;
    }> {
      const trimmedSearch = search?.trim();
      const isObjectIdSearch = trimmedSearch ? isObjectId(trimmedSearch) : false;
      const emailSearch = trimmedSearch && !isObjectIdSearch;

      // Email searches are applied with a $lookup so matching buyers are never
      // truncated by an id-cap and we never build an oversized $in array. Order-id
      // and unfiltered queries keep the indexed find/countDocuments path.
      if (emailSearch) {
        const pattern = new RegExp(escapeRegExp(trimmedSearch), "i");
        const basePipeline: Document[] = [
          { $match: { ...(status ? { orderStatus: status } : {}) } },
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
          ordersCollection()
            .aggregate<OrderDocument>([...basePipeline, sortStage, ...paginateStage])
            .toArray(),
          ordersCollection().aggregate<{ _id: null; count: number }>([
            ...basePipeline,
            { $group: { _id: null, count: { $sum: 1 } } },
          ]).next(),
        ]);

        const totalCount = total?.count ?? 0;
        const records = documents.map((document) => toOrderRecord(document as WithId<OrderDocument>));
        const buyerMap = await attachBuyers(records);

        const results: AdminOrderListItem[] = records.map((record) =>
          toSummary(record, buyerMap.get(record.buyerId) ?? fallbackBuyer(record.buyerId)),
        );

        const totalPages = Math.ceil(totalCount / limit);
        return {
          orders: results,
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

      const filter: Filter<OrderDocument> = {};
      if (status) {
        filter.orderStatus = status;
      }

      if (trimmedSearch && isObjectIdSearch) {
        filter._id = toObjectId(trimmedSearch as string, "Order ID");
      }

      const skip = (page - 1) * limit;
      const [documents, total] = await Promise.all([
        ordersCollection()
          .find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .toArray(),
        ordersCollection().countDocuments(filter),
      ]);

      const records = documents.map((document) => toOrderRecord(document as WithId<OrderDocument>));
      const buyerMap = await attachBuyers(records);

      const results: AdminOrderListItem[] = records.map((record) =>
        toSummary(record, buyerMap.get(record.buyerId) ?? fallbackBuyer(record.buyerId)),
      );

      const totalPages = Math.ceil(total / limit);
      return {
        orders: results,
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

    async findDetail(id: string): Promise<AdminOrderDetail | null> {
      const document = await ordersCollection().findOne({ _id: toObjectId(id, "Order ID") });
      if (!document) {
        return null;
      }

      const record = toOrderRecord(document as WithId<OrderDocument>);
      const buyer = await usersCollection().findOne(
        { _id: new ObjectId(record.buyerId) },
        { projection: { _id: 1, name: 1, email: 1 } },
      );
      const payment = await paymentsCollection().findOne(
        { orderId: new ObjectId(record.id) },
        { sort: { createdAt: -1, _id: -1 } },
      );

      const buyerView =
        buyer && typeof buyer.name === "string" && typeof buyer.email === "string"
          ? { id: record.buyerId, name: buyer.name, email: buyer.email }
          : fallbackBuyer(record.buyerId);

      return {
        ...toSummary(record, buyerView),
        items: record.items.map(toItemRecord),
        payment: toPaymentSummary(payment as PaymentRecord | null),
      };
    },
  };
}

export const adminOrderRepository = createAdminOrderRepository();