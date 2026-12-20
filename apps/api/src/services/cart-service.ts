import {
  CART_MAX_QUANTITY_PER_ITEM,
  PAYMENT_CURRENCY,
  cartAddItemSchema,
  cartProductIdSchema,
  cartUpdateItemSchema,
  type AuthenticatedUser,
  type CartAddItemInput,
  type CartItemView,
  type CartProductSummary,
  type CartUpdateItemInput,
  type CartView,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { CartItemRecord, CartRepository } from "../repositories/cart-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import { toPublicThumbnail } from "./product-service.js";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export interface CartService {
  getCart(buyer: AuthenticatedUser): Promise<CartView>;
  addItem(buyer: AuthenticatedUser, input: CartAddItemInput): Promise<CartView>;
  updateItemQuantity(
    buyer: AuthenticatedUser,
    productId: string,
    input: CartUpdateItemInput,
  ): Promise<CartView>;
  removeItem(buyer: AuthenticatedUser, productId: string): Promise<CartView>;
  clear(buyer: AuthenticatedUser): Promise<CartView>;
}

export interface CartServiceDependencies {
  cartRepository: CartRepository;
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
    throw new ApiError(403, "FORBIDDEN", "Only Buyer accounts can use the shopping cart.");
  }

  return assertObjectId(user.id, "Buyer ID");
}

function emptyCart(): CartView {
  return {
    items: [],
    itemCount: 0,
    subtotal: 0,
    discount: 0,
    total: 0,
    currency: PAYMENT_CURRENCY,
    hasUnavailableItems: false,
    updatedAt: null,
  };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Discounts only apply when the stored discount is a valid lower price. */
export function effectiveUnitPrice(product: ProductRecord): number {
  if (
    product.discountPrice !== null &&
    product.discountPrice !== undefined &&
    Number.isFinite(product.discountPrice) &&
    product.discountPrice > 0 &&
    product.discountPrice < product.regularPrice
  ) {
    return product.discountPrice;
  }

  return product.regularPrice;
}

function toCartProductSummary(record: ProductRecord): CartProductSummary {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    thumbnail: toPublicThumbnail(record.thumbnail),
    regularPrice: record.regularPrice,
    discountPrice: record.discountPrice,
    fileType: record.fileType,
  };
}

function toCartItemView(record: CartItemRecord, product: ProductRecord | null): CartItemView {
  const available = product !== null && product.status === "PUBLISHED";

  if (!available || !product) {
    return {
      productId: record.productId,
      quantity: record.quantity,
      available: false,
      product: null,
      unitPrice: null,
      lineTotal: null,
      addedAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  const unitPrice = effectiveUnitPrice(product);

  return {
    productId: record.productId,
    quantity: record.quantity,
    available: true,
    product: toCartProductSummary(product),
    unitPrice,
    lineTotal: roundMoney(unitPrice * record.quantity),
    addedAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createCartService(dependencies: CartServiceDependencies): CartService {
  const cartRepository = dependencies.cartRepository;
  const productRepository = dependencies.productRepository;

  /** Builds the cart from current server-side products and prices. */
  async function buildCart(buyerId: string): Promise<CartView> {
    const records = await cartRepository.findByBuyerId(buyerId);
    if (records.length === 0) {
      return emptyCart();
    }

    const products = await Promise.all(
      records.map((record) => productRepository.findById(record.productId)),
    );

    let itemCount = 0;
    let regularSubtotalCents = 0;
    let discountCents = 0;
    let totalCents = 0;
    let hasUnavailableItems = false;
    const latestUpdatedAt = records.reduce<Date | null>(
      (latest, record) =>
        latest === null || record.updatedAt.getTime() > latest.getTime()
          ? record.updatedAt
          : latest,
      null,
    );

    const items = records.map((record, index) => {
      itemCount += record.quantity;

      const view = toCartItemView(record, products[index] ?? null);
      if (!view.available) {
        hasUnavailableItems = true;
      } else if (view.lineTotal !== null && view.unitPrice !== null && view.product) {
        const regularLineCents = Math.round(view.product.regularPrice * 100) * record.quantity;
        const effectiveLineCents = Math.round(view.unitPrice * 100) * record.quantity;
        regularSubtotalCents += regularLineCents;
        discountCents += Math.max(0, regularLineCents - effectiveLineCents);
        totalCents += effectiveLineCents;
      }

      return view;
    });

    return {
      items,
      itemCount,
      subtotal: regularSubtotalCents / 100,
      discount: discountCents / 100,
      total: totalCents / 100,
      currency: PAYMENT_CURRENCY,
      hasUnavailableItems,
      updatedAt: latestUpdatedAt ? latestUpdatedAt.toISOString() : null,
    };
  }

  async function findPublishedProduct(productId: string): Promise<ProductRecord | null> {
    const product = await productRepository.findById(productId);
    // PUBLISHED is the only publicly purchasable state; archived and unpublished products
    // are treated as unavailable without revealing their moderation state.
    if (!product || product.status !== "PUBLISHED") {
      return null;
    }

    return product;
  }

  return {
    async getCart(buyer) {
      const buyerId = assertBuyer(buyer);
      return buildCart(buyerId);
    },

    async addItem(buyer, input) {
      const buyerId = assertBuyer(buyer);
      const data = cartAddItemSchema.parse(input);
      const product = await findPublishedProduct(data.productId);

      if (!product) {
        throw new ApiError(
          404,
          "PRODUCT_NOT_FOUND",
          "This product is unavailable or does not exist.",
        );
      }

      await cartRepository.addItem(buyerId, product.id, data.quantity, CART_MAX_QUANTITY_PER_ITEM);

      return buildCart(buyerId);
    },

    async updateItemQuantity(buyer, productId, input) {
      const buyerId = assertBuyer(buyer);
      const parsedProductId = cartProductIdSchema.parse(productId);
      const data = cartUpdateItemSchema.parse(input);
      const existing = await cartRepository.findItem(buyerId, parsedProductId);

      if (!existing) {
        throw new ApiError(404, "CART_ITEM_NOT_FOUND", "This product is not in your cart.");
      }

      const product = await findPublishedProduct(existing.productId);
      if (!product) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", "This product is no longer available.");
      }

      const updated = await cartRepository.setItemQuantity(buyerId, parsedProductId, data.quantity);
      if (!updated) {
        throw new ApiError(404, "CART_ITEM_NOT_FOUND", "This product is not in your cart.");
      }

      return buildCart(buyerId);
    },

    async removeItem(buyer, productId) {
      const buyerId = assertBuyer(buyer);
      const parsedProductId = cartProductIdSchema.parse(productId);
      const removed = await cartRepository.removeItem(buyerId, parsedProductId);

      if (!removed) {
        throw new ApiError(404, "CART_ITEM_NOT_FOUND", "This product is not in your cart.");
      }

      return buildCart(buyerId);
    },

    async clear(buyer) {
      const buyerId = assertBuyer(buyer);
      await cartRepository.clear(buyerId);
      return emptyCart();
    },
  };
}
