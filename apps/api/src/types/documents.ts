import type { ObjectId } from "mongodb";

export interface TimestampedDocument {
  _id: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
