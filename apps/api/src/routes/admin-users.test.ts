import {
  API_ROUTES,
  type AdminUserSummary,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import type { AdminUserService } from "../services/admin-user-service.js";
import { createAdminUsersRouter } from "./admin-users.js";

const adminId = "507f1f77bcf86cd799439001";
const buyerId = "507f1f77bcf86cd799439012";
const otherAdminId = "507f1f77bcf86cd799439002";

const admin: AuthenticatedUser = {
  id: adminId,
  name: "Admin",
  email: "admin@example.com",
  role: "admin",
  blocked: false,
};

const buyer: AuthenticatedUser = {
  id: buyerId,
  name: "Ava Buyer",
  email: "ava@example.com",
  role: "buyer",
  blocked: false,
};

function summary(overrides: Partial<AdminUserSummary> = {}): AdminUserSummary {
  return {
    id: buyerId,
    name: "Ava Buyer",
    email: "ava@example.com",
    role: "buyer",
    blocked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function fakeService(overrides: Partial<AdminUserService> = {}): AdminUserService {
  return {
    list: vi.fn(async () => ({
      users: [summary()],
      pagination: {
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    })),
    changeRole: vi.fn(async (_admin, _id, role) => summary({ role })),
    setBlocked: vi.fn(async (_admin, _id, blocked) => summary({ blocked })),
    ...overrides,
  };
}

function createTestApp(service: AdminUserService): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "seller" || role === "buyer" || role === "admin") {
      const id = req.header("x-test-user-id");
      const user: AuthenticatedUser =
        role === "admin"
          ? id === adminId
            ? { ...admin, blocked: req.header("x-test-blocked") === "true" }
            : { ...admin, id: id ?? adminId, blocked: req.header("x-test-blocked") === "true" }
          : role === "buyer"
            ? id === buyerId
              ? { ...buyer, blocked: req.header("x-test-blocked") === "true" }
              : { ...buyer, id: id ?? buyerId, blocked: req.header("x-test-blocked") === "true" }
            : { id: id ?? "seller-1", name: "Test Seller", email: "seller@example.com", role: "seller", blocked: req.header("x-test-blocked") === "true" };
      req.authUser = user;
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(createAdminUsersRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

function listUrl(search?: string): string {
  return search ? `${API_ROUTES.ADMIN_USERS.LIST}?${search}` : API_ROUTES.ADMIN_USERS.LIST;
}

describe("admin user management routes", () => {
  describe("authentication and authorization", () => {
    it("rejects unauthenticated requests", async () => {
      const app = createTestApp(fakeService());

      const response = await request(app).get(API_ROUTES.ADMIN_USERS.LIST);

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    });

    it("blocks sellers and buyers from user management", async () => {
      const app = createTestApp(fakeService());

      for (const role of ["seller", "buyer"]) {
        const response = await request(app)
          .get(API_ROUTES.ADMIN_USERS.LIST)
          .set("x-test-role", role);
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("FORBIDDEN");
      }
    });

    it("blocks a blocked admin", async () => {
      const app = createTestApp(fakeService());

      const response = await request(app)
        .get(API_ROUTES.ADMIN_USERS.LIST)
        .set("x-test-role", "admin")
        .set("x-test-blocked", "true");

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
    });
  });

  describe("list", () => {
    it("returns a paginated user list and forwards query parameters", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .get(listUrl("search=ava&page=2&pageSize=10"))
        .set("x-test-role", "admin");

      expect(response.status).toBe(200);
      expect(service.list).toHaveBeenCalledWith(admin, {
        page: 2,
        pageSize: 10,
        search: "ava",
      });
      expect(response.body.data.users).toHaveLength(1);
      expect(response.body.data.pagination.page).toBe(1);
    });

    it("calls the service with defaults when no query is provided", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      await request(app).get(API_ROUTES.ADMIN_USERS.LIST).set("x-test-role", "admin");

      expect(service.list).toHaveBeenCalledWith(admin, {
        page: undefined,
        pageSize: undefined,
        search: undefined,
      });
    });
  });

  describe("change role", () => {
    it("changes a user's role", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.CHANGE_ROLE.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ role: "seller" });

      expect(response.status).toBe(200);
      expect(response.body.data.user.role).toBe("seller");
      expect(service.changeRole).toHaveBeenCalledWith(admin, buyerId, "seller");
    });

    it("rejects invalid role values with 400", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.CHANGE_ROLE.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ role: "root" });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(service.changeRole).not.toHaveBeenCalled();
    });

    it("rejects unknown body properties with 400", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.CHANGE_ROLE.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ role: "seller", blocked: true });

      expect(response.status).toBe(400);
      expect(service.changeRole).not.toHaveBeenCalled();
    });

    it("propagates last-admin and self-demotion conflicts", async () => {
      const app = createTestApp(
        fakeService({
          changeRole: vi.fn(async () => {
            throw new ApiError(409, "LAST_ADMIN", "At least one active admin is required.");
          }),
        }),
      );

      const response = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.CHANGE_ROLE.replace(":id", otherAdminId))
        .set("x-test-role", "admin")
        .send({ role: "buyer" });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("LAST_ADMIN");
    });

it("returns 404 when the user does not exist", async () => {
      const service = fakeService({
        changeRole: vi.fn(async () => {
          throw new ApiError(404, "USER_NOT_FOUND", "User not found.");
        }),
      });
      const app = createTestApp(service);

      const response = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.CHANGE_ROLE.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ role: "seller" });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("USER_NOT_FOUND");
    });
  });

  describe("set blocked", () => {
    it("blocks and unblocks a user", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const blocked = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.SET_BLOCKED.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ blocked: true });
      expect(blocked.status).toBe(200);
      expect(blocked.body.data.user.blocked).toBe(true);
      expect(service.setBlocked).toHaveBeenCalledWith(admin, buyerId, true);

      const unblocked = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.SET_BLOCKED.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ blocked: false });
      expect(unblocked.status).toBe(200);
      expect(unblocked.body.data.user.blocked).toBe(false);
    });

    it("rejects non-boolean blocked values with 400", async () => {
      const service = fakeService();
      const app = createTestApp(service);

      const response = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.SET_BLOCKED.replace(":id", buyerId))
        .set("x-test-role", "admin")
        .send({ blocked: "yes" });

      expect(response.status).toBe(400);
      expect(service.setBlocked).not.toHaveBeenCalled();
    });

    it("propagates CANNOT_BLOCK_SELF and LAST_ADMIN conflicts", async () => {
      const app = createTestApp(
        fakeService({
          setBlocked: vi.fn(async (_admin, id, blocked) => {
            if (id === adminId && blocked) {
              throw new ApiError(409, "CANNOT_BLOCK_SELF", "You cannot block your own account.");
            }
            throw new ApiError(409, "LAST_ADMIN", "At least one active admin is required.");
          }),
        }),
      );

      const self = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.SET_BLOCKED.replace(":id", adminId))
        .set("x-test-role", "admin")
        .send({ blocked: true });
      expect(self.status).toBe(409);
      expect(self.body.error.code).toBe("CANNOT_BLOCK_SELF");

      const last = await request(app)
        .patch(API_ROUTES.ADMIN_USERS.SET_BLOCKED.replace(":id", otherAdminId))
        .set("x-test-role", "admin")
        .send({ blocked: true });
      expect(last.status).toBe(409);
      expect(last.body.error.code).toBe("LAST_ADMIN");
    });
  });
});