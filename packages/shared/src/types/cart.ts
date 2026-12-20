/** Safe product summary attached to a cart line item. Internal seller and file data is excluded. */
export interface CartProductSummary {
  id: string;
  name: string;
  slug: string;
  thumbnail: {
    url: string;
    alt?: string;
    width?: number;
    height?: number;
  };
  regularPrice: number;
  discountPrice: number | null;
  fileType: string;
}

/**
 * Cart line item view. Prices and totals are always computed server-side from the stored
 * product; unavailable or unpublished products are flagged instead of exposing stale data.
 */
export interface CartItemView {
  productId: string;
  quantity: number;
  available: boolean;
  product: CartProductSummary | null;
  unitPrice: number | null;
  lineTotal: number | null;
  addedAt: string;
  updatedAt: string;
}

export interface CartView {
  items: CartItemView[];
  /** Total quantity across all cart line items, including unavailable ones. */
  itemCount: number;
  /** Original regular-price subtotal, before discounts, rounded to two decimals. */
  subtotal: number;
  /** Total savings from valid regular/discount price pairs. */
  discount?: number;
  /** Authoritative payable total after discounts. */
  total?: number;
  /** Server-settled currency for this cart. */
  currency?: string;
  hasUnavailableItems: boolean;
  updatedAt: string | null;
}

export interface CartAddItemInput {
  productId: string;
  quantity?: number;
}

export interface CartUpdateItemInput {
  quantity: number;
}
