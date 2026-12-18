import {
  ACTIVE_SELLER_APPLICATION_STATUSES,
  canEditSellerApplication,
  isSellerApplicationCategory,
  isSellerApplicationStatus,
  type AuthenticatedUser,
  type SellerApplicationCreateData,
  type SellerApplicationStatus,
  type SellerApplicationUpdateData,
  type SellerApplicationView,
} from "@pixelmart/shared";
import {
  MongoServerError,
  ObjectId,
  type Filter,
  type UpdateFilter,
} from "mongodb";

import { ApiError } from "../common/api-error.js";
import { getCollection } from "../db/collections.js";
import { getDatabase } from "../db/client.js";
import type {
  SellerApplicationDocument,
  SellerProfileDocument,
} from "../types/seller-application-documents.js";

const APPLICATION_COLLECTION = "sellerApplications";
const PROFILE_COLLECTION = "sellerProfiles";
const USER_COLLECTION = "user";

export interface ReviewResult {
  application: SellerApplicationView;
  transactionUsed: boolean;
}

export interface SellerApplicationRepository {
  ensureIndexes(): Promise<void>;
  findMine(applicantId: string): Promise<SellerApplicationView | null>;
  findById(id: string): Promise<SellerApplicationView | null>;
  list(status?: SellerApplicationStatus): Promise<SellerApplicationView[]>;
  submit(
    applicant: AuthenticatedUser,
    data: SellerApplicationCreateData,
  ): Promise<SellerApplicationView>;
  update(
    applicantId: string,
    id: string,
    data: SellerApplicationUpdateData,
  ): Promise<SellerApplicationView>;
  approve(id: string, reviewerId: string): Promise<ReviewResult>;
  reject(id: string, reviewerId: string, reason: string): Promise<SellerApplicationView>;
}

function toObjectId(id: string, label: string): ObjectId {
  if (!ObjectId.isValid(id) || new ObjectId(id).toHexString() !== id.toLowerCase()) {
    throw new ApiError(400, "INVALID_ID", `${label} is not a valid MongoDB ObjectId.`);
  }

  return new ObjectId(id);
}

function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

function applicationView(document: SellerApplicationDocument): SellerApplicationView {
  return {
    id: document._id.toHexString(),
    applicantId: document.applicantId.toHexString(),
    applicantName: document.applicantName,
    applicantEmail: document.applicantEmail,
    storeName: document.storeName,
    storeDescription: document.storeDescription,
    category: document.category,
    contactEmail: document.contactEmail,
    contactPhone: document.contactPhone ?? null,
    storeUrl: document.storeUrl ?? null,
    status: document.status,
    rejectionReason: document.rejectionReason ?? null,
    reviewerId: document.reviewerId?.toHexString() ?? null,
    reviewedAt: document.reviewedAt?.toISOString() ?? null,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  };
}

function applicationCollection() {
  return getCollection<SellerApplicationDocument>(APPLICATION_COLLECTION);
}

function profileCollection() {
  return getCollection<SellerProfileDocument>(PROFILE_COLLECTION);
}

function userCollection() {
  return getCollection(USER_COLLECTION);
}

function reviewFields(
  reviewerId: ObjectId,
  status: "approved" | "rejected",
  reason?: string,
): UpdateFilter<SellerApplicationDocument>["$set"] {
  return {
    status,
    reviewerId,
    reviewedAt: new Date(),
    updatedAt: new Date(),
    ...(reason ? { rejectionReason: reason } : {}),
  };
}

function invalidStoredDocument(): never {
  throw new ApiError(500, "INVALID_APPLICATION", "Stored application data is invalid.");
}

function validDocument(
  document: SellerApplicationDocument | null,
): SellerApplicationDocument {
  if (
    !document ||
    !isSellerApplicationStatus(document.status) ||
    !isSellerApplicationCategory(document.category)
  ) {
    invalidStoredDocument();
  }

  return document;
}

