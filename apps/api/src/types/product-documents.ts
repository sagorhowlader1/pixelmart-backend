import type { Document, ObjectId } from "mongodb";

import type {
  ProductDigitalFileMetadata,
  ProductImageMetadata,
  ProductStatus,
} from "@pixelmart/shared";

export interface ProductDocument extends Document {
  _id: ObjectId;
  sellerId: ObjectId;
  categoryId: ObjectId;
  name: string;
  slug: string;
  shortDescription: string;
  fullDescription: string;
  thumbnail: ProductImageMetadata;
  previewImages: ProductImageMetadata[];
  /** Private file metadata only; never a public URL or binary payload. */
  digitalFile: ProductDigitalFileMetadata;
  regularPrice: number;
  discountPrice?: number | null;
  tags: string[];
  fileType: string;
  fileSize: number;
  status: ProductStatus;
  rejectionReason?: string | null;
  reviewedBy?: ObjectId | null;
  reviewedAt?: Date | null;
  /** Populated by aggregation lookups (e.g. public listings) with the seller's display name. */
  sellerName?: string;
  createdAt: Date;
  updatedAt: Date;
}
