import { API_ROUTES, type AuthenticatedUser, type CategoryView } from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import type { CategoryService } from "../services/category-service.js";
import { createAdminCategoriesRouter, createCategoriesRouter } from "./categories.js";

function view(overrides: Partial<CategoryView> = {}): CategoryView {
  return {
    id: "507f1f77bcf86cd799439011",
    name: "Digital Art",
    slug: "digital-art",
    description: "Assets for makers",
    active: true,
    productCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function serviceStub(): CategoryService {
  return {
    list: vi.fn(async () => [view()]),
    create: vi.fn(async () => view()),
    update: vi.fn(async () => view({ name: "New Name", slug: "new-name" })),
    deactivate: vi.fn(async () => view({ active: false })),
  };
}

function createTestApp(service: CategoryService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "admin" || role === "seller" || role === "buyer") {
      const user: AuthenticatedUser = {
        id: role === "admin" ? "admin-1" : `${role}-1`,
        name: "Test User",
        email: `${role}@example.com`,
        role,
        blocked: false,
      };
      req.authUser = user;
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(createCategoriesRouter({ service }));
  app.use(createAdminCategoriesRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

const validBody = {
  name: "Digital Art",
  slug: "digital-art",
  description: "Assets for makers",
};

const byId = API_ROUTES.CATEGORIES.ADMIN_BY_ID.replace(":id", view().id);

describe("category routes", () => {
  it("serves the public active-category list without a session", async () => {
    const response = await request(createTestApp(serviceStub())).get(API_ROUTES.CATEGORIES.LIST);

    expect(response.status).toBe(200);
    expect(response.body.data.categories).toHaveLength(1);
  });

  it("requires authentication for admin category actions", async () => {
    const response = await request(createTestApp(serviceStub())).post(
      API_ROUTES.CATEGORIES.ADMIN_LIST,
    );

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("allows an admin to list, create, update, and deactivate categories", async () => {
    const service = serviceStub();
    const app = createTestApp(service);

    const list = await request(app)
      .get(API_ROUTES.CATEGORIES.ADMIN_LIST)
      .set("x-test-role", "admin");
    const created = await request(app)
      .post(API_ROUTES.CATEGORIES.ADMIN_LIST)
      .set("x-test-role", "admin")
      .send(validBody);
    const updated = await request(app)
      .patch(byId)
      .set("x-test-role", "admin")
      .send({ name: "New Name" });
    const deleted = await request(app).delete(byId).set("x-test-role", "admin");

    expect(list.status).toBe(200);
    expect(created.status).toBe(201);
    expect(created.body.data.category.name).toBe("Digital Art");
    expect(updated.status).toBe(200);
    expect(updated.body.data.category.name).toBe("New Name");
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.category.active).toBe(false);
    expect(vi.mocked(service.create).mock.calls[0]?.[0].role).toBe("admin");
  });

  it("returns 403 for buyers and sellers regardless of client-supplied role", async () => {
    const roles = ["buyer", "seller"] as const;

    for (const role of roles) {
      const service = serviceStub();
      const app = createTestApp(service);

      const created = await request(app)
        .post(API_ROUTES.CATEGORIES.ADMIN_LIST)
        .set("x-test-role", role)
        .send({ ...validBody, role: "admin" });
      const updated = await request(app)
        .patch(byId)
        .set("x-test-role", role)
        .send({ name: "New Name", role: "admin" });
      const deleted = await request(app).delete(byId).set("x-test-role", role);

      expect(created.status).toBe(403);
      expect(updated.status).toBe(403);
      expect(deleted.status).toBe(403);
      expect(service.create).not.toHaveBeenCalled();
      expect(service.update).not.toHaveBeenCalled();
      expect(service.deactivate).not.toHaveBeenCalled();
    }
  });

  it("returns 400 for invalid create input", async () => {
    const response = await request(createTestApp(serviceStub()))
      .post(API_ROUTES.CATEGORIES.ADMIN_LIST)
      .set("x-test-role", "admin")
      .send({ name: "D", slug: "Bad Slug" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns 409 for duplicate categories", async () => {
    const service = serviceStub();
    vi.mocked(service.create).mockRejectedValue(
      new ApiError(
        409,
        "CATEGORY_ALREADY_EXISTS",
        "A category with this name or slug already exists.",
      ),
    );

    const response = await request(createTestApp(service))
      .post(API_ROUTES.CATEGORIES.ADMIN_LIST)
      .set("x-test-role", "admin")
      .send(validBody);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("CATEGORY_ALREADY_EXISTS");
  });

  it("returns 409 when deactivating a product-referenced category", async () => {
    const service = serviceStub();
    vi.mocked(service.deactivate).mockRejectedValue(
      new ApiError(409, "CATEGORY_IN_USE", "Category is referenced by products."),
    );

    const response = await request(createTestApp(service)).delete(byId).set("x-test-role", "admin");

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("CATEGORY_IN_USE");
  });

  it("returns 400 for an invalid category id", async () => {
    const service = serviceStub();
    vi.mocked(service.update).mockRejectedValue(
      new ApiError(400, "INVALID_ID", "Category ID is not a valid MongoDB ObjectId."),
    );

    const response = await request(createTestApp(service))
      .patch(API_ROUTES.CATEGORIES.ADMIN_BY_ID.replace(":id", "bad-id"))
      .set("x-test-role", "admin")
      .send({ name: "New Name" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_ID");
  });
});
