import { API_ROUTES, type AuthenticatedUser, type SellerApplicationView } from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import type { SellerApplicationService } from "../services/seller-application-service.js";
import {
  createAdminSellerApplicationsRouter,
  createSellerApplicationsRouter,
} from "./seller-applications.js";

const application: SellerApplicationView = {
  id: "app-1",
  applicantId: "buyer-1",
  applicantName: "Ava Maker",
  applicantEmail: "ava@example.com",
  storeName: "Ava Studio",
  storeDescription: "Curated design assets and templates for independent creators.",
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
};

function serviceStub(): SellerApplicationService {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    findMine: vi.fn(async () => application),
    findById: vi.fn(async () => application),
    list: vi.fn(async () => [application]),
    submit: vi.fn(async () => application),
    update: vi.fn(async () => application),
    approve: vi.fn(async () => ({ application, transactionUsed: true })),
    reject: vi.fn(async () => application),
  };
}

function createTestApp(service: SellerApplicationService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (!role || !["buyer", "seller", "admin"].includes(role)) {
      next(new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint."));
      return;
    }

    const user: AuthenticatedUser = {
      id: role === "admin" ? "admin-1" : "buyer-1",
      name: "Test User",
      email: "test@example.com",
      role: role as AuthenticatedUser["role"],
      blocked: false,
    };
    req.authUser = user;
    next();
  });
  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();
  app.use(createSellerApplicationsRouter({ service, verifyToken: noopVerify }));
  app.use(createAdminSellerApplicationsRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

const validBody = {
  storeName: "Ava Studio",
  storeDescription: "Curated design assets and templates for independent creators.",
  category: "design",
  contactEmail: "ava@example.com",
};

describe("seller application routes", () => {
  it("requires authentication", async () => {
    const response = await request(createTestApp(serviceStub()))
      .post(API_ROUTES.SELLER_APPLICATIONS.SUBMIT)
      .send(validBody);

    expect(response.status).toBe(401);
  });

  it("allows buyers to submit validated applications", async () => {
    const response = await request(createTestApp(serviceStub()))
      .post(API_ROUTES.SELLER_APPLICATIONS.SUBMIT)
      .set("x-test-role", "buyer")
      .send(validBody);

    expect(response.status).toBe(200);
    expect(response.body.data.application.status).toBe("pending");
  });

  it("allows sellers to view their reviewed application", async () => {
    const response = await request(createTestApp(serviceStub()))
      .get(API_ROUTES.SELLER_APPLICATIONS.MINE)
      .set("x-test-role", "seller");

    expect(response.status).toBe(200);
    expect(response.body.data.application.id).toBe("app-1");
  });

  it("blocks non-buyers from buyer endpoints", async () => {
    const response = await request(createTestApp(serviceStub()))
      .post(API_ROUTES.SELLER_APPLICATIONS.SUBMIT)
      .set("x-test-role", "admin")
      .send(validBody);

    expect(response.status).toBe(403);
  });

  it("blocks non-admins from admin review endpoints", async () => {
    const response = await request(createTestApp(serviceStub()))
      .get(API_ROUTES.SELLER_APPLICATIONS.ADMIN_LIST)
      .set("x-test-role", "buyer");

    expect(response.status).toBe(403);
  });

  it("allows admins to review applications", async () => {
    const response = await request(createTestApp(serviceStub()))
      .post(API_ROUTES.SELLER_APPLICATIONS.ADMIN_APPROVE.replace(":id", "app-1"))
      .set("x-test-role", "admin");

    expect(response.status).toBe(200);
    expect(response.body.data.application.status).toBe("pending");
  });
});
