import {
  API_ROUTES,
  categoryCreateSchema,
  categoryUpdateSchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyAdmin } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { categoryRepository } from "../repositories/category-repository.js";
import { createCategoryService, type CategoryService } from "../services/category-service.js";

interface CategoriesRouterDependencies {
  verifyToken?: RequestHandler;
  service?: CategoryService;
}

export interface AdminCategoriesRouterDependencies extends CategoriesRouterDependencies {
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

function send(response: Response, data: unknown, statusCode = 200): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(statusCode).json(payload);
}

function defaultService(): CategoryService {
  return createCategoryService({ repository: categoryRepository });
}

/** Public catalogue categories: active categories only. */
export function createCategoriesRouter(dependencies: CategoriesRouterDependencies = {}): Router {
  const router = Router();
  const service = dependencies.service ?? defaultService();

  router.get(API_ROUTES.CATEGORIES.LIST, async (_request: Request, response: Response) => {
    send(response, { categories: await service.list(false) });
  });

  return router;
}

/** Admin-only category management. Roles come from verified JWT + database lookup. */
export function createAdminCategoriesRouter(
  dependencies: AdminCategoriesRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service = dependencies.service ?? defaultService();

  router.get(
    API_ROUTES.CATEGORIES.ADMIN_LIST,
    verifyAccessToken,
    requireAdmin,
    async (_request: Request, response: Response) => {
      send(response, { categories: await service.list(true) });
    },
  );

  router.post(
    API_ROUTES.CATEGORIES.ADMIN_LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const data = categoryCreateSchema.parse(request.body);
      const category = await service.create(currentUser(request), data);
      send(response, { category }, 201);
    },
  );

  router.patch(
    API_ROUTES.CATEGORIES.ADMIN_BY_ID,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const data = categoryUpdateSchema.parse(request.body);
      const category = await service.update(currentUser(request), param(request, "id"), data);
      send(response, { category });
    },
  );

  router.delete(
    API_ROUTES.CATEGORIES.ADMIN_BY_ID,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const category = await service.deactivate(currentUser(request), param(request, "id"));
      send(response, { category });
    },
  );

  return router;
}

export const categoriesRouter = createCategoriesRouter();
export const adminCategoriesRouter = createAdminCategoriesRouter();
