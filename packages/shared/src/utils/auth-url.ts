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

const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"] as const;

/**
 * Expands HTTP(S) loopback origins to every equivalent loopback hostname
 * (`localhost`, `127.0.0.1`, and IPv6 `[::1]`) and canonicalizes configured
 * origins via URL parsing. This keeps local development working regardless of
 * which loopback alias the browser uses, without allowing unrelated origins.
 */
export function withLoopbackOriginVariants(origins: readonly string[]): string[] {
  const result = new Set<string>();

  for (const origin of origins) {
    const value = origin.trim();
    if (!value) {
      continue;
    }

    let url: URL;
    try {
      url = new URL(value);
    } catch {
      // Preserve non-URL entries for callers that support custom patterns.
      result.add(value);
      continue;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      result.add(value);
      continue;
    }

    const canonicalOrigin = url.origin;
    result.add(canonicalOrigin);

    if (!(LOOPBACK_HOSTNAMES as readonly string[]).includes(url.hostname)) {
      continue;
    }

    for (const hostname of LOOPBACK_HOSTNAMES) {
      const variant = new URL(canonicalOrigin);
      variant.hostname = hostname;
      result.add(variant.origin);
    }
  }

  return Array.from(result);
}

/**
 * Adds the alternate local web port used by Next.js when port 3000 is occupied.
 * This expansion applies only to development/test environments; production callers
 * receive the original loopback variants and must explicitly configure origins.
 */
export function withLocalDevelopmentOrigins(origins: readonly string[], nodeEnv: string): string[] {
  const result = withLoopbackOriginVariants(origins);

  if (nodeEnv !== "development" && nodeEnv !== "test") {
    return result;
  }

  const loopbackHostnames = new Set<string>();
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      if (
        url.protocol === "http:" &&
        (LOOPBACK_HOSTNAMES as readonly string[]).includes(url.hostname)
      ) {
        for (const loopbackHostname of LOOPBACK_HOSTNAMES) {
          loopbackHostnames.add(loopbackHostname);
        }
      }
    } catch {
      // Ignore entries that are not origins; withLoopbackOriginVariants handles them separately.
    }
  }

  if (loopbackHostnames.size === 0) {
    return result;
  }

  const output = new Set(result);
  for (const hostname of loopbackHostnames) {
    for (const port of ["3000", "3001"]) {
      const formattedHostname = hostname === "[::1]" ? "[::1]" : hostname;
      output.add(`http://${formattedHostname}:${port}`);
    }
  }

  return Array.from(output);
}
