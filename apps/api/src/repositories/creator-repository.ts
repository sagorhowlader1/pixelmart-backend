import type { PublicCreator } from "@pixelmart/shared";
import type { Collection, Document } from "mongodb";

import { getCollection } from "../db/collections.js";

const USER_COLLECTION = "user";
const PRODUCT_COLLECTION = "products";

const CREATORS_DEFAULT_LIMIT = 6;
const CREATORS_MAX_LIMIT = 6;

export interface CreatorRepositoryDependencies {
  users?: () => Collection<Document>;
}

export interface CreatorRepository {
  ensureIndexes(): Promise<void>;
  listFeatured(limit?: number): Promise<PublicCreator[]>;
}

export function createCreatorRepository(
  dependencies: CreatorRepositoryDependencies = {},
): CreatorRepository {
  const users = dependencies.users ?? (() => getCollection<Document>(USER_COLLECTION));

  return {
    async ensureIndexes(): Promise<void> {
      // No additional index is required: the aggregation filters by `role` and joins
      // products by `sellerId`/`status`, which the existing seller/status indexes cover.
      await Promise.resolve();
    },

    async listFeatured(limit: number = CREATORS_DEFAULT_LIMIT): Promise<PublicCreator[]> {
      const bounded = Math.min(Math.max(1, limit), CREATORS_MAX_LIMIT);

      return users()
        .aggregate<PublicCreator>([
          // Only sellers.
          { $match: { role: "seller" } },
          // Count each seller's published products in a single bulk aggregation
          // (no per-seller count queries).
          {
            $lookup: {
              from: PRODUCT_COLLECTION,
              let: { sellerId: "$_id" },
              pipeline: [
                { $match: { $expr: { $eq: ["$sellerId", "$$sellerId"] }, status: "PUBLISHED" } },
                { $count: "publishedProductCount" },
              ],
              as: "publishedProducts",
            },
          },
          {
            $addFields: {
              publishedProductCount: {
                $ifNull: [{ $arrayElemAt: ["$publishedProducts.publishedProductCount", 0] }, 0],
              },
            },
          },
          // Exclude sellers with zero published products.
          { $match: { publishedProductCount: { $gt: 0 } } },
          // Highest count first; deterministic secondary sort by stable _id for ties.
          { $sort: { publishedProductCount: -1, _id: 1 } },
          { $limit: bounded },
          // Project only the public DTO fields (no email / internal profile data).
          {
            $project: {
              _id: 0,
              id: "$_id.toString()",
              displayName: "$name",
              profileImage: { $ifNull: ["$image", null] },
              publishedProductCount: 1,
            },
          },
        ])
        .toArray();
    },
  };
}

export const creatorRepository = createCreatorRepository();