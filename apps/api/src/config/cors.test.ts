import { describe, expect, it, vi } from "vitest";

vi.mock("./env.js", () => ({
  env: {
    NODE_ENV: "development",
    WEB_ORIGIN: ["http://localhost:3000"],
  },
}));

import { corsOptions } from "./cors.js";

describe("CORS configuration", () => {
  it("allows the Place Order idempotency header from localhost:3001", () => {
    expect(corsOptions.allowedHeaders).toContain("Idempotency-Key");

    const origin = vi.fn();
    if (typeof corsOptions.origin !== "function") {
      throw new Error("CORS origin callback was not configured");
    }
    corsOptions.origin("http://localhost:3001", origin);

    expect(origin).toHaveBeenCalledWith(null, true);
  });
});
