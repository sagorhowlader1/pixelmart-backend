import type { AuthenticatedUser } from "@pixelmart/shared";
import type { NextFunction, Request, RequestHandler, Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyJwt } from "../config/jwt.js";
import { findAuthUserById } from "../repositories/user-repository.js";

export interface VerifyTokenDependencies {
  verifyJwtToken: (token: string) => Promise<{ sub: string }>;
  findUserById: (id: string) => Promise<AuthenticatedUser | null>;
}

export function createVerifyToken(dependencies: VerifyTokenDependencies): RequestHandler {
  return async (request: Request, _response: Response, next: NextFunction): Promise<void> => {
    try {
      const authorization = request.header("authorization");
      const match = authorization?.match(/^Bearer\s+(.+)$/i);
      const token = match?.[1]?.trim();

      if (!token) {
        throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
      }

      let claims: { sub: string };
      try {
        claims = await dependencies.verifyJwtToken(token);
      } catch {
        throw new ApiError(401, "UNAUTHENTICATED", "Your session is no longer valid.");
      }

      const user = await dependencies.findUserById(claims.sub);

      if (!user) {
        throw new ApiError(401, "UNAUTHENTICATED", "Your session is no longer valid.");
      }

      if (user.blocked) {
        throw new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked.");
      }

      request.authUser = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const verifyToken = createVerifyToken({
  verifyJwtToken: verifyJwt,
  findUserById: findAuthUserById,
});
