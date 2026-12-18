import { USER_ROLE_LABELS, type UserRole } from "@pixelmart/shared";
import type { NextFunction, Request, RequestHandler, Response } from "express";

import { ApiError } from "../common/api-error.js";

export function createVerifyRole(role: UserRole): RequestHandler {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const user = request.authUser;

    if (!user) {
      next(new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint."));
      return;
    }

    if (user.blocked) {
      next(new ApiError(403, "ACCOUNT_BLOCKED", "This account is blocked."));
      return;
    }

    if (user.role !== role) {
      next(
        new ApiError(
          403,
          "FORBIDDEN",
          `This endpoint requires the ${USER_ROLE_LABELS[role]} role.`,
        ),
      );
      return;
    }

    next();
  };
}

export const verifyAdmin = createVerifyRole("admin");
export const verifySeller = createVerifyRole("seller");
export const verifyBuyer = createVerifyRole("buyer");
