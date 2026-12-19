import { ApiError } from "../common/api-error.js";

const IMGBB_UPLOAD_URL = "https://api.imgbb.com/1/upload";
const DEFAULT_TIMEOUT_MS = 15_000;

export interface ImgbbUploadInput {
  buffer: Buffer;
}

export interface ImgbbUploadResult {
  id: string;
  url: string;
  width?: number;
  height?: number;
}

export interface ImgbbService {
  uploadImage(input: ImgbbUploadInput): Promise<ImgbbUploadResult>;
}

export interface ImgbbServiceDependencies {
  apiKey: string | undefined;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function uploadNotConfigured(): ApiError {
  return new ApiError(
    503,
    "IMAGE_UPLOAD_NOT_CONFIGURED",
    "Image uploads are not configured on the server yet.",
  );
}

function uploadFailed(): ApiError {
  return new ApiError(
    502,
    "IMAGE_UPLOAD_FAILED",
    "The image upload service is unavailable. Try again.",
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function parsePositiveDimension(value: unknown): number | undefined {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }

  return Math.max(1, Math.round(parsed));
}

function parseHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

function parseImgbbResponse(payload: unknown): ImgbbUploadResult {
  const root = asRecord(payload);
  if (!root || root.success !== true) {
    throw uploadFailed();
  }

  const data = asRecord(root.data);
  if (!data) {
    throw uploadFailed();
  }

  const id = typeof data.id === "string" ? data.id.trim() : "";
  const image = asRecord(data.image);
  const url = parseHttpUrl(data.url) ?? parseHttpUrl(data.display_url) ?? parseHttpUrl(image?.url);

  if (!id || !url) {
    throw uploadFailed();
  }

  const width = parsePositiveDimension(data.width);
  const height = parsePositiveDimension(data.height);

  return {
    id,
    url,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}

/**
 * Reusable server-side ImgBB client. The API key is only sent to ImgBB and is never
 * returned, logged, or included in error messages. Callers must supply server-validated
 * public image bytes (never private product files).
 */
export function createImgbbService(dependencies: ImgbbServiceDependencies): ImgbbService {
  const apiKey = dependencies.apiKey?.trim();
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const timeoutMs = dependencies.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async uploadImage({ buffer }) {
      if (!apiKey) {
        throw uploadNotConfigured();
      }

      if (!fetchImpl) {
        throw uploadFailed();
      }

      const formData = new FormData();
      formData.append("image", buffer.toString("base64"));

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchImpl(`${IMGBB_UPLOAD_URL}?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        let payload: unknown = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }

        if (!response.ok) {
          throw uploadFailed();
        }

        return parseImgbbResponse(payload);
      } catch (error) {
        if (error instanceof ApiError) {
          throw error;
        }

        throw uploadFailed();
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
