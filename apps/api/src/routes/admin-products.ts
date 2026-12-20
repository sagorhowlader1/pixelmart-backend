import {
  API_ROUTES,
  productRejectSchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyAdmin } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { categoryRepository } from "../repositories/category-repository.js";
import { productRepository } from "../repositories/product-repository.js";
import {
  createAdminProductService,
  type AdminProductListQuery,
  type AdminProductService,
} from "../services/admin-product-service.js";
import { MAX_PRODUCT_PAGE_SIZE } from "../services/product-service.js";

interface AdminProductsRouterDependencies {
  verifyToken?: RequestHandler;
  verifyAdmin?: RequestHandler;
  service?: AdminProductService;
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

function singleQueryValue(request: Request, name: string): string | undefined {
  const value = request.query[name];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Query parameter "${name}" must be a single value.`,
    );
  }

  return value;
}

function parsePageOrLimit(
  request: Request,
  name: "page" | "limit",
  label: string,
): number | undefined {
  const raw = singleQueryValue(request, name);

  if (raw === undefined) {
    return undefined;
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", `${label} must be a positive integer.`);
  }

  if (name === "limit" && value > MAX_PRODUCT_PAGE_SIZE) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${label} must be an integer between 1 and ${MAX_PRODUCT_PAGE_SIZE}.`,
    );
  }

  return value;
}

function parseListQuery(request: Request): AdminProductListQuery {
  const page = parsePageOrLimit(request, "page", "Page");
  const limit = parsePageOrLimit(request, "limit", "Limit");

  return {
    ...(page !== undefined ? { page } : {}),
    ...(limit !== undefined ? { limit } : {}),
  };
}

function defaultService(): AdminProductService {
  return createAdminProductService({
    repository: productRepository,
    categoryRepository,
  });
}

/** Admin-only product moderation. Reviewer identity always comes from the verified token. */
export function createAdminProductsRouter(
  dependencies: AdminProductsRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service = dependencies.service ?? defaultService();

  router.get(
    API_ROUTES.ADMIN_PRODUCTS.LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const result = await service.listPending(currentUser(request), parseListQuery(request));
      send(response, result);
    },
  );

  router.get(
    API_ROUTES.ADMIN_PRODUCTS.BY_ID,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const product = await service.getById(currentUser(request), param(request, "id"));
      send(response, { product });
    },
  );

  router.post(
    API_ROUTES.ADMIN_PRODUCTS.APPROVE,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const product = await service.approve(currentUser(request), param(request, "id"));
      send(response, { product });
    },
  );

  router.post(
    API_ROUTES.ADMIN_PRODUCTS.REJECT,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const data = productRejectSchema.parse(request.body);
      const product = await service.reject(currentUser(request), param(request, "id"), data.reason);
      send(response, { product });
    },
  );

  return router;
}

export const adminProductsRouter = createAdminProductsRouter();
