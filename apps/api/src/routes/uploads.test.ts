import {
  API_ROUTES,
  PRODUCT_IMAGE_MAX_SIZE_BYTES,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../common/error-handler.js";
import { createImgbbService } from "../services/imgbb-service.js";
import {
  createProductImageUploadService,
  type ProductImageUploadService,
} from "../services/product-image-upload-service.js";
import { createUploadsRouter } from "./uploads.js";

const sellerId = "507f1f77bcf86cd799439012";
const buyerId = "507f1f77bcf86cd799439017";
const adminId = "507f1f77bcf86cd799439018";

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("pixelmart-thumbnail"),
]);
const JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from("pixelmart-preview"),
]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.alloc(4),
  Buffer.from("WEBP"),
  Buffer.from("pixelmart-preview"),
]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function imgbbSuccess(): Response {
  return jsonResponse({
    success: true,
    status: 200,
    data: {
      id: "imgbb-safe-id",
      url: "https://i.ibb.co/imgbb-safe-id/product.png",
      width: "1280",
      height: "720",
      delete_url: "https://ibb.co/delete/should-not-leak",
    },
  });
}

function createHarness(options: { apiKey?: string; imgbbResponse?: () => Response } = {}) {
  const fetchImpl = vi.fn(async () => (options.imgbbResponse ?? imgbbSuccess)());
  const imgbbService = createImgbbService({
    apiKey: "apiKey" in options ? options.apiKey : "test-imgbb-key",
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const service: ProductImageUploadService = createProductImageUploadService({ imgbbService });
  return { service, fetchImpl };
}

function createTestApp(service: ProductImageUploadService): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    const role = req.header("x-test-role");
    if (role === "seller" || role === "buyer" || role === "admin") {
      const defaultId = role === "seller" ? sellerId : role === "buyer" ? buyerId : adminId;
      const user: AuthenticatedUser = {
        id: req.header("x-test-user-id") ?? defaultId,
        name: "Test User",
        email: `${role}@example.com`,
        role,
        blocked: req.header("x-test-blocked") === "true",
      };
      req.authUser = user;
    }
    next();
  });

  const noopVerify = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();

  app.use(createUploadsRouter({ service, verifyToken: noopVerify }));
  app.use(errorHandler);
  return app;
}

function attachImage(
  app: express.Express,
  role: string,
  bytes: Buffer = PNG_BYTES,
  contentType = "image/png",
) {
  return request(app)
    .post(API_ROUTES.PRODUCTS.UPLOAD_IMAGE)
    .set("x-test-role", role)
    .attach("image", bytes, { filename: "product.png", contentType });
}

describe("product image upload route", () => {
  describe("authentication and authorization", () => {
    it("rejects unauthenticated upload requests", async () => {
      const { service, fetchImpl } = createHarness();
      const response = await request(createTestApp(service))
        .post(API_ROUTES.PRODUCTS.UPLOAD_IMAGE)
        .attach("image", PNG_BYTES, { filename: "product.png", contentType: "image/png" });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("rejects buyer and admin upload requests", async () => {
      for (const role of ["buyer", "admin"] as const) {
        const { service, fetchImpl } = createHarness();
        const response = await attachImage(createTestApp(service), role);

        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("FORBIDDEN");
        expect(fetchImpl).not.toHaveBeenCalled();
      }
    });

    it("rejects blocked sellers", async () => {
      const { service, fetchImpl } = createHarness();
      const response = await request(createTestApp(service))
        .post(API_ROUTES.PRODUCTS.UPLOAD_IMAGE)
        .set("x-test-role", "seller")
        .set("x-test-blocked", "true")
        .attach("image", PNG_BYTES, { filename: "product.png", contentType: "image/png" });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe("successful seller uploads", () => {
    it.each([
      ["PNG", PNG_BYTES, "image/png"],
      ["JPEG", JPEG_BYTES, "image/jpeg"],
      ["WebP", WEBP_BYTES, "image/webp"],
    ])(
      "uploads a supported %s image and returns safe metadata",
      async (_label, bytes, mimeType) => {
        const { service, fetchImpl } = createHarness();
        const response = await attachImage(createTestApp(service), "seller", bytes, mimeType);

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
          success: true,
          data: {
            image: {
              url: "https://i.ibb.co/imgbb-safe-id/product.png",
              storageKey: "imgbb/imgbb-safe-id",
              mimeType,
              size: bytes.length,
              width: 1280,
              height: 720,
            },
          },
        });
        expect(JSON.stringify(response.body)).not.toContain("delete_url");
        expect(JSON.stringify(response.body)).not.toContain("should-not-leak");
        expect(JSON.stringify(response.body)).not.toContain("test-imgbb-key");
        expect(fetchImpl).toHaveBeenCalledTimes(1);
      },
    );

    it("ignores client-provided seller identity", async () => {
      const { service, fetchImpl } = createHarness();
      const response = await request(createTestApp(service))
        .post(`${API_ROUTES.PRODUCTS.UPLOAD_IMAGE}?sellerId=someone-else`)
        .set("x-test-role", "seller")
        .set("x-test-user-id", sellerId)
        .field("sellerId", "attacker")
        .attach("image", PNG_BYTES, { filename: "product.png", contentType: "image/png" });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_IMAGE_UPLOAD");
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe("validation and failures", () => {
    it("rejects unsupported files even when the client spoofs an image MIME type", async () => {
      const { service, fetchImpl } = createHarness();
      const response = await attachImage(
        createTestApp(service),
        "seller",
        Buffer.from("this is not an image"),
        "image/png",
      );

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_IMAGE_TYPE");
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("rejects files larger than 5 MB", async () => {
      const { service, fetchImpl } = createHarness();
      const oversized = Buffer.alloc(PRODUCT_IMAGE_MAX_SIZE_BYTES + 1);
      PNG_BYTES.copy(oversized);

      const response = await attachImage(createTestApp(service), "seller", oversized, "image/png");

      expect(response.status).toBe(413);
      expect(response.body.error.code).toBe("IMAGE_TOO_LARGE");
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("requires an image file", async () => {
      const { service, fetchImpl } = createHarness();
      const response = await request(createTestApp(service))
        .post(API_ROUTES.PRODUCTS.UPLOAD_IMAGE)
        .set("x-test-role", "seller")
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("IMAGE_REQUIRED");
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("returns a safe error when ImgBB is not configured", async () => {
      const { service, fetchImpl } = createHarness({ apiKey: undefined });
      const response = await attachImage(createTestApp(service), "seller");

      expect(response.status).toBe(503);
      expect(response.body.error).toEqual({
        code: "IMAGE_UPLOAD_NOT_CONFIGURED",
        message: "Image uploads are not configured on the server yet.",
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("returns a safe error when ImgBB fails", async () => {
      const { service } = createHarness({
        imgbbResponse: () =>
          jsonResponse(
            { success: false, error: { message: "Upstream failure test-imgbb-key" } },
            500,
          ),
      });
      const response = await attachImage(createTestApp(service), "seller");

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe("IMAGE_UPLOAD_FAILED");
      expect(JSON.stringify(response.body)).not.toContain("test-imgbb-key");
      expect(JSON.stringify(response.body)).not.toContain("Upstream failure");
    });
  });
});
