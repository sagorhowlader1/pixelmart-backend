import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import { createJwtVerifier } from "./jwt.js";

const issuer = "http://127.0.0.1:3000";
const audience = "http://127.0.0.1:3000";

describe("JWT verification", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let publicKey: Awaited<ReturnType<typeof generateKeyPair>>["publicKey"];

  beforeAll(async () => {
    const keyPair = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
    privateKey = keyPair.privateKey;
    publicKey = keyPair.publicKey;
  });

  async function sign(options: {
    issuer: string;
    audience: string;
    subject?: string;
    expiresIn?: number;
  }): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const expiration = options.expiresIn ?? 900;

    return new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setIssuedAt(now - 10)
      .setExpirationTime(now + expiration)
      .setIssuer(options.issuer)
      .setAudience(options.audience)
      .setSubject(options.subject ?? "user-1")
      .sign(privateKey);
  }

  async function createVerifier() {
    const jwk = await exportJWK(publicKey);
    return createJwtVerifier(
      { issuer, audience },
      createLocalJWKSet({ keys: [{ ...jwk, kid: "test-key", alg: "EdDSA", use: "sig" }] }),
    );
  }

  it("accepts a signed, current token with the expected issuer and audience", async () => {
    const verifier = await createVerifier();
    const token = await sign({ issuer, audience });

    await expect(verifier(token)).resolves.toEqual({ sub: "user-1" });
  });

  it("rejects a token with the wrong issuer", async () => {
    const verifier = await createVerifier();
    const token = await sign({ issuer: "https://evil.example", audience });

    await expect(verifier(token)).rejects.toThrow("Invalid or expired API token");
  });

  it("rejects a token with the wrong audience", async () => {
    const verifier = await createVerifier();
    const token = await sign({ issuer, audience: "https://other-service.example" });

    await expect(verifier(token)).rejects.toThrow("Invalid or expired API token");
  });

  it("rejects an expired token", async () => {
    const verifier = await createVerifier();
    const token = await sign({ issuer, audience, expiresIn: -60 });

    await expect(verifier(token)).rejects.toThrow("Invalid or expired API token");
  });
});
