import { PAYMENT_CURRENCY } from "@pixelmart/shared";

import { env } from "./env.js";

export interface StripeConfig {
  secretKey: string | null;
  webhookSecret: string | null;
  /** Canonical (uppercase) currency payments must match against the stored order. */
  currency: string;
  webOrigin: string;
}

/**
 * Server-only Stripe configuration. Credentials are read from validated env and
 * are never returned to clients or written to logs.
 */
export function getStripeConfig(): StripeConfig {
  return {
    secretKey: env.STRIPE_SECRET_KEY ?? null,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? null,
    currency: env.STRIPE_CURRENCY?.trim().toUpperCase() || PAYMENT_CURRENCY,
    webOrigin: (env.WEB_ORIGIN[0] ?? "").replace(/\/+$/, ""),
  };
}

export function isStripeConfigured(config: StripeConfig): boolean {
  return Boolean(config.secretKey);
}

export function isStripeWebhookConfigured(config: StripeConfig): boolean {
  return Boolean(config.secretKey && config.webhookSecret);
}
