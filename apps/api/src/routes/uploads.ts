import {
  API_ROUTES,
  PRODUCT_IMAGE_MAX_SIZE_BYTES,
  PRODUCT_IMAGE_UPLOAD_FIELD_NAME,
  type ApiSuccessPayload,
  type ProductImageMetadata,
} from "@pixelmart/shared";
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import multer from "multer";

import { ApiError } from "../common/api-error.js";
import { env } from "../config/env.js";
import { verifySeller } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { createImgbbService } from "../services/imgbb-service.js";
import {
  createProductImageUploadService,
  type ProductImageUploadService,
} from "../services/product-image-upload-service.js";

interface UploadsRouterDependencies {
  verifyToken?: RequestHandler;
  service?: ProductImageUploadService;
}

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: PRODUCT_IMAGE_MAX_SIZE_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
  },
});

function handleSingleImageUpload(request: Request, response: Response, next: NextFunction): void {
  imageUpload.single(PRODUCT_IMAGE_UPLOAD_FIELD_NAME)(request, response, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new ApiError(413, "IMAGE_TOO_LARGE", "Image must be 5 MB or smaller."));
        return;
      }

      next(
        new ApiError(400, "INVALID_IMAGE_UPLOAD", "Upload one image file using the image field."),
      );
      return;
    }

    next(new ApiError(400, "INVALID_IMAGE_UPLOAD", "The image upload request is invalid."));
  });
}

function defaultService(): ProductImageUploadService {
  return createProductImageUploadService({
    imgbbService: createImgbbService({ apiKey: env.IMGBB_API_KEY }),
  });
}

/** Authenticated seller-only product image uploads (thumbnails and preview images). */
export function createUploadsRouter(dependencies: UploadsRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service = dependencies.service ?? defaultService();

  router.post(
    API_ROUTES.PRODUCTS.UPLOAD_IMAGE,
    verifyAccessToken,
    verifySeller,
    handleSingleImageUpload,
    async (request: Request, response: Response) => {
      const file = request.file;

      if (!file) {
        throw new ApiError(400, "IMAGE_REQUIRED", "Choose an image file to upload.");
      }

      const image: ProductImageMetadata = await service.uploadImage({
        buffer: file.buffer,
        size: file.size,
      });
      const payload: ApiSuccessPayload<{ image: ProductImageMetadata }> = {
        success: true,
        data: { image },
      };

      response.status(201).json(payload);
    },
  );

  return router;
}

export const uploadsRouter = createUploadsRouter();
