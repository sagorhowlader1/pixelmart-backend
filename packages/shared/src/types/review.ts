import type { ReviewStatus } from "../constants/review.js";
import type { PublicProductSummary } from "./product.js";

/** Public review view; Buyer identity is represented only by a display-safe name. */
export interface ReviewView {
  id: string;
  productId: string;
  /** Database-resolved public display name; null when the user is unavailable. */
  buyerName: string | null;
  /** Database-resolved product name; null when the product is unavailable. */
  productName: string | null;
  rating: number;
  comment: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewAdminView extends ReviewView {
  moderationReason: string | null;
  moderatedAt: string | null;
}

export interface ReviewListData {
  reviews: ReviewView[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  averageRating: number | null;
}

export interface ReviewData {
  review: ReviewView;
}

/** Public review paired with safe product details for homepage review cards. */
export interface RecentReviewView extends ReviewView {
  product: PublicProductSummary;
}

export interface RecentReviewListData {
  reviews: RecentReviewView[];
  limit: number;
}
