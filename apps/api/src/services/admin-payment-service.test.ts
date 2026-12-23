import type {
  AdminPaymentDetail,
  AdminPaymentListResult,
  AuthenticatedUser,
} from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";

import type { AdminPaymentRepository } from "../repositories/admin-payment-repository.js";
import { createAdminPaymentService } from "./admin-payment-service.js";

const adminId = "507f1f77bcf86cd799439001";
const buyerId = "507f1f77bcf86cd799439012";
const paymentId = "507f1f77bcf86cd799439030";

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

function detail(overrides: Partial<AdminPaymentDetail> = {}): AdminPaymentDetail {
  return {
    id: paymentId,
    orderId: "507f1f77bcf86cd799439011",
    buyer: { id: buyerId, name: "Ava Buyer", email: "ava@example.com" },
    gateway: "stripe",
    amount: 1400,
    currency: "BDT",
    status: "SUCCESS",
    createdAt: "2026-01-01T00:00:00.000Z",
    paidAt: "2026-01-01T00:00:00.000Z",
    checkoutSessionId: "cs_test_123",
    paymentIntentId: "pi_test_123",
    failureReason: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    order: { id: "507f1f77bcf86cd799439011", status: "COMPLETED", total: 1400, currency: "BDT" },
    ...overrides,
  };
}

function listResult(overrides: Partial<AdminPaymentListResult> = {}): AdminPaymentListResult {
  return {
    payments: [detail()],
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

function fakeRepository(overrides: Partial<AdminPaymentRepository> = {}): AdminPaymentRepository {
  return {
    list: vi.fn(async () => listResult()),
    findDetail: vi.fn(async () => detail()),
    ...overrides,
  };
}

function createService(repository: AdminPaymentRepository) {
  return createAdminPaymentService({ repository });
}

describe("admin payment service", () => {
  describe("list", () => {
    it("lists payments for an admin with normalized query", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const result = await service.list(admin, {
        search: "cs_test_123",
        status: "SUCCESS",
        page: 2,
        limit: 10,
      });

      expect(repository.list).toHaveBeenCalledWith({
        page: 2,
        limit: 10,
        search: "cs_test_123",
        status: "SUCCESS",
      });
      expect(result.payments).toHaveLength(1);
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

      await expect(service.list({ ...admin, blocked: true })).rejects.toMatchObject({
        code: "ACCOUNT_BLOCKED",
        statusCode: 403,
      });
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
    it("returns payment details for an admin", async () => {
      const repository = fakeRepository();
      const service = createService(repository);

      const result = await service.getById(admin, paymentId);

      expect(repository.findDetail).toHaveBeenCalledWith(paymentId);
      expect(result.id).toBe(paymentId);
    });

    it("rejects non-admin callers", async () => {
      const service = createService(fakeRepository());

      await expect(service.getById(buyer, paymentId)).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      });
    });

    it("throws PAYMENT_NOT_FOUND when the payment does not exist", async () => {
      const repository = fakeRepository({ findDetail: vi.fn(async () => null) });
      const service = createService(repository);

      await expect(service.getById(admin, paymentId)).rejects.toMatchObject({
        code: "PAYMENT_NOT_FOUND",
        statusCode: 404,
      });
    });
  });
});