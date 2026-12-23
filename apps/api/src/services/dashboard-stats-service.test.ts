import { describe, expect, it, vi } from "vitest";
import type { Collection, Document } from "mongodb";

import { createDashboardStatsService } from "./dashboard-stats-service.js";

const sellerId = "507f1f77bcf86cd799439012";
const buyerId = "507f1f77bcf86cd799439013";

interface PipelineStep {
  $match?: { paymentStatus?: string; "items.productId"?: { $in?: string[] } };
  $group?: { _id?: string };
}

function createFakeCollection(overrides: Record<string, unknown> = {}) {
  const countDocuments = vi.fn(async (): Promise<number> => 0);
  const aggregate = vi.fn((): { toArray: () => Promise<unknown[]> } => ({
    toArray: vi.fn(async (): Promise<unknown[]> => []),
  }));
  const find = vi.fn((): { toArray: () => Promise<unknown[]> } => ({
    toArray: vi.fn(async (): Promise<unknown[]> => []),
  }));

  return {
    countDocuments: vi.fn(countDocuments),
    aggregate: vi.fn(aggregate),
    find: vi.fn(find),
    ...overrides,
  } as unknown as Collection<Document>;
}

function createService() {
  const users = createFakeCollection();
  const sellerApplications = createFakeCollection();
  const products = createFakeCollection();
  const orders = createFakeCollection();
  const payments = createFakeCollection();
  const reviews = createFakeCollection();

  return {
    service: createDashboardStatsService({
      users: () => users,
      sellerApplications: () => sellerApplications,
      products: () => products,
      orders: () => orders,
      payments: () => payments,
      reviews: () => reviews,
    }),
    users,
    sellerApplications,
    products,
    orders,
    payments,
    reviews,
  };
}

