import {
  API_ROUTES,
  isProductStatus,
  productCreateSchema,
  productUpdateSchema,
  publicProductQuerySchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
  type ProductStatus,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifySeller } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { categoryRepository } from "../repositories/category-repository.js";
import { productRepository } from "../repositories/product-repository.js";
import {
  createProductService,
  MAX_PRODUCT_PAGE_SIZE,
  type ProductListQuery,
  type ProductService,
} from "../services/product-service.js";

interface ProductsRouterDependencies {
  verifyToken?: RequestHandler;
  service?: ProductService;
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

function parseProductListQuery(request: Request): ProductListQuery {
  const page = parsePageOrLimit(request, "page", "Page");
  const limit = parsePageOrLimit(request, "limit", "Limit");

  const rawStatus = singleQueryValue(request, "status");
  let status: ProductStatus | undefined;
  if (rawStatus !== undefined && rawStatus !== "") {
    if (!isProductStatus(rawStatus)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid product status filter.");
    }

    status = rawStatus;
  }

  const rawSort = singleQueryValue(request, "sort");
  let sort: ProductListQuery["sort"];
  if (rawSort !== undefined && rawSort !== "") {
    if (rawSort !== "newest" && rawSort !== "oldest") {
      throw new ApiError(400, "VALIDATION_ERROR", "Sort must be either newest or oldest.");
    }

    sort = rawSort;
  }

  // Seller identity is always derived from the authenticated request context.
  return {
    ...(page !== undefined ? { page } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(sort !== undefined ? { sort } : {}),
  };
}

function defaultService(): ProductService {
  return createProductService({
    repository: productRepository,
    categoryRepository,
  });
}

/** Authenticated seller product management. */
export function createProductsRouter(dependencies: ProductsRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service = dependencies.service ?? defaultService();

  // Public catalog browsing. No authentication is required; query parameters are validated by
  // the shared schema, which also rejects server-owned filters such as status and sellerId.
  router.get(API_ROUTES.PRODUCTS.LIST, async (request: Request, response: Response) => {
    const query = publicProductQuerySchema.parse(request.query);
    const result = await service.listPublic(query);
    send(response, result);
  });

  router.post(
    API_ROUTES.PRODUCTS.CREATE,
    verifyAccessToken,
    verifySeller,
    async (request: Request, response: Response) => {
      const data = productCreateSchema.parse(request.body);
      const product = await service.create(currentUser(request), data);
      send(response, { product }, 201);
    },
  );

  router.get(
    API_ROUTES.PRODUCTS.MINE,
    verifyAccessToken,
    verifySeller,
    async (request: Request, response: Response) => {
      const result = await service.list(currentUser(request), parseProductListQuery(request));
      send(response, result);
    },
  );

  router.get(
    API_ROUTES.PRODUCTS.MINE_BY_ID,
    verifyAccessToken,
    verifySeller,
    async (request: Request, response: Response) => {
      const product = await service.getById(currentUser(request), param(request, "id"));
      send(response, { product });
    },
  );

  router.patch(
    API_ROUTES.PRODUCTS.MINE_BY_ID,
    verifyAccessToken,
    verifySeller,
    async (request: Request, response: Response) => {
      const data = productUpdateSchema.parse(request.body);
      const product = await service.update(currentUser(request), param(request, "id"), data);
      send(response, { product });
    },
  );

  router.delete(
    API_ROUTES.PRODUCTS.MINE_BY_ID,
    verifyAccessToken,
    verifySeller,
    async (request: Request, response: Response) => {
      const product = await service.archive(currentUser(request), param(request, "id"));
      send(response, { product });
    },
  );

  return router;
}

export const productsRouter = createProductsRouter();
