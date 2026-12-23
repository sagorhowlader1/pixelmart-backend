import { z } from "zod";

import { USER_ROLES, type UserRole } from "../constants/auth.js";

export const USER_LIST_DEFAULT_PAGE = 1;
export const USER_LIST_DEFAULT_PAGE_SIZE = 20;
export const USER_LIST_MAX_PAGE_SIZE = 100;

export const userRoleSchema = z.enum(USER_ROLES);

export const adminUserListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(USER_LIST_MAX_PAGE_SIZE).optional(),
});

export const changeUserRoleSchema = z
  .object({
    role: userRoleSchema,
  })
  .strict();

export const setUserBlockedSchema = z
  .object({
    blocked: z.boolean(),
  })
  .strict();

export type AdminUserListQueryInput = z.input<typeof adminUserListQuerySchema>;
export type AdminUserListQuery = z.output<typeof adminUserListQuerySchema>;
export type ChangeUserRoleInput = z.output<typeof changeUserRoleSchema>;
export type SetUserBlockedInput = z.output<typeof setUserBlockedSchema>;

export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  blocked: boolean;
  createdAt: string | null;
}

export interface AdminUserListResult {
  users: AdminUserSummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}