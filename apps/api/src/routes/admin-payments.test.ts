import {
  API_ROUTES,
  type AdminPaymentDetail,
  type AdminPaymentListResult,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import type { AdminPaymentService } from "../services/admin-payment-service.js";
import { createAdminPaymentsRouter } from "./admin-payments.js";

const adminId = "507f1f77bcf86cd799439001";
const buyerId = "507f1f77bcf86cd799439012";
const paymentId = "507f1f77bcf86cd799439030";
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

function detail(overrides: Partial<AdminPaymentDetail> = {}): AdminPaymentDetail {
  return {
    id: paymentId,
    orderId,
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
    order: { id: orderId, status: "COMPLETED", total: 1400, currency: "BDT" },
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

function fakeService(overrides: Partial<AdminPaymentService> = {}): AdminPaymentService {
  return {
    list: vi.fn(async () => listResult()),
    getById: vi.fn(async () => detail()),
    ...overrides,
  };
}

function createTestApp(service: AdminPaymentService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "seller" || role === "buyer" || role === "admin") {
      const id = req.header("x-test-user-id");
      const blocked = req.header("x-test-blocked") === "true";
      const base = role === "admin" ? admin : role === "buyer" ? buyer : seller;
      req.authUser = { ...base, id: id ?? base.id, blocked };
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(createAdminPaymentsRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

describe("admin payment routes", () => {
  describe("authentication and authorization", () => {
    it("rejects unauthenticated list requests", async () => {
      const app = createTestApp(fakeService());
      const response = await request(app).get(API_ROUTES.ADMIN_PAYMENTS.LIST);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    });

    it("rejects unauthenticated detail requests", async () => {
      const app = createTestApp(fakeService());
      const response = await request(app).get(
        API_ROUTES.ADMIN_PAYMENTS.BY_ID.replace(":id", paymentId),
      );
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    });

    it("blocks buyers from listing payments", async () => {
      const app = createTestApp(fakeService());
      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.LIST)
        .set("x-test-role", "buyer");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    });

    it("blocks sellers from listing payments", async () => {
      const app = createTestApp(fakeService());
      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.LIST)
        .set("x-test-role", "seller");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    });

    it("blocks buyers from retrieving payment details", async () => {
      const app = createTestApp(fakeService());
      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.BY_ID.replace(":id", paymentId))
        .set("x-test-role", "buyer");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    });

    it("blocks a blocked admin", async () => {
      const app = createTestApp(fakeService());
      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.LIST)
        .set("x-test-role", "admin")
        .set("x-test-blocked", "true");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
    });
  });

  describe("list", () => {
    it("returns a paginated payment list and forwards query parameters", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(`${API_ROUTES.ADMIN_PAYMENTS.LIST}?search=cs_test_123&status=SUCCESS&page=2&limit=10`)
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(service.list).toHaveBeenCalledWith(admin, {
        search: "cs_test_123",
        status: "SUCCESS",
        page: 2,
        limit: 10,
      });
      expect(response.body.data.payments).toHaveLength(1);
      expect(response.body.data.pagination.page).toBe(1);
    });

    it("calls the service with defaults when no query is provided", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.LIST)
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(service.list).toHaveBeenCalledWith(admin, {
        page: 1,
        limit: 20,
        search: undefined,
        status: undefined,
      });
    });

    it("rejects invalid status values", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(`${API_ROUTES.ADMIN_PAYMENTS.LIST}?status=INVALID`)
        .set("x-test-role", "admin");

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(service.list).not.toHaveBeenCalled();
    });

    it("rejects limit above the maximum", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(`${API_ROUTES.ADMIN_PAYMENTS.LIST}?limit=1000`)
        .set("x-test-role", "admin");

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(service.list).not.toHaveBeenCalled();
    });

    it("rejects duplicate query parameters", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(`${API_ROUTES.ADMIN_PAYMENTS.LIST}?page=1&page=2`)
        .set("x-test-role", "admin");

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("detail", () => {
    it("returns payment details for an admin", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.BY_ID.replace(":id", paymentId))
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(service.getById).toHaveBeenCalledWith(admin, paymentId);
      expect(response.body.data.payment.id).toBe(paymentId);
      expect(response.body.data.payment.buyer.email).toBe("ava@example.com");
    });

    it("rejects invalid payment ids", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.BY_ID.replace(":id", "not-an-objectid"))
        .set("x-test-role", "admin");

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(service.getById).not.toHaveBeenCalled();
    });

    it("returns 404 when the payment does not exist", async () => {
      const service = fakeService({
        getById: vi.fn(async () => {
          throw new ApiError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
        }),
      });
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.ADMIN_PAYMENTS.BY_ID.replace(":id", paymentId))
        .set("x-test-role", "admin");

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PAYMENT_NOT_FOUND");
    });
  });
});