import { API_ROUTES, type ApiSuccessPayload } from "@pixelmart/shared";
import { Router, type Request, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { creatorRepository } from "../repositories/creator-repository.js";
import { createCreatorService, type CreatorService } from "../services/creator-service.js";

export const CREATOR_API_ROUTES = {
  LIST: API_ROUTES.CREATORS.LIST,
} as const;

const CREATORS_MAX_LIMIT = 6;
const CREATORS_DEFAULT_LIMIT = 6;

interface CreatorsRouterDependencies {
  service?: CreatorService;
}

function send(response: Response, data: unknown, statusCode = 200): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(statusCode).json(payload);
}

function singleQueryValue(request: Request, name: string): string | undefined {
  const value = request.query[name];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new ApiError(400, "VALIDATION_ERROR", `Query parameter "${name}" must be a single value.`);
  }
  return value;
}

function parseLimit(request: Request): number {
  const raw = singleQueryValue(request, "limit");
  if (raw === undefined || raw.trim() === "") {
    return CREATORS_DEFAULT_LIMIT;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Limit must be a positive integer.");
  }
  if (value > CREATORS_MAX_LIMIT) {
    throw new ApiError(400, "VALIDATION_ERROR", `Limit must be at most ${CREATORS_MAX_LIMIT}.`);
  }
  return value;
}

function rejectUnknownQueryKeys(request: Request, allowed: readonly string[]): void {
  const unknown = Object.keys(request.query).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new ApiError(400, "VALIDATION_ERROR", `Unknown query parameter "${unknown[0]}".`);
  }
}

function defaultService(): CreatorService {
  return createCreatorService({ repository: creatorRepository });
}

export function createCreatorsRouter(dependencies: CreatorsRouterDependencies = {}): Router {
  const router = Router();
  const service = dependencies.service ?? defaultService();

  // Public homepage showcase: no auth, bounded to 6 creators, only sellers with
  // at least one published product, ordered by published count descending.
  router.get(CREATOR_API_ROUTES.LIST, async (request: Request, response: Response) => {
    rejectUnknownQueryKeys(request, ["limit"]);
    const limit = parseLimit(request);
    const creators = await service.listFeatured(limit);
    send(response, { creators, limit });
  });

  return router;
}

export const creatorsRouter = createCreatorsRouter();