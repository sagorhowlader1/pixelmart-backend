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

/** Buyer identity included in admin order views (name/email only; no secrets). */
export interface AdminOrderBuyer {
  id: string;
  name: string;
  email: string;
}

/** Summary row for admin order listings. */
export interface AdminOrderSummary {
  id: string;
  buyer: AdminOrderBuyer;
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  createdAt: string;
  updatedAt: string;
}

/** Summary row for admin order listings (alias of AdminOrderSummary). */
export type AdminOrderListItem = AdminOrderSummary;

/** Pagination metadata shared by admin order listings. */
export interface AdminOrderPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/** Payment summary attached to admin order details (no secrets/raw gateway objects). */
export interface AdminOrderPaymentSummary {
  id: string;
  status: string;
  amount: number;
  currency: string;
  paidAt: string | null;
  /** Opaque gateway reference ids; never include secrets or client secrets. */
  checkoutSessionId: string | null;
  paymentIntentId: string | null;
}

/** Admin order detail, including line items and an optional payment summary. */
export interface AdminOrderDetail extends AdminOrderSummary {
  items: OrderItemView[];
  payment: AdminOrderPaymentSummary | null;
}

/** Paginated admin order list response. */
export interface AdminOrderListResult {
  orders: AdminOrderSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}
