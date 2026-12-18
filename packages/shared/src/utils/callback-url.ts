const DEFAULT_CALLBACK_URL = "/profile";

/**
 * Resolves an open-redirect-safe internal return path.
 * External origins, protocol-relative URLs, and backslash tricks fall back.
 */
export function resolveSafeCallbackUrl(
  value: string | null | undefined,
  baseUrl: string,
  fallback: string = DEFAULT_CALLBACK_URL,
): string {
  if (typeof value !== "string") {
    return fallback;
  }

  const candidate = value.trim();

  if (!candidate || candidate.startsWith("//") || candidate.includes("\\")) {
    return fallback;
  }

  try {
    const base = new URL(baseUrl);
    const target = new URL(candidate, base);

    if (target.origin !== base.origin || !["http:", "https:"].includes(target.protocol)) {
      return fallback;
    }

    const path = `${target.pathname}${target.search}${target.hash}`;
    return path.startsWith("/") ? path : fallback;
  } catch {
    return fallback;
  }
}
