import { type PublicProductSummary } from "@pixelmart/shared";
import { ApiError as GeminiApiError } from "@google/genai";
import { ApiError } from "../common/api-error.js";
import { logger } from "../common/logger.js";
import type { ProductRecord, ProductRepository } from "../repositories/product-repository.js";
import { toPublicProductSummary } from "../services/product-service.js";
import { getAiClient, isAiConfigured } from "../config/ai.js";

const MAX_PRODUCTS_FOR_CONTEXT = 20;
const MAX_RECOMMENDATIONS = 5;
const MAX_QUERY_LENGTH = 500;

interface ProductContext {
  id: string;
  name: string;
  shortDescription: string;
  tags: string[];
  regularPrice: number;
  fileType: string;
}

interface GeminiRecommendation {
  productId: string;
  explanation: string;
}

export interface RecommendationResult {
  recommendations: Array<{
    product: PublicProductSummary;
    explanation: string;
  }>;
}

export interface RecommendationServiceDependencies {
  repository: ProductRepository;
}

function buildProductContext(products: ProductRecord[]): ProductContext[] {
  return products.map((product) => ({
    id: product.id,
    name: product.name,
    shortDescription: product.shortDescription,
    tags: product.tags,
    regularPrice: product.regularPrice,
    fileType: product.fileType,
  }));
}

function buildPrompt(query: string, productContext: ProductContext[]): string {
  const productsText = productContext
    .map(
      (p) =>
        `- id: ${p.id}\n  name: ${p.name}\n  description: ${p.shortDescription}\n  tags: ${p.tags.join(", ")}\n  price: BDT ${p.regularPrice}\n  type: ${p.fileType}`,
    )
    .join("\n\n");

  return `You are a product recommendation assistant for PixelMart marketplace.

User's request: "${query}"

Available products:
${productsText}

Recommend up to ${MAX_RECOMMENDATIONS} products that best match the user's request.
Return a JSON array where each item has:
- "productId": the exact product id from the available products list above
- "explanation": a short 1-2 sentence explanation of why this product matches the user's request

Only recommend products from the list above. Do not invent product IDs.
Return only valid JSON array, nothing else.`;
}

function parseGeminiResponse(responseText: string): GeminiRecommendation[] {
  const cleaned = responseText.trim();
  const jsonStart = cleaned.indexOf("[");
  const jsonEnd = cleaned.lastIndexOf("]");

  if (jsonStart === -1 || jsonEnd === -1 || jsonEnd <= jsonStart) {
    throw new Error("No JSON array found in response");
  }

  const jsonText = cleaned.slice(jsonStart, jsonEnd + 1);
  return JSON.parse(jsonText) as GeminiRecommendation[];
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return true;
    }
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause instanceof Error && (cause.name === "AbortError" || cause.name === "TimeoutError")) {
      return true;
    }
  }
  return false;
}

/**
 * Maps a Gemini SDK error to a safe application {@link ApiError}.
 *
 * The `@google/genai` SDK exposes its own `ApiError` (exported), which carries
 * the HTTP `status` (429/503/etc.). The application's `ApiError` is a separate
 * class, so we must check the SDK class explicitly rather than relying on
 * `instanceof ApiError` from the app.
 *
 * Never logs API keys, authorization headers, JWTs, or prompt content. Only the
 * SDK status and a redacted, truncated message are included.
 */
