import { CART_MAX_QUANTITY_PER_ITEM, CART_MIN_QUANTITY } from "@pixelmart/shared";
import { MongoServerError, ObjectId, type Collection, type Document, type Filter } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { CartItemDocument } from "../types/cart-documents.js";

const CART_ITEM_COLLECTION = "cart_items";

/** Internal cart item record. Buyer identity is never sent back in public API responses. */
export interface CartItemRecord {
  id: string;
  buyerId: string;
  productId: string;
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CartRepositoryDependencies {
  /** Lazy accessor keeps collection lookup out of module import time. */
  cartItems?: () => Collection<CartItemDocument>;
}

export interface CartRepository {
  ensureIndexes(): Promise<void>;
  findByBuyerId(buyerId: string): Promise<CartItemRecord[]>;
  findItem(buyerId: string, productId: string): Promise<CartItemRecord | null>;
  /**
   * Atomically inserts a cart item or increments its quantity when the buyer already has the
   * product. The unique `{ buyerId, productId }` index prevents duplicate entries.
   */
  addItem(
    buyerId: string,
    productId: string,
    quantity: number,
    maxQuantity?: number,
  ): Promise<CartItemRecord>;
  setItemQuantity(
    buyerId: string,
    productId: string,
    quantity: number,
  ): Promise<CartItemRecord | null>;
  removeItem(buyerId: string, productId: string): Promise<boolean>;
  clear(buyerId: string): Promise<number>;
}

function toObjectId(id: string, label: string): ObjectId {
  if (!ObjectId.isValid(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return new ObjectId(id);
}

function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

function assertQuantity(quantity: number, maxQuantity: number): void {
  if (
    !Number.isInteger(quantity) ||
    quantity < CART_MIN_QUANTITY ||
    quantity > maxQuantity ||
    !Number.isInteger(maxQuantity) ||
    maxQuantity < CART_MIN_QUANTITY
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Quantity must be an integer between ${CART_MIN_QUANTITY} and ${maxQuantity}.`,
    );
  }
}

function invalidStoredDocument(): never {
  throw new ApiError(500, "INVALID_CART", "Stored cart data is invalid.");
}

function toCartItemRecord(document: CartItemDocument | null): CartItemRecord | null {
  if (!document) {
    return null;
  }

  if (
    !(document.buyerId instanceof ObjectId) ||
    !(document.productId instanceof ObjectId) ||
    !Number.isInteger(document.quantity) ||
    document.quantity < CART_MIN_QUANTITY ||
    !(document.createdAt instanceof Date) ||
    !(document.updatedAt instanceof Date)
  ) {
    invalidStoredDocument();
  }

  return {
    id: document._id.toHexString(),
    buyerId: document.buyerId.toHexString(),
    productId: document.productId.toHexString(),
    quantity: document.quantity,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export function createCartRepository(
  dependencies: CartRepositoryDependencies = {},
): CartRepository {
  const cartItems =
    dependencies.cartItems ?? (() => getCollection<CartItemDocument>(CART_ITEM_COLLECTION));

  return {
    async ensureIndexes(): Promise<void> {
      await cartItems().createIndexes([
        {
          key: { buyerId: 1, productId: 1 },
          name: "cart_item_buyer_product_unique",
          unique: true,
        },
        { key: { buyerId: 1, createdAt: 1 }, name: "cart_item_buyer_created_at" },
      ]);
    },

    async findByBuyerId(buyerId: string): Promise<CartItemRecord[]> {
      const documents = await cartItems()
        .find({ buyerId: toObjectId(buyerId, "Buyer ID") })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      return documents.map((document) => toCartItemRecord(document) as CartItemRecord);
    },

    async findItem(buyerId: string, productId: string): Promise<CartItemRecord | null> {
      const document = await cartItems().findOne({
        buyerId: toObjectId(buyerId, "Buyer ID"),
        productId: toObjectId(productId, "Product ID"),
      });

      return toCartItemRecord(document);
    },

    async addItem(
      buyerId: string,
      productId: string,
      quantity: number,
      maxQuantity: number = CART_MAX_QUANTITY_PER_ITEM,
    ): Promise<CartItemRecord> {
      assertQuantity(quantity, maxQuantity);
      const buyerObjectId = toObjectId(buyerId, "Buyer ID");
      const productObjectId = toObjectId(productId, "Product ID");
      const now = new Date();
      const filter: Filter<CartItemDocument> = {
        buyerId: buyerObjectId,
        productId: productObjectId,
      };
      const update: Document[] = [
        {
          $set: {
            buyerId: buyerObjectId,
            productId: productObjectId,
            quantity: {
              $min: [maxQuantity, { $add: [{ $ifNull: ["$quantity", 0] }, quantity] }],
            },
            createdAt: { $ifNull: ["$createdAt", now] },
            updatedAt: now,
          },
        },
      ];

      let document: CartItemDocument | null;
      try {
        document = await cartItems().findOneAndUpdate(filter, update, {
          upsert: true,
          returnDocument: "after",
        });
      } catch (error) {
        // Two concurrent first-time adds can race on the unique index. Retry once; the
        // document now exists so the pipeline increments the existing quantity.
        if (!isDuplicateKeyError(error)) {
          throw error;
        }

        document = await cartItems().findOneAndUpdate(filter, update, {
          upsert: true,
          returnDocument: "after",
        });
      }

      const record = toCartItemRecord(document);
      if (!record) {
        invalidStoredDocument();
      }

      return record;
    },

    async setItemQuantity(
      buyerId: string,
      productId: string,
      quantity: number,
    ): Promise<CartItemRecord | null> {
      assertQuantity(quantity, CART_MAX_QUANTITY_PER_ITEM);
      const document = await cartItems().findOneAndUpdate(
        {
          buyerId: toObjectId(buyerId, "Buyer ID"),
          productId: toObjectId(productId, "Product ID"),
        },
        { $set: { quantity, updatedAt: new Date() } },
        { returnDocument: "after" },
      );

      return toCartItemRecord(document);
    },

    async removeItem(buyerId: string, productId: string): Promise<boolean> {
      const result = await cartItems().deleteOne({
        buyerId: toObjectId(buyerId, "Buyer ID"),
        productId: toObjectId(productId, "Product ID"),
      });

      return result.deletedCount > 0;
    },

    async clear(buyerId: string): Promise<number> {
      const result = await cartItems().deleteMany({ buyerId: toObjectId(buyerId, "Buyer ID") });
      return result.deletedCount;
    },
  };
}

export const cartRepository = createCartRepository();
