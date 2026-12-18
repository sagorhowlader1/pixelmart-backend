import type { AuthenticatedUser } from "@pixelmart/shared";
import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import { createVerifyToken } from "./verify-token.js";

const buyer: AuthenticatedUser = {
  id: "user-1",
  name: "Ava Maker",
  email: "ava@example.com",
  role: "buyer",
  blocked: false,
};

function createHandler(
  overrides: {
    verifyJwtToken?: (token: string) => Promise<{ sub: string }>;
    findUserById?: (id: string) => Promise<AuthenticatedUser | null>;
  } = {},
) {
  return createVerifyToken({
    verifyJwtToken: overrides.verifyJwtToken ?? vi.fn().mockResolvedValue({ sub: "user-1" }),
    findUserById: overrides.findUserById ?? vi.fn().mockResolvedValue(buyer),
  });
}

async function invoke(handler: ReturnType<typeof createHandler>, authorization?: string) {
  const request = {
    header: (name: string) => (name === "authorization" ? authorization : undefined),
    authUser: undefined as AuthenticatedUser | undefined,
  } as unknown as Request;
  const next = vi.fn() as unknown as NextFunction;

  await handler(request, {} as Response, next);
  return { request, next };
}

function thrownError(next: NextFunction): ApiError {
  const mock = next as ReturnType<typeof vi.fn>;
  return mock.mock.calls[0]?.[0] as ApiError;
}

describe("verifyToken", () => {
  it("returns 401 without a bearer token", async () => {
    const { next } = await invoke(createHandler());

    expect(thrownError(next)).toBeInstanceOf(ApiError);
    expect(thrownError(next).statusCode).toBe(401);
    expect(thrownError(next).code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 when the token is malformed or invalid", async () => {
    const { next } = await invoke(
      createHandler({
        verifyJwtToken: vi.fn().mockRejectedValue(new Error("Invalid or expired API token")),
      }),
      "Bearer not-a-real-jwt",
    );

    expect(thrownError(next)).toBeInstanceOf(ApiError);
    expect(thrownError(next).statusCode).toBe(401);
    expect(thrownError(next).code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 when the database user no longer exists", async () => {
    const { next } = await invoke(
      createHandler({ findUserById: vi.fn().mockResolvedValue(null) }),
      "Bearer valid-token",
    );

    expect(thrownError(next).statusCode).toBe(401);
  });

  it("returns 403 for a blocked account", async () => {
    const blockedUser: AuthenticatedUser = { ...buyer, blocked: true };
    const { next } = await invoke(
      createHandler({ findUserById: vi.fn().mockResolvedValue(blockedUser) }),
      "Bearer valid-token",
    );

    expect(thrownError(next).statusCode).toBe(403);
    expect(thrownError(next).code).toBe("ACCOUNT_BLOCKED");
  });

  it("attaches the database user and calls next for a valid token", async () => {
    const { request, next } = await invoke(createHandler(), "Bearer valid-token");

    expect(request.authUser).toEqual(buyer);
    expect(next).toHaveBeenCalledTimes(1);
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0]).toHaveLength(0);
  });
});