export function createSellerApplicationRepository(): SellerApplicationRepository {
  return {
    async ensureIndexes(): Promise<void> {
      await applicationCollection().createIndexes([
        { key: { applicantId: 1 }, name: "applicant_unique", unique: true },
        {
          key: { status: 1, createdAt: -1 },
          name: "status_created_at",
        },
        {
          key: { applicantId: 1, status: 1 },
          name: "applicant_active_unique",
          unique: true,
          partialFilterExpression: {
            status: { $in: [...ACTIVE_SELLER_APPLICATION_STATUSES] },
          },
        },
      ]);

      await profileCollection().createIndexes([
        { key: { userId: 1 }, name: "seller_user_unique", unique: true },
      ]);
    },

    async findMine(applicantId: string): Promise<SellerApplicationView | null> {
      const document = await applicationCollection().findOne({
        applicantId: toObjectId(applicantId, "Applicant ID"),
      });

      return document ? applicationView(validDocument(document)) : null;
    },

    async findById(id: string): Promise<SellerApplicationView | null> {
      const document = await applicationCollection().findOne({
        _id: toObjectId(id, "Application ID"),
      });

      return document ? applicationView(validDocument(document)) : null;
    },

    async list(status?: SellerApplicationStatus): Promise<SellerApplicationView[]> {
      const filter: Filter<SellerApplicationDocument> = status ? { status } : {};
      const documents = await applicationCollection()
        .find(filter)
        .sort({ createdAt: -1 })
        .toArray();

      return documents.map((document) => applicationView(validDocument(document)));
    },

    async submit(
      applicant: AuthenticatedUser,
      data: SellerApplicationCreateData,
    ): Promise<SellerApplicationView> {
      const applicantId = toObjectId(applicant.id, "Applicant ID");
      const now = new Date();
      const document: SellerApplicationDocument = {
        _id: new ObjectId(),
        applicantId,
        applicantName: applicant.name,
        applicantEmail: applicant.email,
        storeName: data.storeName,
        storeDescription: data.storeDescription,
        category: data.category,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone ?? null,
        storeUrl: data.storeUrl ?? null,
        status: "pending",
        rejectionReason: null,
        reviewerId: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await applicationCollection().insertOne(document);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new ApiError(
            409,
            "ACTIVE_APPLICATION_EXISTS",
            "You already have a seller application. Edit the existing application instead.",
          );
        }

        throw error;
      }

      return applicationView(document);
    },

    async update(
      applicantId: string,
      id: string,
      data: SellerApplicationUpdateData,
    ): Promise<SellerApplicationView> {
      const normalizedApplicantId = toObjectId(applicantId, "Applicant ID");
      const applicationId = toObjectId(id, "Application ID");
      const editableStatuses: SellerApplicationStatus[] = ["pending", "rejected"];
      const existing = validDocument(
        await applicationCollection().findOne({
          _id: applicationId,
          applicantId: normalizedApplicantId,
        }),
      );

      if (!canEditSellerApplication(existing.status)) {
        throw new ApiError(
          409,
          "APPLICATION_NOT_EDITABLE",
          "This application can no longer be edited.",
        );
      }

      try {
        const document = await applicationCollection().findOneAndUpdate(
          {
            _id: applicationId,
            applicantId: normalizedApplicantId,
            status: { $in: editableStatuses },
          },
          {
            $set: {
              storeName: data.storeName,
              storeDescription: data.storeDescription,
              category: data.category,
              contactEmail: data.contactEmail,
              contactPhone: data.contactPhone ?? null,
              storeUrl: data.storeUrl ?? null,
              status: "pending",
              updatedAt: new Date(),
            },
            $unset: {
              rejectionReason: "",
              reviewerId: "",
              reviewedAt: "",
            },
          },
          { returnDocument: "after" },
        );

        return applicationView(validDocument(document));
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new ApiError(
            409,
            "ACTIVE_APPLICATION_EXISTS",
            "Another active application already exists for this account.",
          );
        }

        throw error;
      }
    },

    async approve(id: string, reviewerId: string): Promise<ReviewResult> {
      return reviewApplication(id, reviewerId, "approved", undefined, true);
    },

    async reject(id: string, reviewerId: string, reason: string): Promise<SellerApplicationView> {
      return (
        await reviewApplication(id, reviewerId, "rejected", reason, false)
      ).application;
    },
  };
}

interface ReviewApplicationInput {
  application: SellerApplicationView;
  transactionUsed: boolean;
}

