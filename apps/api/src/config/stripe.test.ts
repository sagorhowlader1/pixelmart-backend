import { PAYMENT_CURRENCY } from "@pixelmart/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mutable mock: each test can provide different env values before calling a function.
const mockedEnv = vi.hoisted(() => ({
  env: {
    STRIPE_SECRET_KEY: undefined as string | undefined,
    STRIPE_WEBHOOK_SECRET: undefined as string | undefined,
    STRIPE_CURRENCY: undefined as string | undefined,
    WEB_ORIGIN: [] as string[],
  },
}));

vi.mock("./env.js", () => ({
  env: mockedEnv.env,
}));

import {
  getStripeConfig,
  isStripeConfigured,
  isStripeWebhookConfigured,
  type StripeConfig,
} from "./stripe.js";

const SECRET_KEY = "sk_test_fake_value";
const WEBHOOK_SECRET = "whsec_fake_value";

function config(overrides: Partial<StripeConfig> = {}): StripeConfig {
  return {
    secretKey: SECRET_KEY,
    webhookSecret: WEBHOOK_SECRET,
    currency: PAYMENT_CURRENCY,
    webOrigin: "https://www.example.com",
    ...overrides,
  };
}

beforeEach(() => {
  mockedEnv.env.STRIPE_SECRET_KEY = undefined;
  mockedEnv.env.STRIPE_WEBHOOK_SECRET = undefined;
  mockedEnv.env.STRIPE_CURRENCY = undefined;
  mockedEnv.env.WEB_ORIGIN = ["https://www.example.com"];
});

describe("getStripeConfig", () => {
  it("maps STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET", () => {
    mockedEnv.env.STRIPE_SECRET_KEY = SECRET_KEY;
    mockedEnv.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;

    expect(getStripeConfig()).toEqual({
      secretKey: SECRET_KEY,
      webhookSecret: WEBHOOK_SECRET,
      currency: PAYMENT_CURRENCY,
      webOrigin: "https://www.example.com",
    });
  });

  it("returns null for absent Stripe keys", () => {
    const result = getStripeConfig();

    expect(result.secretKey).toBeNull();
    expect(result.webhookSecret).toBeNull();
  });

  it("trims and uppercases STRIPE_CURRENCY", () => {
    mockedEnv.env.STRIPE_CURRENCY = "  usd  ";

    expect(getStripeConfig().currency).toBe("USD");
  });

  it.each([undefined, "", "   "])(
    "falls back to PAYMENT_CURRENCY when STRIPE_CURRENCY is %j",
    (value) => {
      mockedEnv.env.STRIPE_CURRENCY = value;

      expect(getStripeConfig().currency).toBe(PAYMENT_CURRENCY);
    },
  );

  it("removes trailing slashes from the first WEB_ORIGIN", () => {
    mockedEnv.env.WEB_ORIGIN = ["https://www.example.com///"];

    expect(getStripeConfig().webOrigin).toBe("https://www.example.com");
  });

  it("uses only the first WEB_ORIGIN when multiple origins exist", () => {
    mockedEnv.env.WEB_ORIGIN = ["https://www.example.com", "https://other.example.com"];

    expect(getStripeConfig().webOrigin).toBe("https://www.example.com");
  });

  it("returns an empty string when WEB_ORIGIN is empty", () => {
    mockedEnv.env.WEB_ORIGIN = [];

    expect(getStripeConfig().webOrigin).toBe("");
  });
});

describe("isStripeConfigured", () => {
  it("returns true when secretKey exists", () => {
    expect(isStripeConfigured(config({ secretKey: SECRET_KEY }))).toBe(true);
  });

  it("returns false when secretKey is null", () => {
    expect(isStripeConfigured(config({ secretKey: null }))).toBe(false);
  });
});

describe("isStripeWebhookConfigured", () => {
  it("returns true only when both keys exist", () => {
    expect(isStripeWebhookConfigured(config())).toBe(true);
  });

  it.each([
    { secretKey: null, webhookSecret: WEBHOOK_SECRET },
    { secretKey: SECRET_KEY, webhookSecret: null },
    { secretKey: null, webhookSecret: null },
  ])("returns false when either key is missing: %j", (keys) => {
    expect(isStripeWebhookConfigured(config(keys))).toBe(false);
  });
});
