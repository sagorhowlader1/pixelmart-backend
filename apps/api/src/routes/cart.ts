import {
  API_ROUTES,
  cartAddItemSchema,
  cartUpdateItemSchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyBuyer } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { cartRepository } from "../repositories/cart-repository.js";
import { productRepository } from "../repositories/product-repository.js";
import { createCartService, type CartService } from "../services/cart-service.js";

interface CartRouterDependencies {
  verifyToken?: RequestHandler;
  service?: CartService;
}

function currentUser(request: Request): AuthenticatedUser {
  if (!request.authUser) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
  }

  return request.authUser;
}

function param(request: Request, name: string): string {
  const value = request.params[name];

  if (!value || Array.isArray(value)) {
    throw new ApiError(400, "INVALID_ID", `${name} is required.`);
  }

  return value;
}

function send(response: Response, data: unknown, statusCode = 200): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(statusCode).json(payload);
}

function defaultService(): CartService {
  return createCartService({ cartRepository, productRepository });
}

/** Buyer-only shopping cart. Buyer identity comes from the verified token, never the body. */
export function createCartRouter(dependencies: CartRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service = dependencies.service ?? defaultService();

  router.get(
    API_ROUTES.CART.BASE,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const cart = await service.getCart(currentUser(request));
      send(response, { cart });
    },
  );

  router.post(
    API_ROUTES.CART.ITEMS,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const data = cartAddItemSchema.parse(request.body);
      const cart = await service.addItem(currentUser(request), data);
      send(response, { cart }, 201);
    },
  );

  router.patch(
    API_ROUTES.CART.ITEM_BY_PRODUCT_ID,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const data = cartUpdateItemSchema.parse(request.body);
      const cart = await service.updateItemQuantity(
        currentUser(request),
        param(request, "productId"),
        data,
      );
      send(response, { cart });
    },
  );

  router.delete(
    API_ROUTES.CART.ITEM_BY_PRODUCT_ID,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const cart = await service.removeItem(currentUser(request), param(request, "productId"));
      send(response, { cart });
    },
  );

  router.delete(
    API_ROUTES.CART.BASE,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const cart = await service.clear(currentUser(request));
      send(response, { cart });
    },
  );

  return router;
}

export const cartRouter = createCartRouter();
