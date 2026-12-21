import { cartRepository } from "../repositories/cart-repository.js";
import { categoryRepository } from "../repositories/category-repository.js";
import { orderRepository } from "../repositories/order-repository.js";
import { paymentRepository } from "../repositories/payment-repository.js";
import { productRepository } from "../repositories/product-repository.js";
import { reviewRepository } from "../repositories/review-repository.js";
import { sellerApplicationRepository } from "../repositories/seller-application-repository.js";

import { connectDatabase } from "./client.js";

let initialization: Promise<void> | null = null;

/**
 * Connects MongoDB and ensures every required index exists exactly once per
 * process. A Vercel function instance and the local dev server both reuse the
 * same cached promise, so cold waits do not open duplicate clients. Index
 * creation is idempotent, and a failed attempt remains cached for the life of
 * the instance (routes then report 503 through getDatabase()).
 */
export function initializeDatabase(): Promise<void> {
  if (!initialization) {
    initialization = (async () => {
      await connectDatabase();
      await Promise.all([
        sellerApplicationRepository.ensureIndexes(),
        categoryRepository.ensureIndexes(),
        productRepository.ensureIndexes(),
        cartRepository.ensureIndexes(),
        orderRepository.ensureIndexes(),
        paymentRepository.ensureIndexes(),
        reviewRepository.ensureIndexes(),
      ]);
    })();
  }

  return initialization;
}
