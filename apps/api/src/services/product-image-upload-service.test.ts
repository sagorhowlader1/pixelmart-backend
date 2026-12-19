import { describe, expect, it, vi } from "vitest";

import {
  createProductImageUploadService,
  detectProductImageMimeType,
} from "./product-image-upload-service.js";

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const WEBP_BYTES = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);

describe("product image file detection", () => {
  it("detects JPEG, PNG, and WebP from file signatures", () => {
    expect(detectProductImageMimeType(PNG_BYTES)).toBe("image/png");
    expect(detectProductImageMimeType(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectProductImageMimeType(WEBP_BYTES)).toBe("image/webp");
  });

  it("rejects unsupported files regardless of filename or client MIME type", () => {
    expect(detectProductImageMimeType(Buffer.from("plain text pretending to be PNG"))).toBeNull();
    expect(detectProductImageMimeType(Buffer.from("GIF89a"))).toBeNull();
    expect(detectProductImageMimeType(Buffer.alloc(0))).toBeNull();
  });
});

describe("product image upload service", () => {
  it("uploads validated bytes and returns public product image metadata", async () => {
    const imgbbService = {
      uploadImage: vi.fn(async () => ({
        id: "img123",
        url: "https://i.ibb.co/img123/preview.png",
        width: 1200,
        height: 900,
      })),
    };
    const service = createProductImageUploadService({ imgbbService });

    const result = await service.uploadImage({ buffer: PNG_BYTES, size: PNG_BYTES.length });

    expect(result).toEqual({
      url: "https://i.ibb.co/img123/preview.png",
      storageKey: "imgbb/img123",
      mimeType: "image/png",
      size: PNG_BYTES.length,
      width: 1200,
      height: 900,
    });
    expect(imgbbService.uploadImage).toHaveBeenCalledWith({ buffer: PNG_BYTES });
  });

  it("rejects missing, empty, oversized, and unsupported files before calling ImgBB", async () => {
    const imgbbService = { uploadImage: vi.fn() };
    const service = createProductImageUploadService({ imgbbService, maxSizeBytes: 8 });

    await expect(service.uploadImage({ buffer: Buffer.alloc(0), size: 0 })).rejects.toMatchObject({
      statusCode: 400,
      code: "IMAGE_REQUIRED",
    });

    const unsupported = Buffer.from("bad");
    await expect(
      service.uploadImage({ buffer: unsupported, size: unsupported.length }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_IMAGE_TYPE",
    });

    await expect(
      service.uploadImage({ buffer: PNG_BYTES, size: PNG_BYTES.length }),
    ).rejects.toMatchObject({
      statusCode: 413,
      code: "IMAGE_TOO_LARGE",
    });

    expect(imgbbService.uploadImage).not.toHaveBeenCalled();
  });

  it("rejects invalid ImgBB results safely", async () => {
    const service = createProductImageUploadService({
      imgbbService: {
        uploadImage: vi.fn(async () => ({
          id: "",
          url: "not-a-url",
        })),
      },
    });

    await expect(
      service.uploadImage({ buffer: PNG_BYTES, size: PNG_BYTES.length }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "IMAGE_UPLOAD_FAILED",
    });
  });
});
