import { env } from "./env.js";
import { ApiError } from "../common/api-error.js";
import { GoogleGenAI } from "@google/genai";

let aiClient: GoogleGenAI | null = null;

/**
 * Returns whether the Google Gemini AI client is configured (AI_API_KEY is set).
 * The API can start without this key; AI features simply won't be available.
 */
export function isAiConfigured(): boolean {
  return Boolean(env.AI_API_KEY);
}

/**
 * Returns the initialized GoogleGenAI client. The client is created lazily on
 * first use so the API can start without AI_API_KEY. Throws a safe configuration
 * error if AI_API_KEY is not set.
 *
 * The API key is never logged, returned, or exposed to clients.
 */
export function getAiClient(): GoogleGenAI {
  if (!env.AI_API_KEY) {
    throw new ApiError(
      503,
      "AI_NOT_CONFIGURED",
      "Google Gemini API key is not configured. Set AI_API_KEY to enable AI features.",
    );
  }

  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: env.AI_API_KEY });
  }

  return aiClient;
}
