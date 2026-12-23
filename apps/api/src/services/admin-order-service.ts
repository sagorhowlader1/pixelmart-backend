import {
  ADMIN_ORDER_DEFAULT_LIMIT,
  ADMIN_ORDER_DEFAULT_PAGE,
  ADMIN_ORDER_MAX_LIMIT,
  type AdminOrderDetail,
  type AdminOrderListResult,
  type AuthenticatedUser,
  type OrderStatus,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { AdminOrderRepository } from "../repositories/admin-order-repository.js";

export interface AdminOrderServiceDependencies {
  repository: AdminOrderRepository;
}

export interface AdminOrderService {
  list(
    admin: AuthenticatedUser,
    query?: { page?: number; limit?: number; search?: string; status?: OrderStatus },
  ): Promise<AdminOrderListResult>;
  getById(admin: AuthenticatedUser, id: string): Promise<AdminOrderDetail>;
}

function assertAdmin(user: AuthenticatedUser): void {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only Admin accounts can manage orders.");
  }
}

function normalizeListQuery(
  query: { page?: number; limit?: number; search?: string; status?: OrderStatus } = {},
) {
  const page = query.page ?? ADMIN_ORDER_DEFAULT_PAGE;
  const limit = query.limit ?? ADMIN_ORDER_DEFAULT_LIMIT;

  if (!Number.isInteger(page) || page < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Page must be a positive integer.");
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > ADMIN_ORDER_MAX_LIMIT) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Limit must be an integer between 1 and ${ADMIN_ORDER_MAX_LIMIT}.`,
    );
  }

  return {
    page,
    limit,
    search: query.search?.trim() || undefined,
    status: query.status,
  };
}

function orderNotFound(): ApiError {
  return new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
}

export function createAdminOrderService(
  dependencies: AdminOrderServiceDependencies,
): AdminOrderService {
  const repository = dependencies.repository;

  return {
    async list(admin, query) {
      assertAdmin(admin);
      const normalized = normalizeListQuery(query);
      return repository.list(normalized);
    },

    async getById(admin, id) {
      assertAdmin(admin);
      const detail = await repository.findDetail(id);
      if (!detail) {
        throw orderNotFound();
      }
      return detail;
    },
  };
}