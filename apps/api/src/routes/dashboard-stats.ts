import {
  API_ROUTES,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyAdmin } from "../middleware/verify-role.js";
import { verifyBuyer } from "../middleware/verify-role.js";
import { verifySeller } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { createDashboardStatsService } from "../services/dashboard-stats-service.js";

interface DashboardStatsRouterDependencies {
  verifyToken?: RequestHandler;
  verifyAdmin?: RequestHandler;
  verifySeller?: RequestHandler;
  verifyBuyer?: RequestHandler;
  service?: ReturnType<typeof createDashboardStatsService>;
}

function currentUser(request: Request): AuthenticatedUser {
  if (!request.authUser) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
  }

  return request.authUser;
}

function send(response: Response, data: unknown): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(200).json(payload);
}

export function createDashboardStatsRouter(
  dependencies: DashboardStatsRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const requireSeller = dependencies.verifySeller ?? verifySeller;
  const requireBuyer = dependencies.verifyBuyer ?? verifyBuyer;
  const service = dependencies.service ?? createDashboardStatsService();

  router.get(
    API_ROUTES.DASHBOARD.ADMIN_STATS,
    verifyAccessToken,
    requireAdmin,
    async (_request: Request, response: Response) => {
      const stats = await service.getAdminStats();
      send(response, stats);
    },
  );

  router.get(
    API_ROUTES.DASHBOARD.SELLER_STATS,
    verifyAccessToken,
    requireSeller,
    async (request: Request, response: Response) => {
      const user = currentUser(request);
      const stats = await service.getSellerStats(user.id);
      send(response, stats);
    },
  );

  router.get(
    API_ROUTES.DASHBOARD.BUYER_STATS,
    verifyAccessToken,
    requireBuyer,
    async (request: Request, response: Response) => {
      const user = currentUser(request);
      const stats = await service.getBuyerStats(user.id);
      send(response, stats);
    },
  );

  return router;
}

export const dashboardStatsRouter = createDashboardStatsRouter();
