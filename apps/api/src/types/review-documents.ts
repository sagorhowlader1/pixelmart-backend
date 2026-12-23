import type { ReviewStatus } from "@pixelmart/shared";
import type { Document, ObjectId } from "mongodb";

/** Stored seller reply. At most one per review; retained when the review is removed. */
export interface ReviewReplyDocument {
  authorId: ObjectId;
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Stored review document. Moderation fields are retained after soft removal. */
export interface ReviewDocument extends Document {
  _id: ObjectId;
  buyerId: ObjectId;
  productId: ObjectId;
  sellerId: ObjectId;
  rating: number;
  comment: string;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt: Date;
  moderationReason?: string | null;
  moderatedBy?: ObjectId | null;
  moderatedAt?: Date | null;
  sellerReply?: ReviewReplyDocument | null;
}
