import type { OrderStatus, PaymentStatus } from "../constants/order.js";

/** Purchase-time product snapshot stored on an order line item. Later product edits
 * do not change snapshots, and private seller/file data is never included. */
export interface OrderItemView {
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
  /** Snapshot of the valid discount price at purchase, or null when none applied. */
  discountPrice: number | null;
  /** Authoritative effective unit price charged at purchase. */
  unitPrice: number;
  lineTotal: number;
}

/**
 * Buyer-facing order view. Totals are computed server-side at checkout from stored
 * products; buyer identity and idempotency data are never exposed.
 */
export interface OrderView {
  id: string;
  items: OrderItemView[];
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  /** Server-settled currency for this order (currently always BDT). */
  currency: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  createdAt: string;
  updatedAt: string;
}

/** Validated orders-list query. Values are supplied by the shared query schema. */
export interface OrderListQuery {
  page: number;
  limit: number;
}

/** Paginated buyer order list response. */
export interface OrderListResult {
  orders: OrderView[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
