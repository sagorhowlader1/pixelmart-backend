import {
  API_ROUTES,
  isSellerApplicationStatus,
  sellerApplicationCreateSchema,
  sellerApplicationRejectSchema,
  sellerApplicationUpdateSchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
  type SellerApplicationStatus,
  type SellerApplicationView,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyAdmin, verifyBuyer } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { sellerApplicationRepository } from "../repositories/seller-application-repository.js";
import {
  createSellerApplicationService,
  type SellerApplicationService,
} from "../services/seller-application-service.js";

interface SellerApplicationsRouterDependencies {
  verifyToken?: RequestHandler;
  service?: SellerApplicationService;
}

export interface AdminApplicationsRouterDependencies extends SellerApplicationsRouterDependencies {
  verifyAdmin?: RequestHandler;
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

export function createSellerApplicationsRouter(
  dependencies: SellerApplicationsRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service =
    dependencies.service ?? createSellerApplicationService({ repository: sellerApplicationRepository });

  router.get(
    API_ROUTES.SELLER_APPLICATIONS.MINE,
    verifyAccessToken,
    async (request: Request, response: Response) => {
      const application = await service.findMine(currentUser(request).id);
      send(response, { application });
    },
  );

  router.post(
    API_ROUTES.SELLER_APPLICATIONS.SUBMIT,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const data = sellerApplicationCreateSchema.parse(request.body);
      const application = await service.submit(currentUser(request), data);
      send(response, { application });
    },
  );

  router.patch(
    API_ROUTES.SELLER_APPLICATIONS.BY_ID,
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      const data = sellerApplicationUpdateSchema.parse(request.body);
      const application = await service.update(currentUser(request).id, param(request, "id"), data);
      send(response, { application });
    },
  );

  return router;
}

export function createAdminSellerApplicationsRouter(
  dependencies: AdminApplicationsRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service =
    dependencies.service ?? createSellerApplicationService({ repository: sellerApplicationRepository });

  router.get(
    API_ROUTES.SELLER_APPLICATIONS.ADMIN_LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const requested = request.query.status;
      const statusValue = typeof requested === "string" && requested ? requested : undefined;

      if (statusValue && !isSellerApplicationStatus(statusValue)) {
        throw new ApiError(400, "VALIDATION_ERROR", "Invalid application status filter.");
      }

      const status: SellerApplicationStatus | undefined =
        statusValue && isSellerApplicationStatus(statusValue) ? statusValue : undefined;
      const applications: SellerApplicationView[] = await service.list(status);
      send(response, { applications });
    },
  );

  router.get(
    API_ROUTES.SELLER_APPLICATIONS.ADMIN_BY_ID,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const application = await service.findById(param(request, "id"));

      if (!application) {
        throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
      }

      send(response, { application });
    },
  );

  router.post(
    API_ROUTES.SELLER_APPLICATIONS.ADMIN_APPROVE,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const result = await service.approve(param(request, "id"), currentUser(request).id);
      send(response, { application: result.application, transactionUsed: result.transactionUsed });
    },
  );

  router.post(
    API_ROUTES.SELLER_APPLICATIONS.ADMIN_REJECT,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const data = sellerApplicationRejectSchema.parse(request.body);
      const application = await service.reject(param(request, "id"), currentUser(request).id, data.reason);
      send(response, { application });
    },
  );

  return router;
}

export const sellerApplicationsRouter = createSellerApplicationsRouter();
export const adminSellerApplicationsRouter = createAdminSellerApplicationsRouter();

