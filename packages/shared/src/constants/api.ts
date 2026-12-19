export const API_ROUTES = {
  HEALTH: "/health",
  PROTECTED: {
    ME: "/api/protected/me",
    ADMIN: "/api/protected/admin",
    SELLER: "/api/protected/seller",
    BUYER: "/api/protected/buyer",
  },
  CATEGORIES: {
    LIST: "/api/categories",
    ADMIN_LIST: "/api/admin/categories",
    ADMIN_BY_ID: "/api/admin/categories/:id",
  },
  SELLER_APPLICATIONS: {
    MINE: "/api/seller-applications/mine",
    SUBMIT: "/api/seller-applications",
    BY_ID: "/api/seller-applications/:id",
    ADMIN_LIST: "/api/admin/seller-applications",
    ADMIN_BY_ID: "/api/admin/seller-applications/:id",
    ADMIN_APPROVE: "/api/admin/seller-applications/:id/approve",
    ADMIN_REJECT: "/api/admin/seller-applications/:id/reject",
  },
  PRODUCTS: {
    CREATE: "/api/products",
    MINE: "/api/products/mine",
    UPLOAD_IMAGE: "/api/products/images",
    MINE_BY_ID: "/api/products/mine/:id",
  },
} as const;

export const API_SERVICE_NAME = "pixelmart-api";
