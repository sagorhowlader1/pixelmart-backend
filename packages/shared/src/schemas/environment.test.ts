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

  it("still rejects invalid required environment configuration", () => {
    const result = environmentSchema.safeParse({
      ...validEnvironment,
      MONGODB_URI: "",
    });

    expect(result.success).toBe(false);
  });
});