function classifyGeminiError(error: unknown): ApiError {
  if (isAbortOrTimeoutError(error)) {
    logger.warn("Gemini recommendation request timed out or was aborted", {
      errorCode: "TIMEOUT_OR_ABORT",
    });
    return new ApiError(
      504,
      "AI_RECOMMENDATION_TIMEOUT",
      "The AI recommendation service timed out. Please try again.",
    );
  }

  if (error instanceof GeminiApiError) {
    const status = typeof error.status === "number" ? error.status : undefined;
    const message = typeof error.message === "string" ? error.message : "unknown";
    // Keep diagnostics safe: no key/headers/JWT/prompt. Message is the SDK's
    // JSON error body string; strip any potential embedded secret segments.
    const safeMessage = message
      .replace(/\b(API_KEY|apiKey|api_key|x-goog-api-key):?[^\s",}]*/gi, "[redacted]")
      .slice(0, 500);

    if (status === 429) {
      logger.warn("Gemini recommendation request rate limited (429)", {
        geminiStatus: status,
      });
      return new ApiError(
        503,
        "AI_RECOMMENDATION_RATE_LIMITED",
        "The AI recommendation service is busy. Please try again shortly.",
      );
    }

    if (status === 503 || (status !== undefined && status >= 500)) {
      logger.warn("Gemini recommendation request unavailable", {
        geminiStatus: status,
      });
      return new ApiError(
        503,
        "AI_RECOMMENDATION_UNAVAILABLE",
        "The AI recommendation service is temporarily unavailable. Please try again.",
      );
    }

    // Other SDK HTTP errors (400/401/403/404, etc.) indicate a configuration or
    // request problem we cannot fix on the fly. Surface as a server error but
    // keep the public message generic.
    logger.error("Gemini recommendation request failed with a non-retryable SDK error", {
      geminiStatus: status,
      geminiErrorCode: "SDK_API_ERROR",
      safeMessage,
    });
    return new ApiError(
      500,
      "AI_RECOMMENDATION_INTERNAL_ERROR",
      "The AI recommendation service encountered an unexpected error.",
    );
  }

  // Unexpected non-SDK error (including generic transport errors without HTTP
  // status). Treat as internal failure, not a retryable upstream outage.
  logger.error("Unexpected error in Gemini recommendation service", {
    errorCode: "UNEXPECTED_ERROR",
    safeMessage: error instanceof Error ? error.message.slice(0, 500) : "non-error value",
  });
  return new ApiError(
    500,
    "AI_RECOMMENDATION_INTERNAL_ERROR",
    "The AI recommendation service encountered an unexpected error.",
  );
}

export function createRecommendationService(dependencies: RecommendationServiceDependencies) {
  const repository = dependencies.repository;

  async function getRecommendations(query: string): Promise<RecommendationResult> {
    if (!isAiConfigured()) {
      throw new ApiError(
        503,
        "AI_NOT_CONFIGURED",
        "Google Gemini API key is not configured. Set AI_API_KEY to enable AI recommendations.",
      );
    }

    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      throw new ApiError(400, "VALIDATION_ERROR", "Query is required.");
    }

    if (trimmedQuery.length > MAX_QUERY_LENGTH) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `Query must be ${MAX_QUERY_LENGTH} characters or fewer.`,
      );
    }

    const products = await repository.findPublic({
      limit: MAX_PRODUCTS_FOR_CONTEXT,
      sort: "newest",
    });

    if (products.length === 0) {
      return { recommendations: [] };
    }

    const productContext = buildProductContext(products);
    const prompt = buildPrompt(trimmedQuery, productContext);

    let responseText: string;
    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: {
          httpOptions: {
            timeout: 10000,
            retryOptions: {
              attempts: 2,
              initialDelay: 0.5,
              maxDelay: 1,
              expBase: 2,
              jitter: 0,
              httpStatusCodes: [503],
            },
          },
        },
      });
      responseText = response.text ?? "";
    } catch (error) {
      throw classifyGeminiError(error);
    }

    let parsedRecommendations: GeminiRecommendation[];
    try {
      parsedRecommendations = parseGeminiResponse(responseText);
    } catch {
      throw new ApiError(
        502,
        "AI_RECOMMENDATION_FAILED",
        "AI recommendation service returned an invalid response.",
      );
    }

    const productMap = new Map(products.map((p) => [p.id, p]));
    const seenIds = new Set<string>();
    const results: RecommendationResult["recommendations"] = [];

    for (const rec of parsedRecommendations) {
      if (!rec.productId || typeof rec.productId !== "string") {
        continue;
      }

      if (seenIds.has(rec.productId)) {
        continue;
      }

      const product = productMap.get(rec.productId);
      if (!product) {
        continue;
      }

      seenIds.add(rec.productId);

      results.push({
        product: toPublicProductSummary(product),
        explanation:
          typeof rec.explanation === "string" && rec.explanation.trim().length > 0
            ? rec.explanation.trim()
            : "Recommended based on your request.",
      });

      if (results.length >= MAX_RECOMMENDATIONS) {
        break;
      }
    }

    return { recommendations: results };
  }

  return { getRecommendations };
}

export interface RecommendationService {
  getRecommendations(query: string): Promise<RecommendationResult>;
}
