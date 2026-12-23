import {
  ADMIN_PAYMENT_DEFAULT_LIMIT,
  ADMIN_PAYMENT_DEFAULT_PAGE,
  ADMIN_PAYMENT_MAX_LIMIT,
  type AdminPaymentDetail,
  type AdminPaymentListResult,
  type AuthenticatedUser,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { AdminPaymentRepository } from "../repositories/admin-payment-repository.js";

export interface AdminPaymentServiceDependencies {
  repository: AdminPaymentRepository;
}

export interface AdminPaymentService {
  list(
    admin: AuthenticatedUser,
    query?: { page?: number; limit?: number; search?: string; status?: string },
  ): Promise<AdminPaymentListResult>;
  getById(admin: AuthenticatedUser, id: string): Promise<AdminPaymentDetail>;
}

function assertAdmin(user: AuthenticatedUser): void {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only Admin accounts can manage payments.");
  }
}

function normalizeListQuery(
  query: { page?: number; limit?: number; search?: string; status?: string } = {},
) {
  const page = query.page ?? ADMIN_PAYMENT_DEFAULT_PAGE;
  const limit = query.limit ?? ADMIN_PAYMENT_DEFAULT_LIMIT;

  if (!Number.isInteger(page) || page < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Page must be a positive integer.");
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > ADMIN_PAYMENT_MAX_LIMIT) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Limit must be an integer between 1 and ${ADMIN_PAYMENT_MAX_LIMIT}.`,
    );
  }

  return {
    page,
    limit,
    search: query.search?.trim() || undefined,
    status: query.status,
  };
}

function paymentNotFound(): ApiError {
  return new ApiError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
}

export function createAdminPaymentService(
  dependencies: AdminPaymentServiceDependencies,
): AdminPaymentService {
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
        throw paymentNotFound();
      }
      return detail;
    },
  };
}