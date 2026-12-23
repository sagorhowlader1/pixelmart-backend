import type {
  AdminOrderDetail,
  AdminOrderListResult,
  AuthenticatedUser,
} from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";

import type { AdminOrderRepository } from "../repositories/admin-order-repository.js";
import { createAdminOrderService } from "./admin-order-service.js";

const adminId = "507f1f77bcf86cd799439001";
const buyerId = "507f1f77bcf86cd799439012";
const orderId = "507f1f77bcf86cd799439011";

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

const seller: AuthenticatedUser = {
  id: "507f1f77bcf86cd799439022",
  name: "Sam Seller",
  email: "sam@example.com",
  role: "seller",
  blocked: false,
};

function detail(overrides: Partial<AdminOrderDetail> = {}): AdminOrderDetail {
  return {
    id: orderId,
    buyer: { id: buyerId, name: "Ava Buyer", email: "ava@example.com" },
    itemCount: 1,
    subtotal: 1000,
    discount: 0,
    total: 1000,
    currency: "BDT",
    orderStatus: "COMPLETED",
    paymentStatus: "PAID",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    items: [],
    payment: null,
    ...overrides,
  };
}

function listResult(overrides: Partial<AdminOrderListResult> = {}): AdminOrderListResult {
  return {
    orders: [detail()],
    pagination: {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
    ...overrides,
  };
}

function fakeRepository(overrides: Partial<AdminOrderRepository> = {}): AdminOrderRepository {
  return {
    list: vi.fn(async () => listResult()),
    findDetail: vi.fn(async () => detail()),
    ...overrides,
  };
}

function createService(repository: AdminOrderRepository) {
  return createAdminOrderService({ repository });
}

describe("admin order service", () => {
  describe("list", () => {
    it("lists orders for an admin with normalized query", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const result = await service.list(admin, { search: "ava", status: "COMPLETED", page: 2, limit: 10 });

      expect(repository.list).toHaveBeenCalledWith({
        page: 2,
        limit: 10,
        search: "ava",
        status: "COMPLETED",
      });
      expect(result.orders).toHaveLength(1);
      expect(result.pagination.limit).toBe(20);
    });

    it("applies defaults when no query is provided", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      await service.list(admin);

      expect(repository.list).toHaveBeenCalledWith({
        page: 1,
        limit: 20,
        search: undefined,
        status: undefined,
      });
    });

    it("trims search and drops empty search", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      await service.list(admin, { search: "   " });

      expect(repository.list).toHaveBeenCalledWith(
        expect.objectContaining({ search: undefined }),
      );
    });

    it("rejects non-admin callers", async () => {
      const service = createService(fakeRepository());

      await expect(service.list(buyer)).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      });
      await expect(service.list(seller)).rejects.toMatchObject({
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
      const repository = fakeRepository();
      const service = createService(repository);

      await expect(service.list(admin, { page: 0 })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      });
      await expect(service.list(admin, { limit: 0 })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      });
      await expect(service.list(admin, { limit: 1000 })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      });
      expect(repository.list).not.toHaveBeenCalled();
    });
  });

  describe("getById", () => {
    it("returns order details for an admin", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const result = await service.getById(admin, orderId);

      expect(repository.findDetail).toHaveBeenCalledWith(orderId);
      expect(result.id).toBe(orderId);
    });

    it("rejects non-admin callers", async () => {
      const service = createService(fakeRepository());

      await expect(service.getById(buyer, orderId)).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      });
    });

    it("throws ORDER_NOT_FOUND when the order does not exist", async () => {
      const repository = fakeRepository({
        findDetail: vi.fn(async () => null),
      });
      const service = createService(repository);

      await expect(service.getById(admin, orderId)).rejects.toMatchObject({
        code: "ORDER_NOT_FOUND",
        statusCode: 404,
      });
    });
  });
});