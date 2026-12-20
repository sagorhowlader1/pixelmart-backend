import {
  API_ROUTES,
  checkoutSchema,
  idempotencyKeySchema,
  orderListQuerySchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyBuyer } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { cartRepository } from "../repositories/cart-repository.js";
import { orderRepository } from "../repositories/order-repository.js";
import { productRepository } from "../repositories/product-repository.js";
import { createOrderService, type OrderService } from "../services/order-service.js";

interface OrdersRouterDependencies {
  verifyToken?: RequestHandler;
  service?: OrderService;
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

function defaultService(): OrderService {
  return createOrderService({ orderRepository, cartRepository, productRepository });
}

/**
 * Buyer checkout and order history. Buyer identity always comes from the verified
 * token; prices, totals, and order contents are computed server-side from the cart.
 */
export function createOrdersRouter(dependencies: OrdersRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service = dependencies.service ?? defaultService();

  router.post(
    API_ROUTES.ORDERS.CHECKOUT,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      checkoutSchema.parse(request.body ?? {});
      const idempotencyKey = idempotencyKeySchema.parse(request.header("idempotency-key"));
      const outcome = await service.checkout(currentUser(request), idempotencyKey);
      send(response, { order: outcome.order }, outcome.created ? 201 : 200);
    },
  );

  router.get(
    API_ROUTES.ORDERS.BASE,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const query = orderListQuerySchema.parse(request.query);
      const result = await service.listOrders(currentUser(request), query);
      send(response, result);
    },
  );

  router.get(
    API_ROUTES.ORDERS.BY_ID,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const order = await service.getOrder(currentUser(request), param(request, "id"));
      send(response, { order });
    },
  );

  return router;
}

export const ordersRouter = createOrdersRouter();
