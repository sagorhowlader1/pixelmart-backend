import { ObjectId, type Collection, type Document, type Filter } from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import type { AdminUserListResult, AdminUserSummary } from "@pixelmart/shared";

const USER_COLLECTION = "user";

export interface AdminUserRepositoryDependencies {
  users?: () => Collection<Document>;
}

export interface AdminUserRepository {
  list(options: {
    page: number;
    pageSize: number;
    search?: string;
  }): Promise<AdminUserListResult>;
  changeRole(id: string, role: string): Promise<AdminUserSummary | null>;
  setBlocked(id: string, blocked: boolean): Promise<AdminUserSummary | null>;
  countAdmins(): Promise<number>;
}

function toObjectId(id: string): ObjectId {
  if (!ObjectId.isValid(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", "User ID is not a valid MongoDB ObjectId.");
  }

  return new ObjectId(id);
}

interface UserDocument extends Document {
  name?: unknown;
  email?: unknown;
  role?: unknown;
  blocked?: unknown;
  createdAt?: unknown;
}

function toAdminUserSummary(document: UserDocument): AdminUserSummary | null {
  if (
    !document ||
    !("_id" in document) ||
    typeof document.name !== "string" ||
    typeof document.email !== "string"
  ) {
    return null;
  }

  const role = document.role;
  if (role !== "admin" && role !== "seller" && role !== "buyer") {
    return null;
  }

  const createdAt =
    document.createdAt instanceof Date ? document.createdAt.toISOString() : null;

  return {
    id: document._id.toHexString(),
    name: document.name,
    email: document.email,
    role,
    blocked: document.blocked === true,
    createdAt,
  };
}

export function createAdminUserRepository(
  dependencies: AdminUserRepositoryDependencies = {},
): AdminUserRepository {
  const getUsers: () => Collection<Document> =
    dependencies.users ?? (() => getCollection<UserDocument>(USER_COLLECTION));

  function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  return {
    async list({ page, pageSize, search }): Promise<AdminUserListResult> {
      const filter: Filter<UserDocument> = {};

      const trimmedSearch = search?.trim();
      if (trimmedSearch) {
        const pattern = new RegExp(escapeRegExp(trimmedSearch), "i");
        filter.$or = [{ name: pattern }, { email: pattern }];
      }

      const [documents, total] = await Promise.all([
        getUsers()
          .find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .toArray(),
        getUsers().countDocuments(filter),
      ]);

      const users: AdminUserSummary[] = [];
      for (const document of documents) {
        const summary = toAdminUserSummary(document as UserDocument);
        if (summary) {
          users.push(summary);
        }
      }

      const totalPages = Math.ceil(total / pageSize);

      return {
        users,
        pagination: {
          page,
          pageSize,
          total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1,
        },
      };
    },

    async changeRole(id: string, role: string): Promise<AdminUserSummary | null> {
      if (role !== "admin" && role !== "seller" && role !== "buyer") {
        throw new ApiError(400, "VALIDATION_ERROR", "Invalid user role.");
      }

      const document = await getUsers().findOneAndUpdate(
        { _id: toObjectId(id) },
        { $set: { role } },
        { returnDocument: "after" },
      );

      return document ? toAdminUserSummary(document as UserDocument) : null;
    },

    async setBlocked(id: string, blocked: boolean): Promise<AdminUserSummary | null> {
      const document = await getUsers().findOneAndUpdate(
        { _id: toObjectId(id) },
        { $set: { blocked } },
        { returnDocument: "after" },
      );

      return document ? toAdminUserSummary(document as UserDocument) : null;
    },

    async countAdmins(): Promise<number> {
      return getUsers().countDocuments({ role: "admin" });
    },
  };
}