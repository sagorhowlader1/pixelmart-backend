import { createHash } from "node:crypto";

import {
  CART_MAX_QUANTITY_PER_ITEM,
  CART_MIN_QUANTITY,
  NEW_ORDER_STATUS,
  NEW_PAYMENT_STATUS,
  PAYMENT_CURRENCY,
  idempotencyKeySchema,
  orderIdSchema,
  orderListQuerySchema,
  type AuthenticatedUser,
  type OrderItemView,
  type OrderListQuery,
  type OrderListResult,
  type OrderView,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { CartRepository } from "../repositories/cart-repository.js";
import {
  isDuplicateKeyError,
  type OrderRecord,
  type OrderRepository,
} from "../repositories/order-repository.js";
import type { ProductRepository } from "../repositories/product-repository.js";
import { effectiveUnitPrice, roundMoney } from "./cart-service.js";
import { toPublicThumbnail } from "./product-service.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface CheckoutOutcome {
  order: OrderView;
  /** False when the idempotency key matched an order created by an earlier attempt. */
  created: boolean;
}

export interface OrderService {
  checkout(buyer: AuthenticatedUser, idempotencyKey: string): Promise<CheckoutOutcome>;
  listOrders(buyer: AuthenticatedUser, query?: Partial<OrderListQuery>): Promise<OrderListResult>;
  getOrder(buyer: AuthenticatedUser, id: string): Promise<OrderView>;
}

export interface OrderServiceDependencies {
  orderRepository: OrderRepository;
  cartRepository: Pick<CartRepository, "findByBuyerId" | "clear">;
  productRepository: Pick<ProductRepository, "findById">;
}

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return value;
}

/** Buyer identity is always derived from the authenticated request context. */
function assertBuyer(user: AuthenticatedUser): string {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "buyer") {
    throw new ApiError(403, "FORBIDDEN", "Only Buyer accounts can place orders.");
  }

  return assertObjectId(user.id, "Buyer ID");
}

function orderNotFound(): ApiError {
  return new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
}

/** Only the hash is stored, so the raw client key never persists in the database. */
function hashIdempotencyKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

function toOrderItemView(item: OrderRecord["items"][number]): OrderItemView {
  return {
    productId: item.productId,
    name: item.name,
    slug: item.slug,
    thumbnail: item.thumbnail,
    fileType: item.fileType,
    quantity: item.quantity,
    regularPrice: item.regularPrice,
    discountPrice: item.discountPrice,
    unitPrice: item.unitPrice,
    lineTotal: item.lineTotal,
  };
}

