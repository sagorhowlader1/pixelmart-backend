import { describe, expect, it } from "vitest";

import { categoryCreateSchema, categoryUpdateSchema } from "./category.js";
import { toCategoryNameKey, toCategorySlug } from "../utils/category.js";

describe("category schemas", () => {
  it("accepts valid input and normalizes the slug", () => {
    const parsed = categoryCreateSchema.parse({
      name: "  Digital Art  ",
      slug: " Digital-Art ",
      description: " Assets for makers ",
    });

    expect(parsed.name).toBe("Digital Art");
    expect(parsed.slug).toBe("digital-art");
    expect(parsed.description).toBe("Assets for makers");
  });

  it("allows the slug to be omitted or blank", () => {
    expect(categoryCreateSchema.parse({ name: "Digital Art", slug: "" }).slug).toBeUndefined();
    expect(categoryCreateSchema.parse({ name: "Digital Art" }).slug).toBeUndefined();
  });

  it("rejects invalid names, slugs, descriptions, and unknown fields", () => {
    expect(categoryCreateSchema.safeParse({ name: "D" }).success).toBe(false);
    expect(categoryCreateSchema.safeParse({ name: "Digital Art", slug: "Bad Slug" }).success).toBe(
      false,
    );
    expect(
      categoryCreateSchema.safeParse({ name: "Digital Art", description: "x".repeat(501) }).success,
    ).toBe(false);
    expect(categoryCreateSchema.safeParse({ name: "Digital Art", role: "admin" }).success).toBe(
      false,
    );
  });

  it("requires at least one meaningful update field", () => {
    expect(categoryUpdateSchema.safeParse({}).success).toBe(false);
    expect(categoryUpdateSchema.safeParse({ slug: "" }).success).toBe(false);
    expect(categoryUpdateSchema.safeParse({ active: false }).success).toBe(true);
    expect(categoryUpdateSchema.safeParse({ name: "New Name", slug: "" }).success).toBe(true);
  });

  it("derives URL-safe slugs and case-insensitive name keys", () => {
    expect(toCategorySlug("Hello, World! 2026")).toBe("hello-world-2026");
    expect(toCategorySlug("!!!")).toBe("");
    expect(toCategoryNameKey("  Digital Art ")).toBe("digital art");
  });
});
