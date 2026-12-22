import { beforeEach, describe, expect, it, vi } from "vitest";

const mockedEnv = vi.hoisted(() => ({
  env: {
    AI_API_KEY: undefined as string | undefined,
  },
}));

vi.mock("./env.js", () => ({
  env: mockedEnv.env,
}));

describe("AI client configuration", () => {
  beforeEach(() => {
    mockedEnv.env.AI_API_KEY = undefined;
    vi.resetModules();
  });

  it("isAiConfigured returns false when AI_API_KEY is absent", async () => {
    const { isAiConfigured } = await import("./ai.js");
    expect(isAiConfigured()).toBe(false);
  });

  it("isAiConfigured returns true when AI_API_KEY is set", async () => {
    mockedEnv.env.AI_API_KEY = "fake-ai-key";
    const { isAiConfigured } = await import("./ai.js");
    expect(isAiConfigured()).toBe(true);
  });

  it("getAiClient throws AI_NOT_CONFIGURED when AI_API_KEY is absent", async () => {
    const { getAiClient } = await import("./ai.js");
    let caught: Error | null = null;
    try {
      getAiClient();
    } catch (error) {
      caught = error as Error;
    }
    expect(caught).not.toBeNull();
    expect((caught as { code?: string }).code).toBe("AI_NOT_CONFIGURED");
  });

  it("getAiClient returns a client when AI_API_KEY is set", async () => {
    mockedEnv.env.AI_API_KEY = "fake-ai-key";
    const { getAiClient } = await import("./ai.js");
    const client = getAiClient();
    expect(client).toBeDefined();
    expect(getAiClient()).toBe(client);
  });
});
