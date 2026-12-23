import type { ReviewStatus } from "../constants/review.js";
import type { PublicProductSummary } from "./product.js";

/** A seller's single response to a review, as returned to clients (no author identity). */
export interface SellerReplyView {
  text: string;
  createdAt: string;
  updatedAt: string;
}

/** Internal seller reply (includes the server-derived author for authorization). */
export interface SellerReply {
  authorId: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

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
  /** Seller response for ACTIVE reviews; null/omitted for REMOVED reviews. */
  sellerReply?: SellerReplyView | null;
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
