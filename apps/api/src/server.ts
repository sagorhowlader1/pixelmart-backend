import { createApp } from "./app.js";
import { logger } from "./common/logger.js";
import { env } from "./config/env.js";
import { closeDatabase, connectDatabase } from "./db/client.js";
import { cartRepository } from "./repositories/cart-repository.js";
import { orderRepository } from "./repositories/order-repository.js";
import { paymentRepository } from "./repositories/payment-repository.js";
import { categoryRepository } from "./repositories/category-repository.js";
import { productRepository } from "./repositories/product-repository.js";
import { sellerApplicationRepository } from "./repositories/seller-application-repository.js";

const app = createApp();
let server: ReturnType<typeof app.listen> | null = null;

async function start(): Promise<void> {
  try {
    await connectDatabase();
    await Promise.all([
      sellerApplicationRepository.ensureIndexes(),
      categoryRepository.ensureIndexes(),
      productRepository.ensureIndexes(),
      cartRepository.ensureIndexes(),
      orderRepository.ensureIndexes(),
      paymentRepository.ensureIndexes(),
    ]);
  } catch {
    logger.warn("API started without a MongoDB connection");
  }

  server = app.listen(env.API_PORT, () => {
    logger.info("PixelMart API listening", {
      port: env.API_PORT,
      environment: env.NODE_ENV,
    });
  });
}

void start();

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info("Shutdown requested", { signal });

  server?.close(() => {
    logger.info("HTTP server closed");
  });

  const forceExitTimer = setTimeout(() => {
    logger.warn("Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    await closeDatabase();
    server?.closeAllConnections?.();
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    logger.error("Error during shutdown", { reason });
    process.exit(1);
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});
