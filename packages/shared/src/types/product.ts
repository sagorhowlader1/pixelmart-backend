import type { ProductStatus, PublicProductSort } from "../constants/product.js";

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

/** Safe public thumbnail metadata. Internal image storage identifiers are excluded. */
export interface PublicProductThumbnail {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

/**
 * Public catalog product summary. Seller identity, moderation fields, private digital file
 * metadata, and storage keys are intentionally never included.
 */
export interface PublicProductSummary {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  shortDescription: string;
  thumbnail: PublicProductThumbnail;
  regularPrice: number;
  discountPrice: number | null;
  /** Seller display name, when the public listing enriched it. */
  sellerName?: string | null;
  tags: string[];
  fileType: string;
  createdAt: string;
}

/** Public creator summary for homepage showcases. Excludes email and internal data. */
export interface PublicCreator {
  id: string;
  displayName: string;
  profileImage: string | null;
  publishedProductCount: number;
}

export interface PublicCreatorListData {
  creators: PublicCreator[];
  limit: number;
}

/** Validated, normalized public catalog query used by services and API clients. */
export interface PublicProductListQuery {
  search?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: PublicProductSort;
  page?: number;
  limit?: number;
}

/** Public catalog response. Pagination metadata is returned alongside the products. */
export interface PublicProductListResult {
  products: PublicProductSummary[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminProductSellerSummary {
  id: string;
  name: string;
  email: string;
}

export interface AdminProductCategorySummary {
  id: string;
  name: string;
  slug: string;
  active: boolean;
}

/** Safe pending-product summary for the admin moderation queue. */
export interface AdminProductSummary {
  id: string;
  sellerId: string;
  seller: AdminProductSellerSummary | null;
  categoryId: string;
  category: AdminProductCategorySummary | null;
  name: string;
  slug: string;
  thumbnail: ProductImageMetadata;
  regularPrice: number;
  discountPrice?: number | null;
  status: ProductStatus;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Admin review detail. Digital file storage identifiers are intentionally excluded. */
export interface AdminProductView extends ProductView {
  seller: AdminProductSellerSummary | null;
  category: AdminProductCategorySummary | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
}
