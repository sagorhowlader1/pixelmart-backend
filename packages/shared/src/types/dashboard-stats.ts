/** Review aggregation used by admin and seller dashboard statistics. */
export interface ReviewStats {
  totalActive: number;
  totalRemoved: number;
  averageRating: number | null;
}

/** A single status-to-count bucket (e.g. product or order status distribution). */
export interface StatusCount {
  status: string;
  count: number;
}

/** One calendar month of eligible (PAID + COMPLETED) sales for a seller's products. */
export interface MonthlySales {
  /** Calendar month in `YYYY-MM` (UTC) form. */
  month: string;
  /** Gross sales: sum of the seller's item line totals for the month. */
  grossSales: number;
  /** Platform commission: 10% of gross sales. */
  platformCommission: number;
  /** Seller net earnings: 90% of gross sales. */
  netEarnings: number;
}

export interface AdminStats {
  totalUsers: number;
  totalSellers: number;
  pendingSellerApplications: number;
  productsByStatus: StatusCount[];
  ordersByStatus: StatusCount[];
  totalRevenue: number;
  reviewStats: ReviewStats;
}

export interface SellerStats {
  totalProducts: number;
  publishedProducts: number;
  pendingProducts: number;
  rejectedProducts: number;
  archivedProducts: number;
  totalOrders: number;
  completedOrders: number;
  salesRevenue: number;
  /** Per-calendar-month eligible sales with commission and net earnings (ascending by month). */
  monthlySales: MonthlySales[];
  reviewStats: ReviewStats;
}

export interface BuyerStats {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  totalReviews: number;
}
