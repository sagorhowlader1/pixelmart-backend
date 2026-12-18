import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

import { authJwtConfig } from "./auth.js";

export interface JwtVerifierConfig {
  issuer: string;
  audience: string;
}

export interface VerifiedJwt {
  sub: string;
}

/**
 * Verifies signature, issuer, audience, and expiration through the JWT plugin JWKS.
 */
export function createJwtVerifier(
  config: JwtVerifierConfig,
  keyResolver: JWTVerifyGetKey,
): (token: string) => Promise<VerifiedJwt> {
  return async (token: string): Promise<VerifiedJwt> => {
    try {
      const { payload } = await jwtVerify(token, keyResolver, {
        issuer: config.issuer,
        audience: config.audience,
      });

      if (!payload.sub) {
        throw new Error("Token is missing a subject");
      }

      return { sub: payload.sub };
    } catch {
      throw new Error("Invalid or expired API token");
    }
  };
}

const remoteJwks = createRemoteJWKSet(new URL(authJwtConfig.jwksUrl));

export const verifyJwt = createJwtVerifier(authJwtConfig, remoteJwks);
