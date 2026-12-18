import { describe, expect, it } from "vitest";

import { DEFAULT_USER_ROLE } from "../constants/auth.js";
import { parseRegistrationInput, registrationSchema, toBetterAuthSignUpInput } from "./auth.js";
import { resolveSafeCallbackUrl } from "../utils/callback-url.js";

describe("registration validation", () => {
  const validInput = {
    name: "Ava Maker",
    email: "AVA@example.com",
    password: "StrongPass1",
    confirmPassword: "StrongPass1",
  };

  it("accepts a valid registration", () => {
    const result = registrationSchema.safeParse(validInput);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("ava@example.com");
    }
  });

  it.each([
    ["too short", "Ab1"],
    ["missing uppercase", "lowercase1"],
    ["missing lowercase", "UPPERCASE1"],
  ])("rejects an invalid password: %s", (_label, password) => {
    const result = registrationSchema.safeParse({
      ...validInput,
      password,
      confirmPassword: password,
    });

    expect(result.success).toBe(false);
  });

  it("rejects a confirmation mismatch", () => {
    const result = registrationSchema.safeParse({
      ...validInput,
      confirmPassword: "Different1",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "confirmPassword")).toBe(true);
    }
  });

  it("always defaults new users to Buyer and ignores a public role", () => {
    const registration = parseRegistrationInput({ ...validInput, role: "admin", blocked: false });

    expect(registration.role).toBe(DEFAULT_USER_ROLE);
    expect(toBetterAuthSignUpInput(registration)).not.toHaveProperty("role");
    expect(toBetterAuthSignUpInput(registration)).not.toHaveProperty("blocked");
  });
});

describe("safe callback URLs", () => {
  const baseUrl = "http://127.0.0.1:3000";

  it("keeps internal paths", () => {
    expect(resolveSafeCallbackUrl("/profile?tab=security#details", baseUrl)).toBe(
      "/profile?tab=security#details",
    );
  });

  it("keeps same-origin absolute URLs as internal paths", () => {
    expect(resolveSafeCallbackUrl(`${baseUrl}/profile`, baseUrl)).toBe("/profile");
  });

  it.each([
    "https://evil.example/profile",
    "//evil.example/profile",
    "javascript:alert(1)",
    "/\\evil.example",
    "",
  ])("rejects unsafe callback: %s", (value) => {
    expect(resolveSafeCallbackUrl(value, baseUrl)).toBe("/profile");
  });
});
