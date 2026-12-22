import { describe, expect, it, vi, beforeEach } from "vitest";
import { ApiError as GeminiApiError } from "@google/genai";

const mockedAiConfig = vi.hoisted(() => ({
  isAiConfigured: vi.fn(() => false),
  getAiClient: vi.fn(),
}));

const mockedProductRepository = vi.hoisted(() => ({
  findPublic: vi.fn(),
}));

const mockedToPublicProductSummary = vi.hoisted(() => ({
  toPublicProductSummary: vi.fn((product: Record<string, unknown>) => ({
    id: String(product.id),
    name: String(product.name),
    shortDescription: String(product.shortDescription),
    thumbnail: { url: String((product.thumbnail as { url?: string })?.url ?? "") },
    regularPrice: Number(product.regularPrice),
    discountPrice: null,
    tags: Array.isArray(product.tags) ? product.tags : [],
    fileType: String(product.fileType),
    createdAt: String(product.createdAt),
  })),
}));

vi.mock("../config/ai.js", () => ({
  isAiConfigured: mockedAiConfig.isAiConfigured,
  getAiClient: mockedAiConfig.getAiClient,
}));

vi.mock("../repositories/product-repository.js", () => ({
  productRepository: mockedProductRepository,
}));

vi.mock("../services/product-service.js", () => ({
  toPublicProductSummary: mockedToPublicProductSummary.toPublicProductSummary,
}));

const FAKE_PRODUCT_ID_1 = "000000000000000000000001";
const FAKE_PRODUCT_ID_2 = "000000000000000000000002";

const FAKE_PRODUCTS = [
  {
    id: FAKE_PRODUCT_ID_1,
    name: "Wireless Headphones",
    shortDescription: "Noise-cancelling over-ear headphones",
    tags: ["audio", "electronics"],
    regularPrice: 4999,
    fileType: "zip",
    thumbnail: { url: "https://example.com/thumb1.jpg", storageKey: "key1" },
    createdAt: new Date("2026-01-01"),
  },
  {
    id: FAKE_PRODUCT_ID_2,
    name: "Bluetooth Speaker",
    shortDescription: "Portable waterproof speaker",
    tags: ["audio", "electronics"],
    regularPrice: 2499,
    fileType: "zip",
    thumbnail: { url: "https://example.com/thumb2.jpg", storageKey: "key2" },
    createdAt: new Date("2026-01-02"),
  },
];

beforeEach(() => {
  vi.resetModules();
  mockedAiConfig.isAiConfigured.mockReturnValue(false);
  mockedAiConfig.getAiClient.mockReset();
  mockedProductRepository.findPublic.mockReset();
  mockedToPublicProductSummary.toPublicProductSummary.mockReset();
});

