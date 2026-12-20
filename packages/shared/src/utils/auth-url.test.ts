import { describe, expect, it } from "vitest";

import {
  getAuthBaseUrl,
  withLocalDevelopmentOrigins,
  withLoopbackOriginVariants,
} from "./auth-url.js";

describe("getAuthBaseUrl", () => {
  it("prefers BETTER_AUTH_URL and strips trailing slashes", () => {
    expect(
      getAuthBaseUrl({
        BETTER_AUTH_URL: "http://localhost:3000/",
        WEB_ORIGIN: "http://127.0.0.1:3000",
      }),
    ).toBe("http://localhost:3000");
  });

  it("falls back to the first WEB_ORIGIN entry", () => {
    expect(
      getAuthBaseUrl({
        WEB_ORIGIN: ["http://127.0.0.1:3000/", "http://localhost:3000"],
      }),
    ).toBe("http://127.0.0.1:3000");
  });
});

describe("withLoopbackOriginVariants", () => {
  it("expands localhost to IPv4 and IPv6 loopback variants", () => {
    expect(withLoopbackOriginVariants(["http://localhost:3000"])).toEqual([
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    ]);
  });

  it("expands 127.0.0.1 to localhost and IPv6 loopback variants", () => {
    expect(withLoopbackOriginVariants(["http://127.0.0.1:3000"])).toEqual([
      "http://127.0.0.1:3000",
      "http://localhost:3000",
      "http://[::1]:3000",
    ]);
  });

  it("expands IPv6 loopback to the other loopback hostnames", () => {
    expect(withLoopbackOriginVariants(["http://[::1]:3000"])).toEqual([
      "http://[::1]:3000",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ]);
  });

  it("canonicalizes trailing slashes, paths, and uppercase hosts", () => {
    expect(withLoopbackOriginVariants(["http://LOCALHOST:3000/register"])).toEqual([
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    ]);
  });

  it("keeps HTTPS loopback origins on HTTPS", () => {
    expect(withLoopbackOriginVariants(["https://localhost:3443"])).toEqual([
      "https://localhost:3443",
      "https://127.0.0.1:3443",
      "https://[::1]:3443",
    ]);
  });

  it("does not expand or trust non-loopback origins", () => {
    expect(
      withLoopbackOriginVariants(["https://pixelmart.example/path", "http://192.168.1.103:3000"]),
    ).toEqual(["https://pixelmart.example", "http://192.168.1.103:3000"]);
  });

  it("deduplicates repeated origins and ignores blank values", () => {
    expect(
      withLoopbackOriginVariants(["http://localhost:3000/", "http://127.0.0.1:3000", "   "]),
    ).toEqual(["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]);
  });
});

describe("withLocalDevelopmentOrigins", () => {
  it("supports localhost ports 3000 and 3001 in development", () => {
    expect(withLocalDevelopmentOrigins(["http://localhost:3000"], "development")).toEqual(
      expect.arrayContaining([
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "http://[::1]:3000",
        "http://[::1]:3001",
      ]),
    );
  });

  it("does not add the development fallback port in production", () => {
    expect(withLocalDevelopmentOrigins(["http://localhost:3000"], "production")).not.toContain(
      "http://localhost:3001",
    );
  });

  it("does not add development ports for non-loopback origins", () => {
    expect(withLocalDevelopmentOrigins(["https://pixelmart.example"], "development")).not.toContain(
      "http://localhost:3001",
    );
  });
});
