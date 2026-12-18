import { isUserRole, API_ROUTES, type AuthenticatedUser, type UserRole } from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { ApiError } from "../common/api-error.js";
import { errorHandler } from "../common/error-handler.js";
import { createProtectedRouter } from "./protected.js";

function createTestApp(): express.Express {
  const app = express();
  app.use(
    createProtectedRouter({
      verifyToken: (req, _res, next) => {
        const roleHeader = req.header("x-test-role");

        if (!roleHeader || !isUserRole(roleHeader)) {
          next(new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint."));
          return;
        }

        const user: AuthenticatedUser = {
          id: "user-1",
          name: "Ava Maker",
          email: "ava@example.com",
          role: roleHeader as UserRole,
          blocked: false,
        };
        req.authUser = user;
        next();
      },
    }),
  );
  app.use(errorHandler);
  return app;
}

describe("protected API routes", () => {
  const app = createTestApp();

  it("rejects unauthenticated requests with 401", async () => {
    const response = await request(app).get(API_ROUTES.PROTECTED.ME);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects a buyer on the admin endpoint with 403", async () => {
    const response = await request(app).get(API_ROUTES.PROTECTED.ADMIN).set("x-test-role", "buyer");

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("allows the matching role", async () => {
    const response = await request(app)
      .get(API_ROUTES.PROTECTED.SELLER)
      .set("x-test-role", "seller");

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.user.role).toBe("seller");
  });
});
