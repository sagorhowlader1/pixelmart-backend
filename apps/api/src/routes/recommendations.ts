import { API_ROUTES, type ApiSuccessPayload, type AuthenticatedUser } from "@pixelmart/shared";
import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";

import { ApiError } from "../common/api-error.js";
import { verifyToken } from "../middleware/verify-token.js";
import {
  createRecommendationService,
  type RecommendationService,
} from "../services/recommendation-service.js";
import { productRepository } from "../repositories/product-repository.js";

interface RecommendationsRouterDependencies {
  verifyToken?: RequestHandler;
  service?: RecommendationService;
}

const recommendationRequestSchema = z
  .object({
    query: z.string().trim().min(1, "Query is required.").max(500, "Query is too long."),
  })
  .strict();

function currentUser(request: Request): AuthenticatedUser {
  if (!request.authUser) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
  }

  return request.authUser;
}

function send(response: Response, data: unknown, statusCode = 200): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(statusCode).json(payload);
}

function defaultService(): RecommendationService {
  return createRecommendationService({
    repository: productRepository,
  });
}

/** AI-powered product recommendations based on natural-language queries. */
export function createRecommendationsRouter(
  dependencies: RecommendationsRouterDependencies = {},
): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service = dependencies.service ?? defaultService();

  router.post(
    API_ROUTES.AI.RECOMMENDATIONS,
    verifyAccessToken,
    async (request: Request, response: Response) => {
      const user = currentUser(request);
      const data = recommendationRequestSchema.parse(request.body);
      const result = await service.getRecommendations(data.query);
      send(response, { recommendations: result.recommendations, userId: user.id });
    },
  );

  return router;
}

export const recommendationsRouter = createRecommendationsRouter();
