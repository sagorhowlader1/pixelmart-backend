import type { Document, ObjectId } from "mongodb";

import type {
  SellerApplicationCategory,
  SellerApplicationStatus,
} from "@pixelmart/shared";

export interface SellerApplicationDocument extends Document {
  _id: ObjectId;
  applicantId: ObjectId;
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
  reviewerId?: ObjectId | null;
  reviewedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SellerProfileDocument extends Document {
  _id: ObjectId;
  userId: ObjectId;
  storeName: string;
  storeDescription: string;
  category: SellerApplicationCategory;
  contactEmail: string;
  contactPhone?: string | null;
  storeUrl?: string | null;
  applicationId: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
