import {
  adminPaymentIdSchema,
  adminPaymentListQuerySchema,
  API_ROUTES,
  type AdminPaymentDetail,
  type AdminPaymentListResult,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { createAdminPaymentRepository } from "../repositories/admin-payment-repository.js";
import { verifyAdmin } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import {
  createAdminPaymentService,
  type AdminPaymentService,
} from "../services/admin-payment-service.js";

interface AdminPaymentsRouterDependencies {
  verifyToken?: RequestHandler;
  verifyAdmin?: RequestHandler;
  service?: AdminPaymentService;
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

export function createAdminPaymentsRouter(
  dependencies: AdminPaymentsRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service =
    dependencies.service ??
    createAdminPaymentService({ repository: createAdminPaymentRepository() });

  router.get(
    API_ROUTES.ADMIN_PAYMENTS.LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const query = adminPaymentListQuerySchema.parse(request.query);
      const result: AdminPaymentListResult = await service.list(currentUser(request), query);
      send(response, result);
    },
  );

  router.get(
    API_ROUTES.ADMIN_PAYMENTS.BY_ID,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const id = adminPaymentIdSchema.parse(param(request, "id"));
      const payment: AdminPaymentDetail = await service.getById(currentUser(request), id);
      send(response, { payment });
    },
  );

  return router;
}

export const adminPaymentsRouter = createAdminPaymentsRouter();