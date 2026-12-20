import type { Document, ObjectId } from "mongodb";

export interface CartItemDocument extends Document {
  _id: ObjectId;
  buyerId: ObjectId;
  productId: ObjectId;
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}
