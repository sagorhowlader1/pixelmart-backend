import { ObjectId, type Collection, type Document } from "mongodb";

import type { AdminStats, BuyerStats, ReviewStats, SellerStats } from "@pixelmart/shared";

import { getCollection } from "../db/collections.js";

const USER_COLLECTION = "user";
const SELLER_APPLICATION_COLLECTION = "sellerApplications";
const PRODUCT_COLLECTION = "products";
const ORDER_COLLECTION = "orders";
const PAYMENT_COLLECTION = "payments";
const REVIEW_COLLECTION = "reviews";

export interface DashboardStatsServiceDependencies {
  users: () => Collection<Document>;
  sellerApplications: () => Collection<Document>;
  products: () => Collection<Document>;
  orders: () => Collection<Document>;
  payments: () => Collection<Document>;
  reviews: () => Collection<Document>;
}

export interface DashboardStatsService {
  getAdminStats(): Promise<AdminStats>;
  getSellerStats(sellerId: string): Promise<SellerStats>;
  getBuyerStats(buyerId: string): Promise<BuyerStats>;
}

function toObjectId(value: string, label: string): ObjectId {
  if (!ObjectId.isValid(value) || new ObjectId(value).toHexString() !== value.toLowerCase()) {
    throw new Error(`${label} is not a valid MongoDB ObjectId.`);
  }
  return new ObjectId(value);
}

