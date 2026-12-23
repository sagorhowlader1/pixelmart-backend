import {
  USER_LIST_DEFAULT_PAGE,
  USER_LIST_DEFAULT_PAGE_SIZE,
  USER_LIST_MAX_PAGE_SIZE,
  type AdminUserListResult,
  type AdminUserSummary,
  type AuthenticatedUser,
  type UserRole,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { AdminUserRepository } from "../repositories/admin-user-repository.js";

export interface AdminUserListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

export interface AdminUserService {
  list(admin: AuthenticatedUser, query?: AdminUserListQuery): Promise<AdminUserListResult>;
  changeRole(admin: AuthenticatedUser, id: string, role: UserRole): Promise<AdminUserSummary>;
  setBlocked(admin: AuthenticatedUser, id: string, blocked: boolean): Promise<AdminUserSummary>;
}

export interface AdminUserServiceDependencies {
  repository: AdminUserRepository;
}

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return value;
}

function assertAdmin(user: AuthenticatedUser): string {
  if (user.blocked) {
    throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
  }

  if (user.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only Admin accounts can manage users.");
  }

  return assertObjectId(user.id, "Admin ID");
}

function normalizeListQuery(query: AdminUserListQuery = {}): {
  page: number;
  pageSize: number;
  search?: string;
} {
  const page = query.page ?? USER_LIST_DEFAULT_PAGE;
  const pageSize = query.pageSize ?? USER_LIST_DEFAULT_PAGE_SIZE;

  if (!Number.isInteger(page) || page < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Page must be a positive integer.");
  }

  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > USER_LIST_MAX_PAGE_SIZE) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Page size must be an integer between 1 and ${USER_LIST_MAX_PAGE_SIZE}.`,
    );
  }

  const search = query.search?.trim() || undefined;

  return { page, pageSize, search };
}

function userNotFound(): ApiError {
  return new ApiError(404, "USER_NOT_FOUND", "User not found.");
}

export function createAdminUserService(
  dependencies: AdminUserServiceDependencies,
): AdminUserService {
  const repository = dependencies.repository;

  async function list(
    admin: AuthenticatedUser,
    query?: AdminUserListQuery,
  ): Promise<AdminUserListResult> {
    assertAdmin(admin);
    const { page, pageSize, search } = normalizeListQuery(query);
    return repository.list({ page, pageSize, search });
  }

  async function changeRole(
    admin: AuthenticatedUser,
    id: string,
    role: UserRole,
  ): Promise<AdminUserSummary> {
    const adminId = assertAdmin(admin);
    const targetId = assertObjectId(id, "User ID");

    if (role !== "admin" && role !== "seller" && role !== "buyer") {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid user role.");
    }

    if (targetId === adminId && role !== "admin") {
      throw new ApiError(
        409,
        "CANNOT_REMOVE_OWN_ADMIN_ROLE",
        "You cannot change your own admin role.",
      );
    }

    if (role !== "admin") {
      const adminCount = await repository.countAdmins();
      if (adminCount <= 1) {
        throw new ApiError(
          409,
          "LAST_ADMIN",
          "At least one active admin is required.",
        );
      }
    }

    const updated = await repository.changeRole(targetId, role);
    if (!updated) {
      throw userNotFound();
    }

    return updated;
  }

  async function setBlocked(
    admin: AuthenticatedUser,
    id: string,
    blocked: boolean,
  ): Promise<AdminUserSummary> {
    const adminId = assertAdmin(admin);
    const targetId = assertObjectId(id, "User ID");

    if (targetId === adminId && blocked) {
      throw new ApiError(
        409,
        "CANNOT_BLOCK_SELF",
        "You cannot block your own account.",
      );
    }

    if (blocked) {
      const adminCount = await repository.countAdmins();
      if (adminCount <= 1) {
        throw new ApiError(
          409,
          "LAST_ADMIN",
          "At least one active admin is required.",
        );
      }
    }

    const updated = await repository.setBlocked(targetId, blocked);
    if (!updated) {
      throw userNotFound();
    }

    return updated;
  }

  return { list, changeRole, setBlocked };
}