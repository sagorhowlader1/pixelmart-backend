import express from "express";
import request from "supertest";
import { describe, expect, it, vi, beforeEach } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import { ApiError } from "../common/api-error.js";
import { createRecommendationsRouter } from "./recommendations.js";
import type { RecommendationService } from "../services/recommendation-service.js";

const BUYER_ID = "507f1f77bcf86cd799439017";

function createTestApp(options: {
  service: RecommendationService;
  verifyToken?: (req: express.Request, _res: express.Response, next: express.NextFunction) => void;
}): express.Express {
  const app = express();
  app.use(express.json());

  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "buyer" || role === "seller" || role === "admin") {
      req.authUser = {
        id: req.header("x-test-user-id") ?? BUYER_ID,
        name: "Test User",
        email: `${role}@example.com`,
        role,
        blocked: req.header("x-test-blocked") === "true",
      };
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(
    createRecommendationsRouter({
      verifyToken: options.verifyToken ?? noopVerify,
      service: options.service,
    }),
  );
  app.use(errorHandler);
  return app;
}

function mockService(): RecommendationService {
  return {
    getRecommendations: vi.fn(),
  } as unknown as RecommendationService;
}

describe("recommendations routes", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("rejects unauthenticated requests with 401", async () => {
    const service = mockService();
    const app = createTestApp({ service });

    const response = await request(app).post("/api/recommendations").send({ query: "headphones" });

    expect(response.status).toBe(401);
    expect(service.getRecommendations).not.toHaveBeenCalled();
  });

  it("validates request body", async () => {
    const service = mockService();
    const app = createTestApp({ service });

    const response = await request(app)
      .post("/api/recommendations")
      .set("x-test-role", "buyer")
      .send({ query: "" });

    expect(response.status).toBe(400);
    expect(service.getRecommendations).not.toHaveBeenCalled();
  });

  it("returns recommendations for authenticated buyer", async () => {
    const service = mockService();
    service.getRecommendations = vi.fn().mockResolvedValue({
      recommendations: [
        {
          product: {
            id: "507f1f77bcf86cd799439011",
            name: "Wireless Headphones",
            shortDescription: "Noise-cancelling headphones",
            thumbnail: { url: "https://example.com/thumb.jpg" },
            regularPrice: 4999,
            discountPrice: null,
            tags: ["audio"],
            fileType: "zip",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
          explanation: "Great for music lovers.",
        },
      ],
    });

    const app = createTestApp({ service });

    const response = await request(app)
      .post("/api/recommendations")
      .set("x-test-role", "buyer")
      .send({ query: "headphones" });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.recommendations).toHaveLength(1);
    expect(response.body.data.recommendations[0].product.id).toBe("507f1f77bcf86cd799439011");
    expect(response.body.data.recommendations[0].explanation).toBe("Great for music lovers.");
    expect(service.getRecommendations).toHaveBeenCalledWith("headphones");
  });

  it("passes AI_NOT_CONFIGURED error through", async () => {
    const service = mockService();
    service.getRecommendations = vi
      .fn()
      .mockRejectedValue(
        new ApiError(503, "AI_NOT_CONFIGURED", "Google Gemini API key is not configured."),
      );

    const app = createTestApp({ service });

    const response = await request(app)
      .post("/api/recommendations")
      .set("x-test-role", "buyer")
      .send({ query: "headphones" });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("AI_NOT_CONFIGURED");
  });

  it("passes validation errors through", async () => {
    const service = mockService();
    service.getRecommendations = vi.fn().mockRejectedValue({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Query must be 500 characters or fewer.",
    });

    const app = createTestApp({ service });

    const response = await request(app)
      .post("/api/recommendations")
      .set("x-test-role", "buyer")
      .send({ query: "a".repeat(501) });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