function roundAverage(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

export function createDashboardStatsService(
  dependencies: Partial<DashboardStatsServiceDependencies> = {},
): DashboardStatsService {
  const {
    users = () => getCollection<Document>(USER_COLLECTION),
    sellerApplications = () => getCollection<Document>(SELLER_APPLICATION_COLLECTION),
    products = () => getCollection<Document>(PRODUCT_COLLECTION),
    orders = () => getCollection<Document>(ORDER_COLLECTION),
    payments = () => getCollection<Document>(PAYMENT_COLLECTION),
    reviews = () => getCollection<Document>(REVIEW_COLLECTION),
  } = dependencies;

  async function computeReviewStats(sellerId: ObjectId | null): Promise<ReviewStats> {
    const match: Document = sellerId ? { sellerId } : {};
    const result = await reviews()
      .aggregate<{
        _id: string;
        count: number;
        avgRating: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            avgRating: { $avg: "$rating" },
          },
        },
      ])
      .toArray();

    let totalActive = 0;
    let totalRemoved = 0;
    let totalRatingSum = 0;
    let totalRatingCount = 0;

    for (const row of result) {
      if (row._id === "ACTIVE") {
        totalActive = row.count;
        totalRatingSum += row.avgRating * row.count;
        totalRatingCount += row.count;
      } else if (row._id === "REMOVED") {
        totalRemoved = row.count;
      }
    }

    return {
      totalActive,
      totalRemoved,
      averageRating: totalRatingCount > 0 ? roundAverage(totalRatingSum / totalRatingCount) : null,
    };
  }

  async function getAdminStats(): Promise<AdminStats> {
    const [totalUsers, totalSellers, pendingSellerApplications] = await Promise.all([
      users().countDocuments({}),
      users().countDocuments({ role: "seller" }),
      sellerApplications().countDocuments({ status: "pending" }),
    ]);

    const productsByStatusRaw = await products()
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();

    const ordersByStatusRaw = await orders()
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();

    const revenueRaw = await payments()
      .aggregate<{ _id: null; total: number }>([
        { $match: { status: "SUCCESS" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
        { $project: { _id: 0, total: 1 } },
      ])
      .toArray();

    const reviewStats = await computeReviewStats(null);

    return {
      totalUsers,
      totalSellers,
      pendingSellerApplications,
      productsByStatus: productsByStatusRaw.map((row) => ({
        status: row._id,
        count: row.count,
      })),
      ordersByStatus: ordersByStatusRaw.map((row) => ({
        status: row._id,
        count: row.count,
      })),
      totalRevenue: revenueRaw.length > 0 ? revenueRaw[0].total : 0,
      reviewStats,
    };
  }

  async function getSellerStats(sellerId: string): Promise<SellerStats> {
    const sellerObjectId = toObjectId(sellerId, "Seller ID");

    const sellerProducts = await products()
      .find<Document>({ sellerId: sellerObjectId }, { projection: { _id: 1, status: 1 } })
      .toArray();

    const sellerProductIds = sellerProducts.map((doc) => doc._id);

    let totalProducts = 0;
    let publishedProducts = 0;
    let pendingProducts = 0;
    let rejectedProducts = 0;
    let archivedProducts = 0;

    for (const product of sellerProducts) {
      totalProducts += 1;
      switch (product.status) {
        case "PUBLISHED":
          publishedProducts += 1;
          break;
        case "PENDING_REVIEW":
          pendingProducts += 1;
          break;
        case "REJECTED":
          rejectedProducts += 1;
          break;
        case "ARCHIVED":
          archivedProducts += 1;
          break;
      }
    }

    const orderStatsRaw = await orders()
      .aggregate<{ _id: string; count: number }>([
        { $unwind: "$items" },
        {
          $match: {
            "items.productId": { $in: sellerProductIds },
            orderStatus: { $in: ["PENDING_PAYMENT", "COMPLETED", "CANCELLED"] },
          },
        },
        { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
      ])
      .toArray();

    let totalOrders = 0;
    let completedOrders = 0;

    for (const row of orderStatsRaw) {
      totalOrders += row.count;
      if (row._id === "COMPLETED") {
        completedOrders = row.count;
      }
    }

    const revenueRaw = await orders()
      .aggregate<{ _id: null; revenue: number }>([
        { $unwind: "$items" },
        {
          $match: {
            "items.productId": { $in: sellerProductIds },
            paymentStatus: "PAID",
            orderStatus: "COMPLETED",
          },
        },
        { $group: { _id: null, revenue: { $sum: "$items.lineTotal" } } },
        { $project: { _id: 0, revenue: 1 } },
      ])
      .toArray();

    const monthlyRaw = await orders()
      .aggregate<{ _id: string; grossSales: number }>([
        { $unwind: "$items" },
        {
          $match: {
            "items.productId": { $in: sellerProductIds },
            paymentStatus: "PAID",
            orderStatus: "COMPLETED",
          },
        },
        {
          $addFields: {
            month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          },
        },
        { $group: { _id: "$month", grossSales: { $sum: "$items.lineTotal" } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();

    const reviewStats = await computeReviewStats(sellerObjectId);

    return {
      totalProducts,
      publishedProducts,
      pendingProducts,
      rejectedProducts,
      archivedProducts,
      totalOrders,
      completedOrders,
      salesRevenue: revenueRaw.length > 0 ? revenueRaw[0].revenue : 0,
      monthlySales: monthlyRaw.map((row) => {
        const grossSales = roundAverage(row.grossSales) ?? 0;
        const platformCommission = roundAverage(grossSales * 0.1) ?? 0;
        return {
          month: row._id,
          grossSales,
          platformCommission,
          netEarnings: roundAverage(grossSales * 0.9) ?? 0,
        };
      }),
      reviewStats,
    };
  }

  async function getBuyerStats(buyerId: string): Promise<BuyerStats> {
    const buyerObjectId = toObjectId(buyerId, "Buyer ID");

    const orderStatsRaw = await orders()
      .aggregate<{ _id: string; count: number }>([
        { $match: { buyerId: buyerObjectId } },
        { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
      ])
      .toArray();

    let totalOrders = 0;
    let completedOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;

    for (const row of orderStatsRaw) {
      totalOrders += row.count;
      switch (row._id) {
        case "COMPLETED":
          completedOrders = row.count;
          break;
        case "PENDING_PAYMENT":
          pendingOrders = row.count;
          break;
        case "CANCELLED":
          cancelledOrders = row.count;
          break;
      }
    }

    const reviewStatsRaw = await reviews()
      .aggregate<{ count: number; avgRating: number }>([
        { $match: { buyerId: buyerObjectId } },
        { $group: { _id: null, count: { $sum: 1 }, avgRating: { $avg: "$rating" } } },
        { $project: { _id: 0, count: 1, avgRating: 1 } },
      ])
      .toArray();

    return {
      totalOrders,
      completedOrders,
      pendingOrders,
      cancelledOrders,
      totalReviews: reviewStatsRaw.length > 0 ? reviewStatsRaw[0].count : 0,
    };
  }

  return {
    getAdminStats,
    getSellerStats,
    getBuyerStats,
  };
}
