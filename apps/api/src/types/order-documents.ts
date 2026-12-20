import type { OrderStatus, PaymentStatus } from "@pixelmart/shared";
import type { Document, ObjectId } from "mongodb";

/** Immutable purchase-time product snapshot embedded in the order document. */
export interface OrderItemDocument {
  productId: ObjectId;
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

export interface OrderDocument extends Document {
  _id: ObjectId;
  buyerId: ObjectId;
  items: OrderItemDocument[];
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  /** Server-settled currency; absent on pre-payment-integration orders means BDT. */
  currency?: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  /** SHA-256 hash of the checkout idempotency key; never exposed to clients. */
  idempotencyKeyHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}
