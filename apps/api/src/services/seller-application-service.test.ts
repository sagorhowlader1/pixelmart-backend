import {
  type AuthenticatedUser,
  type SellerApplicationCreateData,
  type SellerApplicationStatus,
  type SellerApplicationUpdateData,
  type SellerApplicationView,
} from "@pixelmart/shared";
import { describe, expect, it } from "vitest";

import { ApiError } from "../common/api-error.js";
import type {
  ReviewResult,
  SellerApplicationRepository,
} from "../repositories/seller-application-repository.js";
import { createSellerApplicationService } from "./seller-application-service.js";

const buyer: AuthenticatedUser = {
  id: "buyer-1",
  name: "Ava Maker",
  email: "ava@example.com",
  role: "buyer",
  blocked: false,
};

const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "admin",
  blocked: false,
};

const createData: SellerApplicationCreateData = {
  storeName: "Ava Studio",
  storeDescription: "Curated design assets and templates for independent creators.",
  category: "design",
  contactEmail: "ava@example.com",
};

function makeApplication(overrides: Partial<SellerApplicationView> = {}): SellerApplicationView {
  return {
    id: "app-1",
    applicantId: buyer.id,
    applicantName: buyer.name,
    applicantEmail: buyer.email,
    storeName: "Ava Studio",
    storeDescription: createData.storeDescription,
    category: "design",
    contactEmail: "ava@example.com",
    contactPhone: null,
    storeUrl: null,
    status: "pending",
    rejectionReason: null,
    reviewerId: null,
    reviewedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

class FakeRepository implements SellerApplicationRepository {
  public applications = new Map<string, SellerApplicationView>();
  public roles = new Map<string, string>();
  public profiles = new Map<string, SellerApplicationView>();
  public approveCalls: string[] = [];
  public rejectCalls: { id: string; reviewerId: string; reason: string }[] = [];

  seed(application: SellerApplicationView): void {
    this.applications.set(application.id, application);
    this.roles.set(application.applicantId, "buyer");
  }

  async ensureIndexes(): Promise<void> {}

  async findMine(applicantId: string): Promise<SellerApplicationView | null> {
    return [...this.applications.values()].find((item) => item.applicantId === applicantId) ?? null;
  }

  async findById(id: string): Promise<SellerApplicationView | null> {
    return this.applications.get(id) ?? null;
  }

  async list(status?: SellerApplicationStatus): Promise<SellerApplicationView[]> {
    const items = [...this.applications.values()];
    return status ? items.filter((item) => item.status === status) : items;
  }

  async submit(
    applicant: AuthenticatedUser,
    data: SellerApplicationCreateData,
  ): Promise<SellerApplicationView> {
    const application = makeApplication({
      id: `app-${this.applications.size + 1}`,
      applicantId: applicant.id,
      applicantName: applicant.name,
      applicantEmail: applicant.email,
      ...data,
    });

    this.applications.set(application.id, application);
    return application;
  }

  async update(
    _applicantId: string,
    id: string,
    data: SellerApplicationUpdateData,
  ): Promise<SellerApplicationView> {
    const existing = this.applications.get(id);
    if (!existing) {
      throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    }

    const updated: SellerApplicationView = {
      ...existing,
      ...data,
      status: "pending",
      rejectionReason: null,
      reviewerId: null,
      reviewedAt: null,
    };
    this.applications.set(id, updated);
    return updated;
  }

  async approve(id: string, reviewerId: string): Promise<ReviewResult> {
    const existing = this.applications.get(id);
    if (!existing) {
      throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    }

    this.approveCalls.push(`${id}:${reviewerId}`);
    const approved: SellerApplicationView = {
      ...existing,
      status: "approved",
      reviewerId,
      reviewedAt: "2026-01-02T00:00:00.000Z",
    };
    this.applications.set(id, approved);
    this.roles.set(existing.applicantId, "seller");
    this.profiles.set(existing.applicantId, approved);
    return { application: approved, transactionUsed: true };
  }

  async reject(id: string, reviewerId: string, reason: string): Promise<SellerApplicationView> {
    const existing = this.applications.get(id);
    if (!existing) {
      throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    }

    this.rejectCalls.push({ id, reviewerId, reason });
    const rejected: SellerApplicationView = {
      ...existing,
      status: "rejected",
      rejectionReason: reason,
      reviewerId,
      reviewedAt: "2026-01-02T00:00:00.000Z",
    };
    this.applications.set(id, rejected);
    return rejected;
  }
}

describe("seller application service", () => {
  it("allows a buyer to submit an application", async () => {
    const repository = new FakeRepository();
    const service = createSellerApplicationService({ repository });

    const application = await service.submit(buyer, createData);

    expect(application.status).toBe("pending");
    expect(application.applicantId).toBe(buyer.id);
  });

  it("rejects duplicate active applications", async () => {
    const repository = new FakeRepository();
    repository.seed(makeApplication({ status: "pending" }));
    const service = createSellerApplicationService({ repository });

    await expect(service.submit(buyer, createData)).rejects.toMatchObject({
      code: "ACTIVE_APPLICATION_EXISTS",
    });
  });

  it("enforces application editing rules", async () => {
    const repository = new FakeRepository();
    repository.seed(makeApplication());
    const service = createSellerApplicationService({ repository });

    const updated = await service.update(buyer.id, "app-1", createData);
    expect(updated.status).toBe("pending");

    repository.seed(makeApplication({ status: "approved" }));
    await expect(service.update(buyer.id, "app-1", createData)).rejects.toMatchObject({
      code: "APPLICATION_NOT_EDITABLE",
    });

    await expect(service.update(admin.id, "app-1", createData)).rejects.toMatchObject({
      code: "APPLICATION_NOT_FOUND",
    });
  });

  it("approves an application and grants the seller role with a profile", async () => {
    const repository = new FakeRepository();
    repository.seed(makeApplication());
    const service = createSellerApplicationService({ repository });

    const result = await service.approve("app-1", admin.id);

    expect(result.application.status).toBe("approved");
    expect(result.application.reviewerId).toBe(admin.id);
    expect(repository.approveCalls).toEqual([`app-1:${admin.id}`]);
    expect(repository.roles.get(buyer.id)).toBe("seller");
    expect(repository.profiles.get(buyer.id)?.storeName).toBe(createData.storeName);
  });

  it("rejects an application only with a reason", async () => {
    const repository = new FakeRepository();
    repository.seed(makeApplication());
    const service = createSellerApplicationService({ repository });

    await expect(service.reject("app-1", admin.id, "bad")).rejects.toBeInstanceOf(ApiError);

    const rejected = await service.reject("app-1", admin.id, "Please provide a more detailed store description.");
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectionReason).toBe("Please provide a more detailed store description.");
    expect(repository.rejectCalls).toHaveLength(1);
  });

  it("blocks unauthorized submission and self-review", async () => {
    const repository = new FakeRepository();
    repository.seed(makeApplication());
    const service = createSellerApplicationService({ repository });

    await expect(service.submit(admin, createData)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.approve("app-1", buyer.id)).rejects.toMatchObject({
      code: "SELF_REVIEW_FORBIDDEN",
    });
  });

  it("prevents duplicate decisions", async () => {
    const repository = new FakeRepository();
    repository.seed(makeApplication({ status: "rejected" }));
    const service = createSellerApplicationService({ repository });

    await expect(service.approve("app-1", admin.id)).rejects.toMatchObject({
      code: "APPLICATION_ALREADY_REVIEWED",
    });
  });
});