/** Maps a stored order to a safe buyer DTO. Buyer identity and idempotency data stay internal. */
export function toOrderView(record: OrderRecord): OrderView {
  return {
    id: record.id,
    items: record.items.map(toOrderItemView),
    itemCount: record.itemCount,
    subtotal: record.subtotal,
    discount: record.discount,
    total: record.total,
    currency: record.currency,
    orderStatus: record.orderStatus,
    paymentStatus: record.paymentStatus,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createOrderService(dependencies: OrderServiceDependencies): OrderService {
  const orderRepository = dependencies.orderRepository;
  const cartRepository = dependencies.cartRepository;
  const productRepository = dependencies.productRepository;

  async function findByIdempotencyKey(
    buyerId: string,
    keyHash: string,
  ): Promise<OrderRecord | null> {
    return orderRepository.findByIdempotencyKey(buyerId, keyHash);
  }

  /** Idempotent cart clear: retries of a completed checkout remove any leftovers. */
  async function clearCartBestEffort(buyerId: string): Promise<void> {
    try {
      await cartRepository.clear(buyerId);
    } catch {
      // The order is already created; a later same-key retry clears leftovers.
    }
  }

  return {
    /**
     * Creates an unpaid order from the buyer's current cart.
     *
     * The existing database setup has no replica-set transaction helper, so checkout
     * relies on an atomic insert guarded by the unique `{ buyerId, idempotencyKeyHash }`
     * index: concurrent retries either create the order once or observe the duplicate
     * and return the existing order. The cart is cleared only after a successful
     * insert, and clearing is idempotent, so no half-created order can result.
     */
    async checkout(buyer, idempotencyKey) {
      const buyerId = assertBuyer(buyer);
      const keyHash = hashIdempotencyKey(idempotencyKeySchema.parse(idempotencyKey));

      const existing = await findByIdempotencyKey(buyerId, keyHash);
      if (existing) {
        await clearCartBestEffort(buyerId);
        return { order: toOrderView(existing), created: false };
      }

      const cartItems = await cartRepository.findByBuyerId(buyerId);
      if (cartItems.length === 0) {
        throw new ApiError(400, "EMPTY_CART", "Your cart is empty.");
      }

      const products = await Promise.all(
        cartItems.map((item) => productRepository.findById(item.productId)),
      );

      const items: OrderRecord["items"] = [];
      let itemCount = 0;
      let regularSubtotalCents = 0;
      let discountCents = 0;
      let totalCents = 0;

      for (const [index, cartItem] of cartItems.entries()) {
        if (
          !Number.isInteger(cartItem.quantity) ||
          cartItem.quantity < CART_MIN_QUANTITY ||
          cartItem.quantity > CART_MAX_QUANTITY_PER_ITEM
        ) {
          throw new ApiError(
            409,
            "INVALID_CART_ITEM",
            "Your cart contains an invalid item. Review your cart and try again.",
          );
        }

        const product = products[index] ?? null;
        if (
          !product ||
          product.status !== "PUBLISHED" ||
          !Number.isFinite(product.regularPrice) ||
          product.regularPrice <= 0
        ) {
          throw new ApiError(
            409,
            "PRODUCT_UNAVAILABLE",
            "One or more items in your cart are no longer available.",
          );
        }

        const unitPrice = effectiveUnitPrice(product);
        const hasDiscount = unitPrice < product.regularPrice;
        const lineCents = Math.round(unitPrice * 100) * cartItem.quantity;
        const discountLineCents = hasDiscount
          ? (Math.round(product.regularPrice * 100) - Math.round(unitPrice * 100)) *
            cartItem.quantity
          : 0;

        itemCount += cartItem.quantity;
        regularSubtotalCents += Math.round(product.regularPrice * 100) * cartItem.quantity;
        totalCents += lineCents;
        discountCents += discountLineCents;

        items.push({
          productId: product.id,
          name: product.name,
          slug: product.slug,
          thumbnail: toPublicThumbnail(product.thumbnail),
          fileType: product.fileType,
          quantity: cartItem.quantity,
          regularPrice: roundMoney(product.regularPrice),
          discountPrice: hasDiscount ? roundMoney(unitPrice) : null,
          unitPrice: roundMoney(unitPrice),
          lineTotal: lineCents / 100,
        });
      }

      if (totalCents <= 0) {
        throw new ApiError(400, "INVALID_TOTAL", "Order total must be greater than zero.");
      }

      let createdRecord: OrderRecord;
      try {
        createdRecord = await orderRepository.create({
          buyerId,
          items,
          itemCount,
          subtotal: regularSubtotalCents / 100,
          discount: discountCents / 100,
          total: totalCents / 100,
          currency: PAYMENT_CURRENCY,
          orderStatus: NEW_ORDER_STATUS,
          paymentStatus: NEW_PAYMENT_STATUS,
          idempotencyKeyHash: keyHash,
        });
      } catch (error) {
        // A concurrent retry with the same key won the insert race. Return its order.
        if (!isDuplicateKeyError(error)) {
          throw error;
        }

        const raced = await findByIdempotencyKey(buyerId, keyHash);
        if (!raced) {
          throw error;
        }

        await clearCartBestEffort(buyerId);
        return { order: toOrderView(raced), created: false };
      }

      await clearCartBestEffort(buyerId);
      return { order: toOrderView(createdRecord), created: true };
    },

    async listOrders(buyer, query) {
      const buyerId = assertBuyer(buyer);
      const parsed = orderListQuerySchema.parse(query ?? {});
      const skip = (parsed.page - 1) * parsed.limit;

      const [records, total] = await Promise.all([
        orderRepository.findByBuyerId(buyerId, { skip, limit: parsed.limit }),
        orderRepository.countByBuyerId(buyerId),
      ]);

      return {
        orders: records.map(toOrderView),
        total,
        page: parsed.page,
        limit: parsed.limit,
        totalPages: Math.ceil(total / parsed.limit),
      };
    },

    async getOrder(buyer, id) {
      const buyerId = assertBuyer(buyer);
      const orderId = orderIdSchema.parse(id);
      const record = await orderRepository.findById(orderId);

      // Another buyer's order is indistinguishable from a missing one.
      if (!record || record.buyerId.toLowerCase() !== buyerId.toLowerCase()) {
        throw orderNotFound();
      }

      return toOrderView(record);
    },
  };
}
