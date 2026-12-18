import { describe, expect, it } from "vitest";

import {
  sellerApplicationCreateSchema,
  sellerApplicationRejectSchema,
} from "./seller-application.js";

const validApplication = {
  storeName: "Ava Studio",
  storeDescription: "Curated design assets and templates for independent creators.",
  category: "design",
  contactEmail: "Ava@Example.com",
  contactPhone: "",
  storeUrl: "",
};

describe("seller application schemas", () => {
  it("accepts valid store details and normalizes the contact email", () => {
    const parsed = sellerApplicationCreateSchema.parse(validApplication);

    expect(parsed.storeName).toBe("Ava Studio");
    expect(parsed.contactEmail).toBe("ava@example.com");
    expect(parsed.contactPhone).toBeUndefined();
    expect(parsed.storeUrl).toBeUndefined();
  });

  it("rejects missing store information and invalid URLs", () => {
    const result = sellerApplicationCreateSchema.safeParse({
      ...validApplication,
      storeName: "A",
      storeUrl: "not-a-url",
    });

    expect(result.success).toBe(false);
  });

  it("requires a meaningful rejection reason", () => {
    expect(sellerApplicationRejectSchema.safeParse({ reason: "bad" }).success).toBe(false);
    expect(sellerApplicationRejectSchema.safeParse({ reason: "Please add a clearer store description." }).success).toBe(
      true,
    );
  });
});
