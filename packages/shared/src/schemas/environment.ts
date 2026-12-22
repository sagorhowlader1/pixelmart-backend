import { z } from "zod";

import { NODE_ENVIRONMENTS } from "../enums/node-env.js";

const urlSchema = z
  .url()
  .refine((value) => value.startsWith("http://") || value.startsWith("https://"), {
    message: "Must be an HTTP or HTTPS URL",
  });

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value !== "string") {
    return value;
  }

  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const optionalNonEmptyString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, urlSchema.optional());

const baseEnvironmentSchema = z.object({
  NODE_ENV: z.enum(NODE_ENVIRONMENTS).default("development"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB_NAME: z
    .string()
    .min(1, "MONGODB_DB_NAME is required")
    .regex(/^[A-Za-z0-9_-]+$/, "MONGODB_DB_NAME contains invalid characters"),
  API_PORT: z.coerce.number().int().min(1).max(65_535),
  API_BASE_URL: urlSchema,
  WEB_ORIGIN: z
    .string()
    .min(1, "WEB_ORIGIN is required")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(urlSchema).min(1, "At least one WEB_ORIGIN is required")),
});

const authEnvironmentSchema = z.object({
  BETTER_AUTH_SECRET: optionalNonEmptyString,
  BETTER_AUTH_URL: optionalUrl,
  GOOGLE_CLIENT_ID: optionalNonEmptyString,
  GOOGLE_CLIENT_SECRET: optionalNonEmptyString,
});

const adminBootstrapSchema = z.object({
  /**
   * Comma-separated allowlist of emails that may be promoted by the operator-run
   * admin bootstrap script. Never used by public registration or API routes.
   */
  ADMIN_BOOTSTRAP_EMAILS: optionalNonEmptyString,
});

const integrationEnvironmentSchema = z.object({
  /** Server-side only. Never expose this key to client bundles, props, or logs. */
  IMGBB_API_KEY: optionalNonEmptyString,
  /**
   * Server-side Google Gemini API key. Never expose to client bundles, props, or logs.
   * Used by the AI Recommendation feature to generate product recommendations from
   * natural-language queries and marketplace product data.
   */
  AI_API_KEY: optionalNonEmptyString,
  /**
   * Server-side Stripe credentials. Never expose to client bundles, props, or logs.
   * `STRIPE_SECRET_KEY` starts a Checkout Session; `STRIPE_WEBHOOK_SECRET` verifies
   * webhook signatures. `STRIPE_CURRENCY` must match the order currency or payment
   * initiation fails safely.
   */
  STRIPE_SECRET_KEY: optionalNonEmptyString,
  STRIPE_WEBHOOK_SECRET: optionalNonEmptyString,
  STRIPE_CURRENCY: optionalNonEmptyString,
});

export const environmentSchema = baseEnvironmentSchema
  .extend(authEnvironmentSchema.shape)
  .extend(adminBootstrapSchema.shape)
  .extend(integrationEnvironmentSchema.shape)
  .superRefine((environment, context) => {
    // Stripe stays optional as a pair, but Checkout must never be enabled without
    // the secret needed to verify its webhooks (empty values are already unset).
    if (environment.STRIPE_SECRET_KEY && !environment.STRIPE_WEBHOOK_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["STRIPE_WEBHOOK_SECRET"],
        message: "STRIPE_WEBHOOK_SECRET is required when STRIPE_SECRET_KEY is provided.",
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;
