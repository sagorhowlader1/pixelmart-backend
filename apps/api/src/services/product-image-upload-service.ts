import {
  PRODUCT_IMAGE_MAX_SIZE_BYTES,
  productImageMetadataSchema,
  type ProductImageMetadata,
  type ProductImageMimeType,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { ImgbbService } from "./imgbb-service.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface UploadedImageFile {
  buffer: Buffer;
  size?: number;
}

export interface ProductImageUploadService {
  uploadImage(file: UploadedImageFile): Promise<ProductImageMetadata>;
}

export interface ProductImageUploadServiceDependencies {
  imgbbService: Pick<ImgbbService, "uploadImage">;
  maxSizeBytes?: number;
}

/**
 * Detects the supported raster image type from file signatures instead of trusting the
 * client-supplied multipart MIME type or filename.
 */
export function detectProductImageMimeType(buffer: Buffer): ProductImageMimeType | null {
  if (
    buffer.length >= PNG_SIGNATURE.length &&
    buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  ) {
    return "image/png";
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export function createProductImageUploadService(
  dependencies: ProductImageUploadServiceDependencies,
): ProductImageUploadService {
  const maxSizeBytes = dependencies.maxSizeBytes ?? PRODUCT_IMAGE_MAX_SIZE_BYTES;

  return {
    async uploadImage(file) {
      if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        throw new ApiError(400, "IMAGE_REQUIRED", "Choose an image file to upload.");
      }

      const size = file.buffer.length;
      if (size > maxSizeBytes) {
        throw new ApiError(413, "IMAGE_TOO_LARGE", "Image must be 5 MB or smaller.");
      }

      const mimeType = detectProductImageMimeType(file.buffer);
      if (!mimeType) {
        throw new ApiError(
          400,
          "INVALID_IMAGE_TYPE",
          "Only JPEG, PNG, and WebP images are supported.",
        );
      }

      const uploaded = await dependencies.imgbbService.uploadImage({ buffer: file.buffer });
      const candidate = {
        url: uploaded.url,
        storageKey: `imgbb/${uploaded.id}`,
        mimeType,
        size,
        ...(uploaded.width !== undefined ? { width: uploaded.width } : {}),
        ...(uploaded.height !== undefined ? { height: uploaded.height } : {}),
      };

      const parsed = productImageMetadataSchema.safeParse(candidate);
      if (!parsed.success) {
        throw new ApiError(
          502,
          "IMAGE_UPLOAD_FAILED",
          "The image upload service returned an invalid response. Try again.",
        );
      }

      return parsed.data;
    },
  };
}
