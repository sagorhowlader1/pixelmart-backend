interface AuthUrlEnvironment {
  BETTER_AUTH_URL?: string | undefined;
  WEB_ORIGIN: string | string[];
}

export function getAuthBaseUrl(environment: AuthUrlEnvironment): string {
  const configured = environment.BETTER_AUTH_URL;
  const fallback = Array.isArray(environment.WEB_ORIGIN)
    ? environment.WEB_ORIGIN[0]
    : environment.WEB_ORIGIN;
  const value = (configured ?? fallback ?? "").trim().replace(/\/+$/, "");

  if (!value) {
    throw new Error("Set BETTER_AUTH_URL or WEB_ORIGIN to a valid HTTP(S) URL");
  }

  return value;
}

/**
 * Expands localhost/127.0.0.1 HTTP(S) origins to include both hostnames.
 * This keeps local development working regardless of which loopback name is used,
 * without allowing unrelated origins.
 */
export function withLoopbackOriginVariants(origins: readonly string[]): string[] {
  const result = new Set<string>();

  for (const origin of origins) {
    result.add(origin);

    try {
      const url = new URL(origin);
      const isLocalHttp =
        (url.protocol === "http:" || url.protocol === "https:") &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1");

      if (!isLocalHttp) {
        continue;
      }

      const variant = new URL(url.toString());
      variant.hostname = url.hostname === "localhost" ? "127.0.0.1" : "localhost";
      result.add(variant.origin);
    } catch {
      // Keep only valid configured origins.
    }
  }

  return Array.from(result);
}
