import { describe, expect, it } from "vitest";

import { environmentSchema } from "./environment.js";

const validEnvironment = {
  NODE_ENV: "development",
  MONGODB_URI: "mongodb://127.0.0.1:27017",
  MONGODB_DB_NAME: "pixelmart",
  API_PORT: "4000",
  API_BASE_URL: "http://127.0.0.1:4000",
  WEB_ORIGIN: "http://127.0.0.1:3000",
};

describe("environment schema", () => {
  it("allows IMGBB_API_KEY to be omitted", () => {
    const result = environmentSchema.safeParse(validEnvironment);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.IMGBB_API_KEY).toBeUndefined();
    }
  });

  it.each(["", "   "])("treats an empty IMGBB_API_KEY value as unset: %j", (value) => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      IMGBB_API_KEY: value,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.IMGBB_API_KEY).toBeUndefined();
    }
  });

  it("accepts and trims a configured IMGBB_API_KEY", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      IMGBB_API_KEY: "  test-imgbb-key  ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.IMGBB_API_KEY).toBe("test-imgbb-key");
    }
  });

  it("keeps missing or empty ImgBB configuration valid in production", () => {
    const missing = environmentSchema.safeParse({
      ...validEnvironment,
      NODE_ENV: "production",
    });
    const empty = environmentSchema.safeParse({
      ...validEnvironment,
      NODE_ENV: "production",
      IMGBB_API_KEY: "",
    });

    expect(missing.success).toBe(true);
    expect(empty.success).toBe(true);
  });

  it("accepts configured Stripe values and trims them", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      STRIPE_SECRET_KEY: "  sk_test_example  ",
      STRIPE_WEBHOOK_SECRET: "whsec_example",
      STRIPE_CURRENCY: " bdt ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_SECRET_KEY).toBe("sk_test_example");
      expect(result.data.STRIPE_WEBHOOK_SECRET).toBe("whsec_example");
      expect(result.data.STRIPE_CURRENCY).toBe("bdt");
    }
  });

  it("treats empty Stripe values as unset", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      STRIPE_SECRET_KEY: "  ",
      STRIPE_WEBHOOK_SECRET: "",
      STRIPE_CURRENCY: "",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_SECRET_KEY).toBeUndefined();
      expect(result.data.STRIPE_WEBHOOK_SECRET).toBeUndefined();
      expect(result.data.STRIPE_CURRENCY).toBeUndefined();
    }
  });

  it("accepts when both Stripe keys are absent", () => {
    const result = environmentSchema.safeParse(validEnvironment);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_SECRET_KEY).toBeUndefined();
      expect(result.data.STRIPE_WEBHOOK_SECRET).toBeUndefined();
    }
  });

  it("accepts when both Stripe keys are present", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      STRIPE_SECRET_KEY: "sk_test_example",
      STRIPE_WEBHOOK_SECRET: "whsec_example",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_SECRET_KEY).toBe("sk_test_example");
      expect(result.data.STRIPE_WEBHOOK_SECRET).toBe("whsec_example");
    }
  });

  it("rejects a Stripe secret key without a webhook secret", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      STRIPE_SECRET_KEY: "sk_test_example",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (candidate) => candidate.path[0] === "STRIPE_WEBHOOK_SECRET",
      );
      expect(issue).toBeDefined();
      expect(issue?.message).toContain("STRIPE_WEBHOOK_SECRET");
      expect(issue?.message).toContain("STRIPE_SECRET_KEY");
    }
  });

  it("accepts a webhook secret without a Stripe secret key", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      STRIPE_WEBHOOK_SECRET: "whsec_example",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_WEBHOOK_SECRET).toBe("whsec_example");
      expect(result.data.STRIPE_SECRET_KEY).toBeUndefined();
    }
  });

  it.each([
    { STRIPE_SECRET_KEY: "  ", STRIPE_WEBHOOK_SECRET: "" },
    { STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "   " },
  ])("treats whitespace-only Stripe keys as unset: %j", (stripeValues) => {
    const result = environmentSchema.safeParse({ ...validEnvironment, ...stripeValues });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.STRIPE_SECRET_KEY).toBeUndefined();
      expect(result.data.STRIPE_WEBHOOK_SECRET).toBeUndefined();
    }
  });

  it("still rejects invalid required environment configuration", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      MONGODB_URI: "",
    });

    expect(result.success).toBe(false);
  });
});
