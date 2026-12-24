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
  CART: {
    BASE: "/api/cart",
    ITEMS: "/api/cart/items",
    ITEM_BY_PRODUCT_ID: "/api/cart/items/:productId",
  },
  ORDERS: {
    BASE: "/api/orders",
    CHECKOUT: "/api/orders/checkout",
    BY_ID: "/api/orders/:id",
    PAYMENT_INITIATE: "/api/orders/:id/payments/initiate",
  },
  PAYMENTS: {
    STRIPE_WEBHOOK: "/api/payments/stripe/webhook",
  },
  AI: {
    RECOMMENDATIONS: "/api/recommendations",
  },
  REVIEWS: {
    RECENT: "/api/reviews/recent",
    REPLY: "/api/reviews/:reviewId/reply",
  },
  PRODUCTS: {
    LIST: "/api/products",
    CREATE: "/api/products",
    MINE: "/api/products/mine",
    UPLOAD_IMAGE: "/api/products/images",
    MINE_BY_ID: "/api/products/mine/:id",
  },
  CREATORS: {
    LIST: "/api/creators",
  },
  ADMIN_PRODUCTS: {
    LIST: "/api/admin/products",
    BY_ID: "/api/admin/products/:id",
    APPROVE: "/api/admin/products/:id/approve",
    REJECT: "/api/admin/products/:id/reject",
  },
  ADMIN_USERS: {
    LIST: "/api/admin/users",
    CHANGE_ROLE: "/api/admin/users/:id/role",
    SET_BLOCKED: "/api/admin/users/:id/blocked",
  },
  ADMIN_ORDERS: {
    LIST: "/api/admin/orders",
    BY_ID: "/api/admin/orders/:id",
  },
  ADMIN_PAYMENTS: {
    LIST: "/api/admin/payments",
    BY_ID: "/api/admin/payments/:id",
  },
  DASHBOARD: {
    ADMIN_STATS: "/api/admin/dashboard/stats",
    SELLER_STATS: "/api/dashboard/seller/stats",
    BUYER_STATS: "/api/dashboard/buyer/stats",
  },
} as const;

export const API_SERVICE_NAME = "pixelmart-api";
