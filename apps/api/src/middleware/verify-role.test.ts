import type { AuthenticatedUser } from "@pixelmart/shared";
import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import type { ApiError } from "../common/api-error.js";
import { createVerifyRole } from "./verify-role.js";

const user: AuthenticatedUser = {
  id: "user-1",
  name: "Ava Maker",
  email: "ava@example.com",
  role: "buyer",
  blocked: false,
};

function invoke(handler: ReturnType<typeof createVerifyRole>, authUser?: AuthenticatedUser) {
  const request = { authUser } as unknown as Request;
  const next = vi.fn() as unknown as NextFunction;

  handler(request, {} as Response, next);
  return next;
}

function thrownError(next: NextFunction): ApiError {
  const mock = next as ReturnType<typeof vi.fn>;
  return mock.mock.calls[0]?.[0] as ApiError;
}

describe("role middleware", () => {
  it("returns 401 when verifyToken did not populate a user", () => {
    const next = invoke(createVerifyRole("admin"));

    expect(thrownError(next).statusCode).toBe(401);
  });

  it("returns 403 for an insufficient role", () => {
    const next = invoke(createVerifyRole("seller"), user);

    expect(thrownError(next).statusCode).toBe(403);
    expect(thrownError(next).code).toBe("FORBIDDEN");
  });

  it("returns 403 for a blocked user even when the role matches", () => {
    const next = invoke(createVerifyRole("buyer"), { ...user, blocked: true });

    expect(thrownError(next).statusCode).toBe(403);
    expect(thrownError(next).code).toBe("ACCOUNT_BLOCKED");
  });

  it("calls next when the role matches", () => {
    const next = invoke(createVerifyRole("buyer"), user);

    expect(next).toHaveBeenCalledTimes(1);
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0]).toHaveLength(0);
  });
});
