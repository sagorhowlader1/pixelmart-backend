import { API_ROUTES, type AuthenticatedUser } from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import { type DashboardStatsService } from "../services/dashboard-stats-service.js";
import { createDashboardStatsRouter } from "./dashboard-stats.js";

const adminId = "507f1f77bcf86cd799439011";
const sellerId = "507f1f77bcf86cd799439012";
const buyerId = "507f1f77bcf86cd799439013";

function createFakeService(): DashboardStatsService & {
  getAdminStats: ReturnType<typeof vi.fn>;
  getSellerStats: ReturnType<typeof vi.fn>;
  getBuyerStats: ReturnType<typeof vi.fn>;
} {
  return {
    getAdminStats: vi.fn(async () => ({
      totalUsers: 10,
      totalSellers: 3,
      pendingSellerApplications: 5,
      productsByStatus: [{ status: "PUBLISHED", count: 4 }],
      ordersByStatus: [{ status: "COMPLETED", count: 8 }],
      totalRevenue: 12500,
      reviewStats: { totalActive: 6, totalRemoved: 1, averageRating: 4.5 },
    })),
    getSellerStats: vi.fn(async () => ({
      totalProducts: 4,
      publishedProducts: 1,
      pendingProducts: 1,
      rejectedProducts: 1,
      archivedProducts: 1,
      totalOrders: 3,
      completedOrders: 2,
      salesRevenue: 5000,
      monthlySales: [],
      reviewStats: { totalActive: 3, totalRemoved: 0, averageRating: 4.0 },
    })),
    getBuyerStats: vi.fn(async () => ({
      totalOrders: 8,
      completedOrders: 5,
      pendingOrders: 2,
      cancelledOrders: 1,
      totalReviews: 4,
    })),
  };
}

function createTestApp(service: DashboardStatsService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "admin" || role === "seller" || role === "buyer") {
      const defaultId = role === "admin" ? adminId : role === "seller" ? sellerId : buyerId;
      const user: AuthenticatedUser = {
        id: req.header("x-test-user-id") ?? defaultId,
        name: "Test User",
        email: `${role}@example.com`,
        role,
        blocked: req.header("x-test-blocked") === "true",
      };
      req.authUser = user;
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(
    createDashboardStatsRouter({
      service,
      verifyToken: noopVerify,
    }),
  );
  app.use(errorHandler);
  return app;
}

describe("dashboard stats routes", () => {
  describe("authentication and authorization", () => {
    it("rejects unauthenticated requests", async () => {
      const app = createTestApp(createFakeService());

      const response = await request(app).get(API_ROUTES.DASHBOARD.ADMIN_STATS);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    });

    it("blocks non-admin from admin stats", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.ADMIN_STATS)
        .set("x-test-role", "seller");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
      expect(service.getAdminStats).not.toHaveBeenCalled();
    });

    it("blocks non-seller from seller stats", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.SELLER_STATS)
        .set("x-test-role", "buyer");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
      expect(service.getSellerStats).not.toHaveBeenCalled();
    });

    it("blocks non-buyer from buyer stats", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.BUYER_STATS)
        .set("x-test-role", "admin");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
      expect(service.getBuyerStats).not.toHaveBeenCalled();
    });

    it("blocks blocked accounts", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.ADMIN_STATS)
        .set("x-test-role", "admin")
        .set("x-test-blocked", "true");
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
    });
  });

  describe("admin stats", () => {
    it("returns admin dashboard statistics", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.ADMIN_STATS)
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toMatchObject({
        totalUsers: 10,
        totalSellers: 3,
        pendingSellerApplications: 5,
        totalRevenue: 12500,
        reviewStats: { totalActive: 6, totalRemoved: 1, averageRating: 4.5 },
      });
      expect(service.getAdminStats).toHaveBeenCalledTimes(1);
    });
  });

  describe("seller stats", () => {
    it("returns seller dashboard statistics", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.SELLER_STATS)
        .set("x-test-role", "seller")
        .set("x-test-user-id", sellerId);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toMatchObject({
        totalProducts: 4,
        publishedProducts: 1,
        totalOrders: 3,
        completedOrders: 2,
        salesRevenue: 5000,
      });
      expect(service.getSellerStats).toHaveBeenCalledWith(sellerId);
    });
  });

  describe("buyer stats", () => {
    it("returns buyer dashboard statistics", async () => {
      const service = createFakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(API_ROUTES.DASHBOARD.BUYER_STATS)
        .set("x-test-role", "buyer")
        .set("x-test-user-id", buyerId);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toMatchObject({
        totalOrders: 8,
        completedOrders: 5,
        pendingOrders: 2,
        cancelledOrders: 1,
        totalReviews: 4,
      });
      expect(service.getBuyerStats).toHaveBeenCalledWith(buyerId);
    });
  });
});