describe("dashboard stats service", () => {
  describe("getAdminStats", () => {
    it("returns zero values for empty collections", async () => {
      const { service } = createService();

      const stats = await service.getAdminStats();

      expect(stats.totalUsers).toBe(0);
      expect(stats.totalSellers).toBe(0);
      expect(stats.pendingSellerApplications).toBe(0);
      expect(stats.productsByStatus).toEqual([]);
      expect(stats.ordersByStatus).toEqual([]);
      expect(stats.totalRevenue).toBe(0);
      expect(stats.reviewStats).toEqual({
        totalActive: 0,
        totalRemoved: 0,
        averageRating: null,
      });
    });

    it("returns aggregated stats for admin", async () => {
      const { service, users, sellerApplications, products, orders, payments, reviews } =
        createService();

      (users.countDocuments as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        async (filter: Record<string, unknown>) => {
          if (filter.role === "seller") {
            return 3;
          }
          return 10;
        },
      );
      (sellerApplications.countDocuments as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
        5,
      );
      (products.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [
          { _id: "PUBLISHED", count: 4 },
          { _id: "PENDING_REVIEW", count: 2 },
        ]),
      }));
      (orders.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [
          { _id: "COMPLETED", count: 8 },
          { _id: "PENDING_PAYMENT", count: 3 },
        ]),
      }));
      (payments.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [{ total: 12500 }]),
      }));
      (reviews.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [
          { _id: "ACTIVE", count: 6, avgRating: 4.5 },
          { _id: "REMOVED", count: 1, avgRating: 2.0 },
        ]),
      }));

      const stats = await service.getAdminStats();

      expect(stats.totalUsers).toBe(10);
      expect(stats.totalSellers).toBe(3);
      expect(stats.pendingSellerApplications).toBe(5);
      expect(stats.productsByStatus).toEqual([
        { status: "PUBLISHED", count: 4 },
        { status: "PENDING_REVIEW", count: 2 },
      ]);
      expect(stats.ordersByStatus).toEqual([
        { status: "COMPLETED", count: 8 },
        { status: "PENDING_PAYMENT", count: 3 },
      ]);
      expect(stats.totalRevenue).toBe(12500);
      expect(stats.reviewStats).toEqual({
        totalActive: 6,
        totalRemoved: 1,
        averageRating: 4.5,
      });
    });
  });

  describe("getSellerStats", () => {
    it("returns zero values for empty collections", async () => {
      const { service } = createService();

      const stats = await service.getSellerStats(sellerId);

      expect(stats.totalProducts).toBe(0);
      expect(stats.publishedProducts).toBe(0);
      expect(stats.pendingProducts).toBe(0);
      expect(stats.rejectedProducts).toBe(0);
      expect(stats.archivedProducts).toBe(0);
      expect(stats.totalOrders).toBe(0);
      expect(stats.completedOrders).toBe(0);
      expect(stats.salesRevenue).toBe(0);
      expect(stats.reviewStats).toEqual({
        totalActive: 0,
        totalRemoved: 0,
        averageRating: null,
      });
    });

    it("returns aggregated stats for seller", async () => {
      const { service, products, orders, reviews } = createService();

      const sellerObjectId = "507f1f77bcf86cd799439012";
      (products.find as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [
          { _id: sellerObjectId, status: "PUBLISHED" },
          { _id: sellerObjectId, status: "PENDING_REVIEW" },
          { _id: sellerObjectId, status: "REJECTED" },
          { _id: sellerObjectId, status: "ARCHIVED" },
        ]),
      }));
      (orders.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        (pipeline: unknown[]) => {
          const groupStage = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$group" in s &&
              (s as unknown as PipelineStep).$group?._id === "$month",
          );
          if (groupStage) {
            return {
              toArray: vi.fn(async () => [
                { _id: "2026-01", grossSales: 1000 },
                { _id: "2026-02", grossSales: 2000 },
              ]),
            };
          }
          const revenueStep = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$match" in s &&
              (s as unknown as PipelineStep).$match?.paymentStatus === "PAID",
          );
          if (
            revenueStep &&
            typeof revenueStep === "object" &&
            revenueStep !== null &&
            "$match" in revenueStep &&
            (revenueStep as unknown as PipelineStep).$match?.paymentStatus === "PAID"
          ) {
            return {
              toArray: vi.fn(async () => [{ revenue: 3000 }]),
            };
          }
          return {
            toArray: vi.fn(async () => [
              { _id: "COMPLETED", count: 2 },
              { _id: "PENDING_PAYMENT", count: 1 },
            ]),
          };
        },
      );
      (reviews.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [{ _id: "ACTIVE", count: 3, avgRating: 4.0 }]),
      }));

      const stats = await service.getSellerStats(sellerId);

      expect(stats.totalProducts).toBe(4);
      expect(stats.publishedProducts).toBe(1);
      expect(stats.pendingProducts).toBe(1);
      expect(stats.rejectedProducts).toBe(1);
      expect(stats.archivedProducts).toBe(1);
      expect(stats.totalOrders).toBe(3);
      expect(stats.completedOrders).toBe(2);
      expect(stats.salesRevenue).toBe(3000);
      expect(stats.monthlySales).toEqual([
        { month: "2026-01", grossSales: 1000, platformCommission: 100, netEarnings: 900 },
        { month: "2026-02", grossSales: 2000, platformCommission: 200, netEarnings: 1800 },
      ]);
      expect(stats.reviewStats).toEqual({
        totalActive: 3,
        totalRemoved: 0,
        averageRating: 4.0,
      });
    });

    it("computes commission as 10% and net earnings as 90% of gross sales", async () => {
      const { service, products, orders, reviews } = createService();

      (products.find as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [{ _id: sellerId, status: "PUBLISHED" }]),
      }));
      (orders.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        (pipeline: unknown[]) => {
          const groupStage = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$group" in s &&
              (s as unknown as PipelineStep).$group?._id === "$month",
          );
          if (groupStage) {
            return {
              toArray: vi.fn(async () => [{ _id: "2026-03", grossSales: 3333 }]),
            };
          }
          const revenueStep = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$match" in s &&
              (s as unknown as PipelineStep).$match?.paymentStatus === "PAID",
          );
          if (
            revenueStep &&
            typeof revenueStep === "object" &&
            revenueStep !== null &&
            "$match" in revenueStep &&
            (revenueStep as unknown as PipelineStep).$match?.paymentStatus === "PAID"
          ) {
            return { toArray: vi.fn(async () => [{ revenue: 3333 }]) };
          }
          return {
            toArray: vi.fn(async () => [{ _id: "COMPLETED", count: 1 }]),
          };
        },
      );
      (reviews.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => []),
      }));

      const stats = await service.getSellerStats(sellerId);

      const month = stats.monthlySales[0];
      expect(month.grossSales).toBe(3333);
      expect(month.platformCommission).toBe(333.3); // 10%
      expect(month.netEarnings).toBe(2999.7); // 90%
    });

    it("does not include another seller's products in monthly sales", async () => {
      const { service, products, orders, reviews } = createService();

      (products.find as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [{ _id: "507f1f77bcf86cd799439012", status: "PUBLISHED" }]),
      }));
      (orders.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        (pipeline: unknown[]) => {
          const groupStage = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$group" in s &&
              (s as unknown as PipelineStep).$group?._id === "$month",
          );
          if (groupStage) {
            // Only the authenticated seller's product ids should be in the $match.
            const match = (pipeline[1] as unknown as PipelineStep).$match;
            expect(match?.["items.productId"]?.$in).toEqual([sellerId]);
            return { toArray: vi.fn(async () => [{ _id: "2026-01", grossSales: 500 }]) };
          }
          const revenueStep = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$match" in s &&
              (s as unknown as PipelineStep).$match?.paymentStatus === "PAID",
          );
          if (
            revenueStep &&
            typeof revenueStep === "object" &&
            revenueStep !== null &&
            "$match" in revenueStep
          ) {
            return { toArray: vi.fn(async () => [{ revenue: 500 }]) };
          }
          return {
            toArray: vi.fn(async () => [{ _id: "COMPLETED", count: 1 }]),
          };
        },
      );
      (reviews.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => []),
      }));

      const stats = await service.getSellerStats(sellerId);

      expect(stats.monthlySales).toEqual([
        { month: "2026-01", grossSales: 500, platformCommission: 50, netEarnings: 450 },
      ]);
    });

    it("returns empty monthly sales when no eligible orders exist", async () => {
      const { service, products, orders, reviews } = createService();

      (products.find as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [{ _id: sellerId, status: "PUBLISHED" }]),
      }));
      (orders.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        (pipeline: unknown[]) => {
          const groupStage = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$group" in s &&
              (s as unknown as PipelineStep).$group?._id === "$month",
          );
          if (groupStage) {
            return { toArray: vi.fn(async () => []) };
          }
          const revenueStep = pipeline.find(
            (s) =>
              typeof s === "object" &&
              s !== null &&
              "$match" in s &&
              (s as unknown as PipelineStep).$match?.paymentStatus === "PAID",
          );
          if (
            revenueStep &&
            typeof revenueStep === "object" &&
            revenueStep !== null &&
            "$match" in revenueStep
          ) {
            return { toArray: vi.fn(async () => []) };
          }
          return { toArray: vi.fn(async () => []) };
        },
      );
      (reviews.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => []),
      }));

      const stats = await service.getSellerStats(sellerId);

      expect(stats.monthlySales).toEqual([]);
      expect(stats.salesRevenue).toBe(0);
    });

    it("throws for invalid seller ID", async () => {
      const { service } = createService();

      await expect(service.getSellerStats("invalid-id")).rejects.toThrow();
    });
  });

  describe("getBuyerStats", () => {
    it("returns zero values for empty collections", async () => {
      const { service } = createService();

      const stats = await service.getBuyerStats(buyerId);

      expect(stats.totalOrders).toBe(0);
      expect(stats.completedOrders).toBe(0);
      expect(stats.pendingOrders).toBe(0);
      expect(stats.cancelledOrders).toBe(0);
      expect(stats.totalReviews).toBe(0);
    });

    it("returns aggregated stats for buyer", async () => {
      const { service, orders, reviews } = createService();

      (orders.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [
          { _id: "COMPLETED", count: 5 },
          { _id: "PENDING_PAYMENT", count: 2 },
          { _id: "CANCELLED", count: 1 },
        ]),
      }));
      (reviews.aggregate as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => ({
        toArray: vi.fn(async () => [{ count: 4, avgRating: 3.5 }]),
      }));

      const stats = await service.getBuyerStats(buyerId);

      expect(stats.totalOrders).toBe(8);
      expect(stats.completedOrders).toBe(5);
      expect(stats.pendingOrders).toBe(2);
      expect(stats.cancelledOrders).toBe(1);
      expect(stats.totalReviews).toBe(4);
    });

    it("throws for invalid buyer ID", async () => {
      const { service } = createService();

      await expect(service.getBuyerStats("invalid-id")).rejects.toThrow();
    });
  });
});
