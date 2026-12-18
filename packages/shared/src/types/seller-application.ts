import type {
  SellerApplicationCategory,
  SellerApplicationStatus,
} from "../constants/seller-application.js";

export interface SellerApplicationView {
  id: string;
  applicantId: string;
  applicantName: string;
  applicantEmail: string;
  storeName: string;
  storeDescription: string;
  category: SellerApplicationCategory;
  contactEmail: string;
  contactPhone?: string | null;
  storeUrl?: string | null;
  status: SellerApplicationStatus;
  rejectionReason?: string | null;
  reviewerId?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SellerApplicationSummary {
  id: string;
  applicantId: string;
  applicantName: string;
  applicantEmail: string;
  storeName: string;
  category: SellerApplicationCategory;
  status: SellerApplicationStatus;
  createdAt: string;
  updatedAt: string;
}
