import {
  PAYMENT_CURRENCY,
  isOrderStatus,
  isPaymentStatus,
  type OrderStatus,
  type PaymentStatus,
} from "@pixelmart/shared";
import { MongoServerError, ObjectId, type Collection } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { OrderDocument, OrderItemDocument } from "../types/order-documents.js";

const ORDER_COLLECTION = "orders";

/** Internal order record. Idempotency data is never sent back in public API responses. */
export interface OrderRecord {
  id: string;
  buyerId: string;
  items: OrderItemRecord[];
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  idempotencyKeyHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderItemRecord {
  productId: string;
  name: string;
  slug: string;
  thumbnail: {
    url: string;
    alt?: string;
    width?: number;
    height?: number;
  };
  fileType: string;
  quantity: number;
  regularPrice: number;
  discountPrice: number | null;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderCreateRecord {
  buyerId: string;
  items: OrderItemRecord[];
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  currency?: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  idempotencyKeyHash: string | null;
}

export interface OrderPaymentTransition {
  /** Expected payable total in major units, compared exactly against the stored total. */
  amount: number;
  currency: string;
}

export interface OrderListOptions {
  skip?: number;
  limit?: number;
}

export interface OrderRepositoryDependencies {
  /** Lazy accessor keeps collection lookups out of module import time. */
  orders?: () => Collection<OrderDocument>;
}

export interface OrderRepository {
  ensureIndexes(): Promise<void>;
  create(data: OrderCreateRecord): Promise<OrderRecord>;
  findById(id: string): Promise<OrderRecord | null>;
  findByIdempotencyKey(buyerId: string, idempotencyKeyHash: string): Promise<OrderRecord | null>;
  findByBuyerId(buyerId: string, options?: OrderListOptions): Promise<OrderRecord[]>;
  countByBuyerId(buyerId: string): Promise<number>;
  findPaidCompletedByBuyerAndProduct(
    buyerId: string,
    productId: string,
  ): Promise<OrderRecord | null>;
  /**
   * Atomically marks a still-payable order PAID/COMPLETED when the stored total and
   * currency match the verified gateway amount. Returns null when the order is missing,
   * already paid, cancelled, or the amount/currency do not match — duplicate Stripe
   * webhook deliveries therefore produce exactly one PAID transition.
   */
  markPaidIfPayable(id: string, transition: OrderPaymentTransition): Promise<OrderRecord | null>;
  /**
   * Atomically marks a still-payable order's payment FAILED (order stays
   * PENDING_PAYMENT so it can be retried). Never touches a PAID order.
   */
  markPaymentFailedIfPayable(id: string): Promise<OrderRecord | null>;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

function toObjectId(id: string, label: string): ObjectId {
  if (!ObjectId.isValid(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return new ObjectId(id);
}

function invalidStoredDocument(): never {
  throw new ApiError(500, "INVALID_ORDER", "Stored order data is invalid.");
}

function isNonNegativeFinite(number: unknown): boolean {
  return typeof number === "number" && Number.isFinite(number) && number >= 0;
}

function toOrderItemRecord(item: OrderItemDocument): OrderItemRecord {
  if (
    !(item.productId instanceof ObjectId) ||
    typeof item.name !== "string" ||
    item.name.trim() === "" ||
    typeof item.slug !== "string" ||
    item.slug.trim() === "" ||
    typeof item.thumbnail?.url !== "string" ||
    item.thumbnail.url.trim() === "" ||
    typeof item.fileType !== "string" ||
    !Number.isInteger(item.quantity) ||
    item.quantity < 1 ||
    !isNonNegativeFinite(item.regularPrice) ||
    !(item.discountPrice === null || isNonNegativeFinite(item.discountPrice)) ||
    !isNonNegativeFinite(item.unitPrice) ||
    !isNonNegativeFinite(item.lineTotal)
  ) {
    invalidStoredDocument();
  }

  const thumbnail: OrderItemRecord["thumbnail"] = { url: item.thumbnail.url };
  if (item.thumbnail.alt !== undefined) {
    thumbnail.alt = item.thumbnail.alt;
  }
  if (item.thumbnail.width !== undefined) {
    thumbnail.width = item.thumbnail.width;
  }
  if (item.thumbnail.height !== undefined) {
    thumbnail.height = item.thumbnail.height;
  }

  return {
    productId: item.productId.toHexString(),
    name: item.name,
    slug: item.slug,
    thumbnail,
    fileType: item.fileType,
    quantity: item.quantity,
    regularPrice: item.regularPrice,
    discountPrice: item.discountPrice,
    unitPrice: item.unitPrice,
    lineTotal: item.lineTotal,
  };
}

function toOrderRecord(document: OrderDocument | null): OrderRecord | null {
  if (!document) {
    return null;
  }

  if (
    !(document.buyerId instanceof ObjectId) ||
    !Array.isArray(document.items) ||
    document.items.length === 0 ||
    !Number.isInteger(document.itemCount) ||
    document.itemCount < 1 ||
    !isNonNegativeFinite(document.subtotal) ||
    !isNonNegativeFinite(document.discount) ||
    !isNonNegativeFinite(document.total) ||
    !(
      document.currency === undefined ||
      (typeof document.currency === "string" && document.currency.trim() !== "")
    ) ||
    !isOrderStatus(document.orderStatus) ||
    !isPaymentStatus(document.paymentStatus) ||
    !(document.idempotencyKeyHash === null || typeof document.idempotencyKeyHash === "string") ||
    !(document.createdAt instanceof Date) ||
    !(document.updatedAt instanceof Date)
  ) {
    invalidStoredDocument();
  }

  return {
    id: document._id.toHexString(),
    buyerId: document.buyerId.toHexString(),
    items: document.items.map(toOrderItemRecord),
    itemCount: document.itemCount,
    subtotal: document.subtotal,
    discount: document.discount,
    total: document.total,
    currency: document.currency ?? PAYMENT_CURRENCY,
    orderStatus: document.orderStatus,
    paymentStatus: document.paymentStatus,
    idempotencyKeyHash: document.idempotencyKeyHash,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function toOrderItemDocument(item: OrderItemRecord): OrderItemDocument {
  const thumbnail: OrderItemDocument["thumbnail"] = { url: item.thumbnail.url };
  if (item.thumbnail.alt !== undefined) {
    thumbnail.alt = item.thumbnail.alt;
  }
  if (item.thumbnail.width !== undefined) {
    thumbnail.width = item.thumbnail.width;
  }
  if (item.thumbnail.height !== undefined) {
    thumbnail.height = item.thumbnail.height;
  }

  return {
    productId: toObjectId(item.productId, "Product ID"),
    name: item.name,
    slug: item.slug,
    thumbnail,
    fileType: item.fileType,
    quantity: item.quantity,
    regularPrice: item.regularPrice,
    discountPrice: item.discountPrice,
    unitPrice: item.unitPrice,
    lineTotal: item.lineTotal,
  };
}

export function createOrderRepository(
  dependencies: OrderRepositoryDependencies = {},
): OrderRepository {
  const orders = dependencies.orders ?? (() => getCollection<OrderDocument>(ORDER_COLLECTION));

  return {
    async ensureIndexes(): Promise<void> {
      await orders().createIndexes([
        {
          key: { buyerId: 1, idempotencyKeyHash: 1 },
          name: "order_buyer_idempotency_unique",
          unique: true,
          partialFilterExpression: { idempotencyKeyHash: { $type: "string" } },
        },
        { key: { buyerId: 1, createdAt: -1, _id: -1 }, name: "order_buyer_created_at" },
        {
          key: { paymentStatus: 1, orderStatus: 1 },
          name: "order_payment_status_order_status",
        },
      ]);
    },

    async create(data: OrderCreateRecord): Promise<OrderRecord> {
      const now = new Date();
      const document: OrderDocument = {
        _id: new ObjectId(),
        buyerId: toObjectId(data.buyerId, "Buyer ID"),
        items: data.items.map(toOrderItemDocument),
        itemCount: data.itemCount,
        subtotal: data.subtotal,
        discount: data.discount,
        total: data.total,
        currency: data.currency ?? PAYMENT_CURRENCY,
        orderStatus: data.orderStatus,
        paymentStatus: data.paymentStatus,
        idempotencyKeyHash: data.idempotencyKeyHash,
        createdAt: now,
        updatedAt: now,
      };

      await orders().insertOne(document);

      const record = toOrderRecord(document);
      if (!record) {
        invalidStoredDocument();
      }

      return record;
    },

    async findById(id: string): Promise<OrderRecord | null> {
      const document = await orders().findOne({ _id: toObjectId(id, "Order ID") });
      return toOrderRecord(document);
    },

    async findByIdempotencyKey(
      buyerId: string,
      idempotencyKeyHash: string,
    ): Promise<OrderRecord | null> {
      const document = await orders().findOne({
        buyerId: toObjectId(buyerId, "Buyer ID"),
        idempotencyKeyHash,
      });

      return toOrderRecord(document);
    },

    async findByBuyerId(buyerId: string, options: OrderListOptions = {}): Promise<OrderRecord[]> {
      const skip = Math.max(0, Math.trunc(options.skip ?? 0));
      const limit = Math.max(1, Math.trunc(options.limit ?? 12));
      const documents = await orders()
        .find({ buyerId: toObjectId(buyerId, "Buyer ID") })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .toArray();

      return documents.map((document) => toOrderRecord(document) as OrderRecord);
    },

    async countByBuyerId(buyerId: string): Promise<number> {
      return orders().countDocuments({ buyerId: toObjectId(buyerId, "Buyer ID") });
    },

    async findPaidCompletedByBuyerAndProduct(
      buyerId: string,
      productId: string,
    ): Promise<OrderRecord | null> {
      const buyerObjectId = toObjectId(buyerId, "Buyer ID");
      const productObjectId = toObjectId(productId, "Product ID");
      const document = await orders().findOne({
        buyerId: buyerObjectId,
        paymentStatus: "PAID",
        orderStatus: "COMPLETED",
        "items.productId": productObjectId,
      });
      const record = toOrderRecord(document);

      if (
        !record ||
        record.buyerId !== buyerId ||
        record.paymentStatus !== "PAID" ||
        record.orderStatus !== "COMPLETED" ||
        !record.items.some((item) => item.productId === productId)
      ) {
        return null;
      }

      return record;
    },

    async markPaidIfPayable(
      id: string,
      transition: OrderPaymentTransition,
    ): Promise<OrderRecord | null> {
      const now = new Date();
      const document = await orders().findOneAndUpdate(
        {
          _id: toObjectId(id, "Order ID"),
          orderStatus: "PENDING_PAYMENT",
          paymentStatus: { $in: ["UNPAID", "FAILED"] },
          total: transition.amount,
          $or: [{ currency: transition.currency }, { currency: { $exists: false } }],
        },
        {
          $set: {
            paymentStatus: "PAID",
            orderStatus: "COMPLETED",
            currency: transition.currency,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      return toOrderRecord(document);
    },

    async markPaymentFailedIfPayable(id: string): Promise<OrderRecord | null> {
      const now = new Date();
      const document = await orders().findOneAndUpdate(
        {
          _id: toObjectId(id, "Order ID"),
          orderStatus: "PENDING_PAYMENT",
          paymentStatus: { $in: ["UNPAID", "FAILED"] },
        },
        { $set: { paymentStatus: "FAILED", updatedAt: now } },
        { returnDocument: "after" },
      );

      return toOrderRecord(document);
    },
  };
}

export const orderRepository = createOrderRepository();
