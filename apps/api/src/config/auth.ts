import { getAuthBaseUrl } from "@pixelmart/shared";

import { env } from "./env.js";

const authBaseUrl = getAuthBaseUrl(env);

export const authJwtConfig = {
  issuer: authBaseUrl,
  audience: authBaseUrl,
  jwksUrl: `${authBaseUrl}/api/auth/jwks`,
} as const;
