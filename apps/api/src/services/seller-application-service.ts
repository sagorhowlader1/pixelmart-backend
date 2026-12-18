import {
  ACTIVE_SELLER_APPLICATION_STATUSES,
  canEditSellerApplication,
  type AuthenticatedUser,
  type SellerApplicationCreateData,
  type SellerApplicationStatus,
  type SellerApplicationUpdateData,
  type SellerApplicationView,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type {
  ReviewResult,
  SellerApplicationRepository,
} from "../repositories/seller-application-repository.js";

export interface SellerApplicationService {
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

export interface SellerApplicationServiceDependencies {
  repository: SellerApplicationRepository;
}

export function createSellerApplicationService(
  dependencies: SellerApplicationServiceDependencies,
): SellerApplicationService {
  const repository = dependencies.repository;

  async function findOwnedApplication(applicantId: string, id: string): Promise<SellerApplicationView> {
    const application = await repository.findById(id);

    if (!application || application.applicantId !== applicantId) {
      throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    }

    return application;
  }

  return {
    ensureIndexes: () => repository.ensureIndexes(),
    findMine: (applicantId) => repository.findMine(applicantId),
    findById: (id) => repository.findById(id),
    list: (status) => repository.list(status),

    async submit(applicant, data) {
      if (applicant.role !== "buyer") {
        throw new ApiError(403, "FORBIDDEN", "Only Buyer accounts can submit applications.");
      }

      const existing = await repository.findMine(applicant.id);
      if (existing && ACTIVE_SELLER_APPLICATION_STATUSES.includes(existing.status)) {
        throw new ApiError(
          409,
          "ACTIVE_APPLICATION_EXISTS",
          "You already have an active seller application.",
        );
      }

      return repository.submit(applicant, data);
    },

    async update(applicantId, id, data) {
      const application = await findOwnedApplication(applicantId, id);

      if (!canEditSellerApplication(application.status)) {
        throw new ApiError(
          409,
          "APPLICATION_NOT_EDITABLE",
          "This application can no longer be edited.",
        );
      }

      return repository.update(applicantId, id, data);
    },

    async approve(id, reviewerId) {
      const application = await repository.findById(id);

      if (!application) {
        throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
      }

      if (application.status !== "pending") {
        throw new ApiError(409, "APPLICATION_ALREADY_REVIEWED", "This application was already reviewed.");
      }

      if (application.applicantId === reviewerId) {
        throw new ApiError(403, "SELF_REVIEW_FORBIDDEN", "You cannot review your own application.");
      }

      return repository.approve(id, reviewerId);
    },

    async reject(id, reviewerId, reason) {
      const application = await repository.findById(id);

      if (!application) {
        throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
      }

      if (application.status !== "pending") {
        throw new ApiError(409, "APPLICATION_ALREADY_REVIEWED", "This application was already reviewed.");
      }

      if (application.applicantId === reviewerId) {
        throw new ApiError(403, "SELF_REVIEW_FORBIDDEN", "You cannot review your own application.");
      }

      if (reason.trim().length < 10) {
        throw new ApiError(400, "VALIDATION_ERROR", "A rejection reason is required.");
      }

      return repository.reject(id, reviewerId, reason);
    },
  };
}
