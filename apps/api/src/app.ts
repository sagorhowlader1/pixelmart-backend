import { API_ROUTES, API_SERVICE_NAME, type HealthResponse } from "@pixelmart/shared";
import cors from "cors";
import express, { type Express, type Request, type RequestHandler, type Response } from "express";

import { errorHandler } from "./common/error-handler.js";
import { logger } from "./common/logger.js";
import { notFound } from "./common/not-found.js";
import { requestLogger } from "./common/request-logger.js";
import { corsOptions } from "./config/cors.js";
import { getConnectionState } from "./db/client.js";
import { adminCategoriesRouter, categoriesRouter } from "./routes/categories.js";
import { adminProductsRouter } from "./routes/admin-products.js";
import { adminUsersRouter } from "./routes/admin-users.js";
import { adminOrdersRouter } from "./routes/admin-orders.js";
import { adminPaymentsRouter } from "./routes/admin-payments.js";
import { cartRouter } from "./routes/cart.js";
import { creatorsRouter } from "./routes/creators.js";
import { dashboardStatsRouter } from "./routes/dashboard-stats.js";
import { ordersRouter } from "./routes/orders.js";
import { paymentsRouter } from "./routes/payments.js";
import { productsRouter } from "./routes/products.js";
import { reviewsRouter } from "./routes/reviews.js";
import { recommendationsRouter } from "./routes/recommendations.js";
import {
  adminSellerApplicationsRouter,
  sellerApplicationsRouter,
} from "./routes/seller-applications.js";
import { protectedRouter } from "./routes/protected.js";
import { uploadsRouter } from "./routes/uploads.js";

export interface CreateAppOptions {
  /** Mounted before all routes, e.g. to await database readiness on a serverless cold start. */
  onRequest?: RequestHandler;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(cors(corsOptions));
  app.use(requestLogger);
  if (options.onRequest) {
    app.use(options.onRequest);
  }
  // Mounted before the JSON body parser so the Stripe webhook route can verify
  // signatures against the exact raw request body; initiation parses JSON itself.
  app.use(paymentsRouter);
  app.use(express.json({ limit: "1mb" }));

  app.get(API_ROUTES.HEALTH, (_request: Request, response: Response) => {
    const payload: HealthResponse = {
      status: "ok",
      service: API_SERVICE_NAME,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      checks: {
        mongodb: getConnectionState(),
      },
    };

    response.status(200).json(payload);
  });

  app.use(protectedRouter);
  app.use(categoriesRouter);
  app.use(adminCategoriesRouter);
  app.use(sellerApplicationsRouter);
  app.use(adminSellerApplicationsRouter);
  app.use(productsRouter);
  app.use(creatorsRouter);
  app.use(adminProductsRouter);
  app.use(adminUsersRouter);
  app.use(adminOrdersRouter);
  app.use(adminPaymentsRouter);
  app.use(cartRouter);
  app.use(ordersRouter);
  app.use(reviewsRouter);
  app.use(recommendationsRouter);
  app.use(uploadsRouter);
  app.use(dashboardStatsRouter);

  app.use(notFound);
  app.use(errorHandler);

  logger.info("Express application configured");
  return app;
}
