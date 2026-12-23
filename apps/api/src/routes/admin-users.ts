import {
  API_ROUTES,
  changeUserRoleSchema,
  setUserBlockedSchema,
  type AdminUserListResult,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { createAdminUserRepository } from "../repositories/admin-user-repository.js";
import { verifyAdmin } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import {
  createAdminUserService,
  type AdminUserService,
} from "../services/admin-user-service.js";

interface AdminUsersRouterDependencies {
  verifyToken?: RequestHandler;
  verifyAdmin?: RequestHandler;
  service?: AdminUserService;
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

function parseListQuery(request: Request): {
  page?: number;
  pageSize?: number;
  search?: string;
} {
  const pageRaw = singleQueryValue(request, "page");
  const pageSizeRaw = singleQueryValue(request, "pageSize");
  const search = singleQueryValue(request, "search");

  return {
    page: pageRaw === undefined ? undefined : Number(pageRaw),
    pageSize: pageSizeRaw === undefined ? undefined : Number(pageSizeRaw),
    search,
  };
}

export function createAdminUsersRouter(
  dependencies: AdminUsersRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const requireAdmin = dependencies.verifyAdmin ?? verifyAdmin;
  const service =
    dependencies.service ??
    createAdminUserService({ repository: createAdminUserRepository() });

  router.get(
    API_ROUTES.ADMIN_USERS.LIST,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const result: AdminUserListResult = await service.list(
        currentUser(request),
        parseListQuery(request),
      );
      send(response, result);
    },
  );

  router.patch(
    API_ROUTES.ADMIN_USERS.CHANGE_ROLE,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const id = param(request, "id");
      const { role } = changeUserRoleSchema.parse(request.body);
      const user = await service.changeRole(currentUser(request), id, role);
      send(response, { user });
    },
  );

  router.patch(
    API_ROUTES.ADMIN_USERS.SET_BLOCKED,
    verifyAccessToken,
    requireAdmin,
    async (request: Request, response: Response) => {
      const id = param(request, "id");
      const { blocked } = setUserBlockedSchema.parse(request.body);
      const user = await service.setBlocked(currentUser(request), id, blocked);
      send(response, { user });
    },
  );

  return router;
}

export const adminUsersRouter = createAdminUsersRouter();