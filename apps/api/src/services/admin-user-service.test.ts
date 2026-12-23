import type { AdminUserSummary, AuthenticatedUser } from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";

import type { AdminUserRepository } from "../repositories/admin-user-repository.js";
import { createAdminUserService } from "./admin-user-service.js";

const adminId = "507f1f77bcf86cd799439001";
const buyerId = "507f1f77bcf86cd799439012";
const otherAdminId = "507f1f77bcf86cd799439002";

const admin: AuthenticatedUser = {
  id: adminId,
  name: "Admin",
  email: "admin@example.com",
  role: "admin",
  blocked: false,
};

const buyer: AuthenticatedUser = {
  id: buyerId,
  name: "Ava Buyer",
  email: "ava@example.com",
  role: "buyer",
  blocked: false,
};

function summary(overrides: Partial<AdminUserSummary> = {}): AdminUserSummary {
  return {
    id: buyerId,
    name: "Ava Buyer",
    email: "ava@example.com",
    role: "buyer",
    blocked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function fakeRepository(overrides: Partial<AdminUserRepository> = {}): AdminUserRepository {
  return {
    list: vi.fn(async ({ page, pageSize }: { page: number; pageSize: number }) => ({
      users: [summary()],
      pagination: {
        page,
        pageSize,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    })),
    changeRole: vi.fn(async (_id, _role) => summary({ role: _role as "buyer" | "seller" | "admin" })),
    setBlocked: vi.fn(async (_id, blocked) => summary({ blocked })),
    countAdmins: vi.fn(async () => 2),
    ...overrides,
  };
}

function createService(repository: AdminUserRepository) {
  return createAdminUserService({ repository });
}

describe("admin user service", () => {
  describe("list", () => {
    it("lists users for an admin", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const result = await service.list(admin, { search: "ava", page: 2, pageSize: 10 });

      expect(repository.list).toHaveBeenCalledWith({
        page: 2,
        pageSize: 10,
        search: "ava",
      });
      expect(result.users).toHaveLength(1);
      expect(result.pagination.page).toBe(2);
    });

    it("applies defaults when no query is provided", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      await service.list(admin);

      expect(repository.list).toHaveBeenCalledWith({ page: 1, pageSize: 20, search: undefined });
    });

    it("rejects non-admin callers", async () => {
      const service = createService(fakeRepository());

      await expect(service.list(buyer)).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      });
    });

    it("rejects blocked admins", async () => {
      const service = createService(fakeRepository());

      await expect(
        service.list({ ...admin, blocked: true }),
      ).rejects.toMatchObject({ code: "ACCOUNT_BLOCKED", statusCode: 403 });
    });

    it("rejects invalid pagination", async () => {
      const service = createService(fakeRepository());

      await expect(service.list(admin, { page: 0 })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
      await expect(service.list(admin, { pageSize: 0 })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
      await expect(service.list(admin, { pageSize: 1000 })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
    });
  });

  describe("changeRole", () => {
    it("changes a user's role", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const updated = await service.changeRole(admin, buyerId, "seller");

      expect(repository.changeRole).toHaveBeenCalledWith(buyerId, "seller");
      expect(updated.role).toBe("seller");
    });

    it("rejects non-admin callers", async () => {
      const service = createService(fakeRepository());

      await expect(
        service.changeRole(buyer, buyerId, "admin"),
      ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
    });

    it("rejects invalid role values before touching the repository", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      await expect(
        service.changeRole(admin, buyerId, "root" as never),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });
      expect(repository.changeRole).not.toHaveBeenCalled();
    });

    it("rejects invalid ObjectIds", async () => {
      const service = createService(fakeRepository());

      await expect(service.changeRole(admin, "not-an-objectid", "seller")).rejects.toMatchObject({
        code: "INVALID_ID",
        statusCode: 400,
      });
    });

    it("prevents an admin from demoting themselves", async () => {
      const service = createService(fakeRepository());

      await expect(
        service.changeRole(admin, adminId, "buyer"),
      ).rejects.toMatchObject({ code: "CANNOT_REMOVE_OWN_ADMIN_ROLE", statusCode: 409 });
    });

    it("prevents demoting the last remaining admin", async () => {
      const repository = fakeRepository({ countAdmins: vi.fn(async () => 1) });
      const service = createService(repository);

      await expect(
        service.changeRole(admin, otherAdminId, "buyer"),
      ).rejects.toMatchObject({ code: "LAST_ADMIN", statusCode: 409 });
      expect(repository.changeRole).not.toHaveBeenCalled();
    });
  });

  describe("setBlocked", () => {
    it("blocks a user", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const updated = await service.setBlocked(admin, buyerId, true);

      expect(repository.setBlocked).toHaveBeenCalledWith(buyerId, true);
      expect(updated.blocked).toBe(true);
    });

    it("unblocks a user", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const updated = await service.setBlocked(admin, buyerId, false);

      expect(repository.setBlocked).toHaveBeenCalledWith(buyerId, false);
      expect(updated.blocked).toBe(false);
    });

    it("rejects non-admin callers", async () => {
      const service = createService(fakeRepository());

      await expect(
        service.setBlocked(buyer, buyerId, true),
      ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
    });

    it("prevents an admin from blocking themselves", async () => {
      const service = createService(fakeRepository());

      await expect(
        service.setBlocked(admin, adminId, true),
      ).rejects.toMatchObject({ code: "CANNOT_BLOCK_SELF", statusCode: 409 });
    });

    it("prevents blocking the last remaining admin", async () => {
      const repository = fakeRepository({ countAdmins: vi.fn(async () => 1) });
      const service = createService(repository);

      await expect(
        service.setBlocked(admin, otherAdminId, true),
      ).rejects.toMatchObject({ code: "LAST_ADMIN", statusCode: 409 });
      expect(repository.setBlocked).not.toHaveBeenCalled();
    });

    it("rejects invalid ObjectIds", async () => {
      const service = createService(fakeRepository());

      await expect(service.setBlocked(admin, "bad-id", true)).rejects.toMatchObject({
        code: "INVALID_ID",
        statusCode: 400,
      });
    });
  });
});