async function reviewApplication(
  id: string,
  reviewerId: string,
  decision: "approved" | "rejected",
  reason: string | undefined,
  grantSellerRole: boolean,
): Promise<ReviewApplicationInput> {
  const applicationId = toObjectId(id, "Application ID");
  const reviewerObjectId = toObjectId(reviewerId, "Reviewer ID");
  const applications = applicationCollection();

  const existing = validDocument(await applications.findOne({ _id: applicationId }));
  if (existing.status !== "pending") {
    throw new ApiError(409, "APPLICATION_ALREADY_REVIEWED", "This application was already reviewed.");
  }

  if (existing.applicantId.equals(reviewerObjectId)) {
    throw new ApiError(403, "SELF_REVIEW_FORBIDDEN", "You cannot review your own application.");
  }

  const update: UpdateFilter<SellerApplicationDocument> = {
    $set: reviewFields(reviewerObjectId, decision, reason),
  };

  if (!grantSellerRole) {
    const document = await applications.findOneAndUpdate(
      { _id: applicationId, status: "pending" },
      update,
      { returnDocument: "after" },
    );

    if (!document) {
      throw new ApiError(409, "APPLICATION_ALREADY_REVIEWED", "This application was already reviewed.");
    }

    return { application: applicationView(validDocument(document)), transactionUsed: false };
  }

  const session = getDatabase().client.startSession();
  try {
    let reviewed: SellerApplicationDocument | null = null;

    await session.withTransaction(async () => {
      reviewed = await applications.findOneAndUpdate(
        { _id: applicationId, status: "pending" },
        update,
        { returnDocument: "after", session },
      );

      if (!reviewed) {
        throw new ApiError(409, "APPLICATION_ALREADY_REVIEWED", "This application was already reviewed.");
      }

      const userResult = await userCollection().updateOne(
        { _id: existing.applicantId, role: { $ne: "seller" } },
        { $set: { role: "seller" } },
        { session },
      );

      if (userResult.matchedCount === 0) {
        throw new ApiError(404, "APPLICANT_NOT_FOUND", "The applicant account no longer exists.");
      }

      const now = new Date();
      const profileUpdate: UpdateFilter<SellerProfileDocument> = {
        $set: {
          storeName: existing.storeName,
          storeDescription: existing.storeDescription,
          category: existing.category,
          contactEmail: existing.contactEmail,
          contactPhone: existing.contactPhone ?? null,
          storeUrl: existing.storeUrl ?? null,
          applicationId,
          updatedAt: now,
        },
        $setOnInsert: {
          _id: new ObjectId(),
          userId: existing.applicantId,
          createdAt: now,
        },
      };

      await profileCollection().updateOne(
        { userId: existing.applicantId },
        profileUpdate,
        { upsert: true, session },
      );
    });

    return {
      application: applicationView(validDocument(reviewed)),
      transactionUsed: true,
    };
  } catch (error) {
    if (!isTransactionUnsupported(error)) {
      throw error;
    }

    const reviewed = await applications.findOneAndUpdate(
      { _id: applicationId, status: "pending" },
      update,
      { returnDocument: "after" },
    );

    if (!reviewed) {
      throw new ApiError(409, "APPLICATION_ALREADY_REVIEWED", "This application was already reviewed.");
    }

    try {
      const userResult = await userCollection().updateOne(
        { _id: existing.applicantId, role: { $ne: "seller" } },
        { $set: { role: "seller" } },
      );

      if (userResult.matchedCount === 0) {
        throw new ApiError(404, "APPLICANT_NOT_FOUND", "The applicant account no longer exists.");
      }

      const now = new Date();
      await profileCollection().updateOne(
        { userId: existing.applicantId },
        {
          $set: {
            storeName: existing.storeName,
            storeDescription: existing.storeDescription,
            category: existing.category,
            contactEmail: existing.contactEmail,
            contactPhone: existing.contactPhone ?? null,
            storeUrl: existing.storeUrl ?? null,
            applicationId,
            updatedAt: now,
          },
          $setOnInsert: {
            _id: new ObjectId(),
            userId: existing.applicantId,
            createdAt: now,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      await applications.updateOne(
        { _id: applicationId, status: "approved" },
        {
          $set: { status: "pending", updatedAt: new Date() },
          $unset: { reviewerId: "", reviewedAt: "" },
        },
      );

      throw error;
    }

    return { application: applicationView(validDocument(reviewed)), transactionUsed: false };
  } finally {
    await session.endSession();
  }
}

function isTransactionUnsupported(error: unknown): boolean {
  if (!(error instanceof MongoServerError)) {
    return false;
  }

  return error.code === 20 || /transaction/i.test(error.message) && /not supported|replica set|mongos/i.test(error.message);
}

export const sellerApplicationRepository = createSellerApplicationRepository();
