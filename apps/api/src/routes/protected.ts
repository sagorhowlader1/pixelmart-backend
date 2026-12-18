import { API_ROUTES, type ApiSuccessPayload, type AuthenticatedUser } from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { verifyAdmin, verifyBuyer, verifySeller } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";

interface ProtectedRouterDependencies {
  verifyToken?: RequestHandler;
}

function currentUser(request: Request): AuthenticatedUser {
  if (!request.authUser) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
  }

  return request.authUser;
}

function sendUser(response: Response, user: AuthenticatedUser): void {
  const payload: ApiSuccessPayload<{ user: AuthenticatedUser }> = {
    success: true,
    data: { user },
  };
  response.status(200).json(payload);
}

export function createProtectedRouter(dependencies: ProtectedRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;

  router.get(API_ROUTES.PROTECTED.ME, verifyAccessToken, (request: Request, response: Response) => {
    sendUser(response, currentUser(request));
  });

  router.get(
    API_ROUTES.PROTECTED.ADMIN,
    verifyAccessToken,
    verifyAdmin,
    (request: Request, response: Response) => {
      sendUser(response, currentUser(request));
    },
  );

  router.get(
    API_ROUTES.PROTECTED.SELLER,
    verifyAccessToken,
    verifySeller,
    (request: Request, response: Response) => {
      sendUser(response, currentUser(request));
    },
  );

  router.get(
    API_ROUTES.PROTECTED.BUYER,
    verifyAccessToken,
    verifyBuyer,
    (request: Request, response: Response) => {
      sendUser(response, currentUser(request));
    },
  );

  return router;
}

export const protectedRouter = createProtectedRouter();
