import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import type { PublicCreator } from "@pixelmart/shared";

import { errorHandler } from "../common/error-handler.js";
import { createCreatorsRouter } from "./creators.js";
import type { CreatorService } from "../services/creator-service.js";

const creator = (overrides: Partial<PublicCreator> = {}): PublicCreator => ({
  id: "507f1f77bcf86cd799439011",
  displayName: "Ava Seller",
  profileImage: "https://example.com/ava.png",
  publishedProductCount: 12,
  ...overrides,
});

function serviceStub(
  overrides: Partial<CreatorService> = {},
): CreatorService {
  return {
    listFeatured: vi.fn(async () => [creator()]),
    ...overrides,
  };
}

function createTestApp(service: CreatorService): express.Express {
  const app = express();
  app.use(createCreatorsRouter({ service }));
  app.use(errorHandler);
  return app;
}

describe("creators routes", () => {
  it("returns featured creators with 200 and the public shape", async () => {
    const service = serviceStub();
    const app = createTestApp(service);

    const response = await request(app).get("/api/creators");

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.creators).toEqual([
      {
        id: "507f1f77bcf86cd799439011",
        displayName: "Ava Seller",
        profileImage: "https://example.com/ava.png",
        publishedProductCount: 12,
      },
    ]);
    expect(response.body.data.limit).toBe(6);
    expect(service.listFeatured).toHaveBeenCalledWith(6);
  });

  it("passes a valid limit through", async () => {
    const service = serviceStub();
    const app = createTestApp(service);

    const response = await request(app).get("/api/creators?limit=3");

    expect(response.status).toBe(200);
    expect(response.body.data.limit).toBe(3);
    expect(service.listFeatured).toHaveBeenCalledWith(3);
  });

  it("rejects limits above the maximum", async () => {
    const service = serviceStub();
    const app = createTestApp(service);

    const response = await request(app).get("/api/creators?limit=7");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(service.listFeatured).not.toHaveBeenCalled();
  });

  it("rejects non-positive and non-integer limits", async () => {
    const service = serviceStub();
    const app = createTestApp(service);

    for (const limit of ["0", "-1", "1.5", "abc"]) {
      const response = await request(app).get(`/api/creators?limit=${limit}`);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(service.listFeatured).not.toHaveBeenCalled();
  });

  it("rejects unknown query parameters", async () => {
    const service = serviceStub();
    const app = createTestApp(service);

    const response = await request(app).get("/api/creators?foo=bar");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(service.listFeatured).not.toHaveBeenCalled();
  });

  it("does not expose private fields", async () => {
    const service = serviceStub({
      listFeatured: vi.fn(async () => [
        creator({
          id: "507f1f77bcf86cd799439022",
          displayName: "Bob Builder",
          profileImage: null,
          publishedProductCount: 1,
        }),
      ]),
    });
    const app = createTestApp(service);

    const response = await request(app).get("/api/creators");

    expect(response.status).toBe(200);
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("@example.com");
    expect(serialized).not.toContain("sellerId");
    expect(serialized).not.toContain("role");
    expect(response.body.data.creators[0]).not.toHaveProperty("email");
    expect(response.body.data.creators[0]).not.toHaveProperty("sellerId");
  });
});