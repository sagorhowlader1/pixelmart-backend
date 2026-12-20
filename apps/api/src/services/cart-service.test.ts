import type { AuthenticatedUser, ProductStatus } from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { ApiError } from "../common/api-error.js";
import type { CartItemRecord, CartRepository } from "../repositories/cart-repository.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import { createCartService } from "./cart-service.js";

const sellerId = "507f1f77bcf86cd799439012";
const categoryId = "507f1f77bcf86cd799439014";
const productId = "507f1f77bcf86cd799439015";
const otherProductId = "507f1f77bcf86cd799439016";
const buyerId = "507f1f77bcf86cd799439017";

const buyer: AuthenticatedUser = {
  id: buyerId,
  name: "Bea Buyer",
  email: "buyer@example.com",
  role: "buyer",
  blocked: false,
};

function cartRecord(overrides: Partial<CartItemRecord> = {}): CartItemRecord {
  return {
    id: "507f1f77bcf86cd799439019",
    buyerId,
    productId,
    quantity: 2,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

function productRecord(overrides: Partial<ProductRecord> = {}): ProductRecord {
  const now = new Date("2026-01-01T00:00:00.000Z");

  return {
    id: productId,
    sellerId,
    categoryId,
    name: "Pro Creator Bundle",
    slug: "pro-creator-bundle",
    shortDescription: "A compact description.",
    fullDescription: "A longer description of the bundle.",
    thumbnail: {
      url: "https://i.ibb.co/example/thumb.png",
      storageKey: "thumb-private-key",
      mimeType: "image/png",
      size: 1024,
      alt: "Bundle cover",
    },
    previewImages: [],
    digitalFile: {
      storageKey: "private/products/secret-bundle.zip",
      originalName: "bundle.zip",
      mimeType: "application/zip",
      size: 1024,
    },
    regularPrice: 49,
    discountPrice: 39,
    tags: ["bundle"],
    fileType: "ZIP",
    fileSize: 1024,
    status: "PUBLISHED" as ProductStatus,
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function fakeCartRepository(overrides: Partial<CartRepository> = {}): CartRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    findByBuyerId: vi.fn(async () => [cartRecord()]),
    findItem: vi.fn(async () => cartRecord()),
    addItem: vi.fn(async () => cartRecord()),
    setItemQuantity: vi.fn(async () => cartRecord({ quantity: 4 })),
    removeItem: vi.fn(async () => true),
    clear: vi.fn(async () => 1),
    ...overrides,
  };
}

function fakeProductRepository(
  products: Record<string, ProductRecord | null> = { [productId]: productRecord() },
): Pick<ProductRepository, "findById"> & { findById: ReturnType<typeof vi.fn> } {
  return {
    findById: vi.fn(async (id: string) => products[id] ?? null),
  };
}

function createService(
  cartRepository: CartRepository = fakeCartRepository(),
  productRepository: Pick<ProductRepository, "findById"> = fakeProductRepository(),
) {
  return createCartService({ cartRepository, productRepository });
}

describe("cart service", () => {
  describe("buyer authorization", () => {
    it("rejects sellers, admins, and blocked buyers with 403", async () => {
      const service = createService();
      const cartRepository = fakeCartRepository();
      const restricted = createService(cartRepository);

      await expect(restricted.getCart({ ...buyer, role: "seller" })).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
      await expect(
        restricted.addItem({ ...buyer, role: "admin" }, { productId, quantity: 1 }),
      ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
      await expect(restricted.clear({ ...buyer, blocked: true })).rejects.toMatchObject({
        statusCode: 403,
        code: "ACCOUNT_BLOCKED",
      });
      expect(cartRepository.findByBuyerId).not.toHaveBeenCalled();
      expect(cartRepository.clear).not.toHaveBeenCalled();
      expect(service).toBeDefined();
    });

    it("rejects a malformed buyer ID from the auth context", async () => {
      const service = createService();

      await expect(service.getCart({ ...buyer, id: "not-an-object-id" })).rejects.toMatchObject({
        statusCode: 400,
        code: "INVALID_ID",
      });
    });
  });

  describe("getCart", () => {
    it("returns an empty cart when no items exist", async () => {
      const cartRepository = fakeCartRepository({ findByBuyerId: vi.fn(async () => []) });
      const service = createService(cartRepository);

      await expect(service.getCart(buyer)).resolves.toEqual({
        items: [],
        itemCount: 0,
        subtotal: 0,
        discount: 0,
        total: 0,
        currency: "BDT",
        hasUnavailableItems: false,
        updatedAt: null,
      });
      expect(cartRepository.findByBuyerId).toHaveBeenCalledWith(buyerId);
    });

    it("maps stored products with server-computed prices and safe fields", async () => {
      const service = createService();

      const cart = await service.getCart(buyer);

      expect(cart).toEqual({
        items: [
          {
            productId,
            quantity: 2,
            available: true,
            product: {
              id: productId,
              name: "Pro Creator Bundle",
              slug: "pro-creator-bundle",
              thumbnail: { url: "https://i.ibb.co/example/thumb.png", alt: "Bundle cover" },
              regularPrice: 49,
              discountPrice: 39,
              fileType: "ZIP",
            },
            unitPrice: 39,
            lineTotal: 78,
            addedAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-02T00:00:00.000Z",
          },
        ],
        itemCount: 2,
        subtotal: 98,
        discount: 20,
        total: 78,
        currency: "BDT",
        hasUnavailableItems: false,
        updatedAt: "2026-01-02T00:00:00.000Z",
      });

      const serialized = JSON.stringify(cart);
      expect(serialized).not.toContain("thumb-private-key");
      expect(serialized).not.toContain("private/products");
      expect(serialized).not.toContain("digitalFile");
      expect(serialized).not.toContain("sellerId");
      expect(serialized).not.toContain("categoryId");
    });

    it("uses regular price when the discount is missing, non-positive, or not lower", async () => {
      for (const discountPrice of [null, undefined, 0, 49, 60, Number.NaN]) {
        const service = createService(
          fakeCartRepository(),
          fakeProductRepository({ [productId]: productRecord({ discountPrice }) }),
        );

        const cart = await service.getCart(buyer);

        expect(cart.items[0]?.unitPrice).toBe(49);
        expect(cart.subtotal).toBe(98);
      }
    });

    it("rounds line totals and subtotal to two decimals", async () => {
      const service = createService(
        fakeCartRepository({
          findByBuyerId: vi.fn(async () => [cartRecord({ quantity: 3 })]),
        }),
        fakeProductRepository({
          [productId]: productRecord({ regularPrice: 19.99, discountPrice: null }),
        }),
      );

      const cart = await service.getCart(buyer);

      expect(cart.items[0]?.lineTotal).toBe(59.97);
      expect(cart.subtotal).toBe(59.97);
    });

    it("flags unavailable products without leaking their details or prices", async () => {
      const cartRepository = fakeCartRepository({
        findByBuyerId: vi.fn(async () => [
          cartRecord(),
          cartRecord({ id: "507f1f77bcf86cd799439020", productId: otherProductId, quantity: 3 }),
          cartRecord({
            id: "507f1f77bcf86cd799439021",
            productId: "507f1f77bcf86cd799439022",
            quantity: 1,
          }),
        ]),
      });
      const productRepository = fakeProductRepository({
        [productId]: productRecord(),
        [otherProductId]: productRecord({
          id: otherProductId,
          status: "ARCHIVED",
          name: "Secret Archived Bundle",
        }),
      });
      const service = createService(cartRepository, productRepository);

      const cart = await service.getCart(buyer);

      expect(cart.items).toHaveLength(3);
      expect(cart.items[0]?.available).toBe(true);
      expect(cart.items[1]).toEqual({
        productId: otherProductId,
        quantity: 3,
        available: false,
        product: null,
        unitPrice: null,
        lineTotal: null,
        addedAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      expect(cart.items[2]).toMatchObject({ available: false, product: null, unitPrice: null });
      expect(cart.hasUnavailableItems).toBe(true);
      expect(cart.itemCount).toBe(6);
      expect(cart.subtotal).toBe(98);
      expect(JSON.stringify(cart)).not.toContain("Secret Archived Bundle");
    });

    it("treats every non-published status as unavailable", async () => {
      for (const status of ["DRAFT", "PENDING_REVIEW", "REJECTED", "ARCHIVED"] as ProductStatus[]) {
        const service = createService(
          fakeCartRepository(),
          fakeProductRepository({ [productId]: productRecord({ status }) }),
        );

        const cart = await service.getCart(buyer);

        expect(cart.items[0]).toMatchObject({ available: false, product: null });
        expect(cart.hasUnavailableItems).toBe(true);
        expect(cart.subtotal).toBe(0);
      }
    });
  });

  describe("addItem", () => {
    it("adds a published product using the authenticated buyer", async () => {
      const cartRepository = fakeCartRepository();
      const service = createService(cartRepository);

      const cart = await service.addItem(buyer, { productId, quantity: 3 });

      expect(cartRepository.addItem).toHaveBeenCalledWith(buyerId, productId, 3, 99);
      expect(cart.items).toHaveLength(1);
    });

    it("rejects invalid input via the shared schema", async () => {
      const cartRepository = fakeCartRepository();
      const service = createService(cartRepository);

      await expect(
        service.addItem(buyer, { productId: "bad-id", quantity: 1 }),
      ).rejects.toBeInstanceOf(ZodError);
      await expect(service.addItem(buyer, { productId, quantity: 0 })).rejects.toBeInstanceOf(
        ZodError,
      );
      await expect(
        service.addItem(buyer, { productId, quantity: 1, buyerId } as never),
      ).rejects.toBeInstanceOf(ZodError);
      expect(cartRepository.addItem).not.toHaveBeenCalled();
    });

    it("rejects missing and non-published products with 404", async () => {
      for (const product of [
        null,
        productRecord({ status: "DRAFT" }),
        productRecord({ status: "ARCHIVED" }),
      ]) {
        const cartRepository = fakeCartRepository();
        const service = createService(
          cartRepository,
          fakeProductRepository({ [productId]: product }),
        );

        await expect(service.addItem(buyer, { productId, quantity: 1 })).rejects.toEqual(
          new ApiError(404, "PRODUCT_NOT_FOUND", "This product is unavailable or does not exist."),
        );
        expect(cartRepository.addItem).not.toHaveBeenCalled();
      }
    });
  });

  describe("updateItemQuantity", () => {
    it("updates the quantity of an owned available item", async () => {
      const cartRepository = fakeCartRepository();
      const service = createService(cartRepository);

      const cart = await service.updateItemQuantity(buyer, productId, { quantity: 4 });

      expect(cartRepository.setItemQuantity).toHaveBeenCalledWith(buyerId, productId, 4);
      expect(cart.items[0]?.quantity).toBe(2);
    });

    it("rejects invalid product IDs and quantities", async () => {
      const service = createService();

      await expect(
        service.updateItemQuantity(buyer, "bad-id", { quantity: 2 }),
      ).rejects.toBeInstanceOf(ZodError);
      await expect(
        service.updateItemQuantity(buyer, productId, { quantity: 0 }),
      ).rejects.toBeInstanceOf(ZodError);
      await expect(
        service.updateItemQuantity(buyer, productId, { quantity: 100 }),
      ).rejects.toBeInstanceOf(ZodError);
    });

    it("returns 404 when the item is not in the buyer's cart", async () => {
      const cartRepository = fakeCartRepository({ findItem: vi.fn(async () => null) });
      const service = createService(cartRepository);

      await expect(
        service.updateItemQuantity(buyer, productId, { quantity: 2 }),
      ).rejects.toMatchObject({ statusCode: 404, code: "CART_ITEM_NOT_FOUND" });
      expect(cartRepository.setItemQuantity).not.toHaveBeenCalled();
    });

    it("returns 409 when the stored product is no longer published", async () => {
      const cartRepository = fakeCartRepository();
      const service = createService(
        cartRepository,
        fakeProductRepository({ [productId]: productRecord({ status: "ARCHIVED" }) }),
      );

      await expect(
        service.updateItemQuantity(buyer, productId, { quantity: 2 }),
      ).rejects.toMatchObject({ statusCode: 409, code: "PRODUCT_UNAVAILABLE" });
      expect(cartRepository.setItemQuantity).not.toHaveBeenCalled();
    });

    it("returns 404 if the item disappears during the update", async () => {
      const cartRepository = fakeCartRepository({ setItemQuantity: vi.fn(async () => null) });
      const service = createService(cartRepository);

      await expect(
        service.updateItemQuantity(buyer, productId, { quantity: 2 }),
      ).rejects.toMatchObject({ statusCode: 404, code: "CART_ITEM_NOT_FOUND" });
    });
  });

  describe("removeItem", () => {
    it("removes an owned item and returns the refreshed cart", async () => {
      const cartRepository = fakeCartRepository({
        removeItem: vi.fn(async () => true),
        findByBuyerId: vi.fn(async () => []),
      });
      const service = createService(cartRepository);

      const cart = await service.removeItem(buyer, productId);

      expect(cartRepository.removeItem).toHaveBeenCalledWith(buyerId, productId);
      expect(cart.items).toEqual([]);
      expect(cart.itemCount).toBe(0);
    });

    it("rejects an invalid product ID", async () => {
      const service = createService();

      await expect(service.removeItem(buyer, "bad-id")).rejects.toBeInstanceOf(ZodError);
    });

    it("returns 404 when the item is absent", async () => {
      const service = createService(fakeCartRepository({ removeItem: vi.fn(async () => false) }));

      await expect(service.removeItem(buyer, productId)).rejects.toMatchObject({
        statusCode: 404,
        code: "CART_ITEM_NOT_FOUND",
      });
    });
  });

  describe("clear", () => {
    it("clears only the authenticated buyer's cart and returns an empty cart", async () => {
      const cartRepository = fakeCartRepository();
      const service = createService(cartRepository);

      const cart = await service.clear(buyer);

      expect(cartRepository.clear).toHaveBeenCalledWith(buyerId);
      expect(cartRepository.findByBuyerId).not.toHaveBeenCalled();
      expect(cart).toEqual({
        items: [],
        itemCount: 0,
        subtotal: 0,
        discount: 0,
        total: 0,
        currency: "BDT",
        hasUnavailableItems: false,
        updatedAt: null,
      });
    });
  });
});
