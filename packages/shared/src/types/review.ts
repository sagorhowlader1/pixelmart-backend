import type { ReviewStatus } from "../constants/review.js";

/** Public review view; Buyer identity is represented only by a display-safe name. */
export interface ReviewView {
  id: string;
  productId: string;
  buyerName: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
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
