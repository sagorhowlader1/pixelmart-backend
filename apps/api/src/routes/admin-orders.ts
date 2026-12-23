import {
  adminOrderListQuerySchema,
  adminOrderIdSchema,
  API_ROUTES,
  type AdminOrderDetail,
  type AdminOrderListResult,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { createAdminOrderRepository } from "../repositories/admin-order-repository.js";
import { verifyAdmin } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import {
  createAdminOrderService,
  type AdminOrderService,
} from "../services/admin-order-service.js";

interface AdminOrdersRouterDependencies {
  verifyToken?: RequestHandler;
  verifyAdmin?: RequestHandler;
  service?: AdminOrderService;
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

function send(response: Response, data: unknown): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(200).json(payload);
}

export function createAdminOrdersRouter(
  dependencies: AdminOrdersRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service =
    dependencies.service ??
    createAdminOrderService({ repository: createAdminOrderRepository() });

  router.get(
    API_ROUTES.ADMIN_ORDERS.LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const query = adminOrderListQuerySchema.parse(request.query);
      const result: AdminOrderListResult = await service.list(currentUser(request), query);
      send(response, result);
    },
  );

  router.get(
    API_ROUTES.ADMIN_ORDERS.BY_ID,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const id = adminOrderIdSchema.parse(param(request, "id"));
      const order: AdminOrderDetail = await service.getById(currentUser(request), id);
      send(response, { order });
    },
  );

  return router;
}

export const adminOrdersRouter = createAdminOrdersRouter();