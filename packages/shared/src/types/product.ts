import type { ProductStatus } from "../constants/product.js";

/** Public image metadata. Images may be served from public storage such as ImgBB. */
export interface ProductImageMetadata {
  url: string;
  storageKey: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  alt?: string;
}

/**
 * Private digital file metadata. Only the private storage key/identifier is stored;
 * public URLs and file binaries are never stored in MongoDB.
 */
export interface ProductDigitalFileMetadata {
  storageKey: string;
  originalName?: string;
  mimeType?: string;
  size?: number;
}

/** Public-facing digital file summary; private storage identifiers are never exposed. */
export interface ProductDigitalFileSummary {
  originalName?: string;
  mimeType?: string;
  size?: number;
}

export interface ProductImageUploadResponse {
  image: ProductImageMetadata;
}

export interface ProductView {
  id: string;
  sellerId: string;
  categoryId: string;
  name: string;
  slug: string;
  shortDescription: string;
  fullDescription: string;
  thumbnail: ProductImageMetadata;
  previewImages: ProductImageMetadata[];
  digitalFile: ProductDigitalFileSummary;
  regularPrice: number;
  discountPrice?: number | null;
  tags: string[];
  fileType: string;
  fileSize: number;
  status: ProductStatus;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}