describe("recommendation service", () => {
  it("throws AI_NOT_CONFIGURED when AI_API_KEY is absent", async () => {
    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_NOT_CONFIGURED",
      statusCode: 503,
    });
  });

  it("returns empty recommendations when no published products exist", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue([]);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    const result = await service.getRecommendations("headphones");
    expect(result.recommendations).toEqual([]);
    expect(mockedProductRepository.findPublic).toHaveBeenCalledWith({
      limit: 20,
      sort: "newest",
    });
  });

  it("validates query length", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue([]);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("a".repeat(501))).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    });
  });

  it("returns matched recommendations from Gemini response", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify([
            {
              productId: FAKE_PRODUCT_ID_1,
              explanation: "Great for music lovers.",
            },
            {
              productId: FAKE_PRODUCT_ID_2,
              explanation: "Portable and waterproof.",
            },
            {
              productId: "nonexistent-id",
              explanation: "Should be filtered out.",
            },
          ]),
        }),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    mockedToPublicProductSummary.toPublicProductSummary
      .mockReturnValueOnce({ id: FAKE_PRODUCT_ID_1, name: "Wireless Headphones" } as never)
      .mockReturnValueOnce({ id: FAKE_PRODUCT_ID_2, name: "Bluetooth Speaker" } as never);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    const result = await service.getRecommendations("audio equipment");

    expect(result.recommendations).toHaveLength(2);
    expect(result.recommendations[0].product.id).toBe(FAKE_PRODUCT_ID_1);
    expect(result.recommendations[0].explanation).toBe("Great for music lovers.");
    expect(result.recommendations[1].product.id).toBe(FAKE_PRODUCT_ID_2);
    expect(result.recommendations[1].explanation).toBe("Portable and waterproof.");

    // Verify Gemini was called with the query and product context
    expect(fakeGeminiClient.models.generateContent).toHaveBeenCalledTimes(1);
    const callArgs = fakeGeminiClient.models.generateContent.mock.calls[0][0];
    expect(callArgs.model).toBe("gemini-3.8-flash");
    expect(typeof callArgs.contents).toBe("string");
    expect(callArgs.contents).toContain("audio equipment");
    expect(callArgs.contents).toContain(FAKE_PRODUCT_ID_1);
    expect(callArgs.contents).toContain(FAKE_PRODUCT_ID_2);
  });

  it("handles invalid Gemini JSON response gracefully", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({ text: "not valid json" }),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_RECOMMENDATION_FAILED",
      statusCode: 502,
    });
  });

  it("handles Gemini 503 UNAVAILABLE as HTTP 503", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValue(
            new GeminiApiError({ message: '{"error":{"message":"Server busy"}}', status: 503 }),
          ),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_RECOMMENDATION_UNAVAILABLE",
      statusCode: 503,
    });
  });

  it("handles Gemini 429 RESOURCE_EXHAUSTED as HTTP 503", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValue(
            new GeminiApiError({ message: '{"error":{"message":"quota exceeded"}}', status: 429 }),
          ),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_RECOMMENDATION_RATE_LIMITED",
      statusCode: 503,
    });
  });

  it("handles Gemini timeout/abort as HTTP 504", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValue(
            Object.assign(new Error("The operation was aborted"), { name: "TimeoutError" }),
          ),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_RECOMMENDATION_TIMEOUT",
      statusCode: 504,
    });
  });

  it("handles unexpected internal Gemini error as HTTP 500", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi.fn().mockRejectedValue(new Error("API rate limit exceeded")),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_RECOMMENDATION_INTERNAL_ERROR",
      statusCode: 500,
    });
  });

  it("handles Gemini non-retryable 401 SDK error as HTTP 500", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue(FAKE_PRODUCTS);

    const fakeGeminiClient = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValue(
            new GeminiApiError({ message: '{"error":{"message":"API key invalid"}}', status: 401 }),
          ),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    await expect(service.getRecommendations("headphones")).rejects.toMatchObject({
      code: "AI_RECOMMENDATION_INTERNAL_ERROR",
      statusCode: 500,
    });
  });

  it("filters out duplicate product IDs from Gemini response", async () => {
    mockedAiConfig.isAiConfigured.mockReturnValue(true);
    mockedProductRepository.findPublic.mockResolvedValue([FAKE_PRODUCTS[0]]);

    const fakeGeminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify([
            { productId: FAKE_PRODUCT_ID_1, explanation: "First mention." },
            { productId: FAKE_PRODUCT_ID_1, explanation: "Duplicate mention." },
          ]),
        }),
      },
    };
    mockedAiConfig.getAiClient.mockReturnValue(fakeGeminiClient);

    mockedToPublicProductSummary.toPublicProductSummary.mockReturnValue({
      id: FAKE_PRODUCT_ID_1,
      name: "Wireless Headphones",
    } as never);

    const { createRecommendationService } = await import("./recommendation-service.js");
    const service = createRecommendationService({
      repository: mockedProductRepository as never,
    });

    const result = await service.getRecommendations("headphones");
    expect(result.recommendations).toHaveLength(1);
  });
});
