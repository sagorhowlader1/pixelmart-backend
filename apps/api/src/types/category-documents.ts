import type { Document, ObjectId } from "mongodb";

export interface CategoryDocument extends Document {
  _id: ObjectId;
  name: string;
  nameKey: string;
  slug: string;
  description: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Minimal product shape needed to enforce category reference integrity. */
export interface ProductCategoryDocument extends Document {
  _id: ObjectId;
  categoryId?: ObjectId | string | null;
  category?: string | null;
  categorySlug?: string | null;
  categoryName?: string | null;
}
