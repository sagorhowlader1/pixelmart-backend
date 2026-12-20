import {
  API_ROUTES,
  paymentInitiationSchema,
  type ApiSuccessPayload,
  type AuthenticatedUser,
} from "@pixelmart/shared";
import express, { Router, type Request, type RequestHandler, type Response } from "express";

import { ApiError } from "../common/api-error.js";
import { getStripeConfig, isStripeConfigured } from "../config/stripe.js";
import { verifyBuyer } from "../middleware/verify-role.js";
import { verifyToken } from "../middleware/verify-token.js";
import { orderRepository } from "../repositories/order-repository.js";
import { paymentRepository } from "../repositories/payment-repository.js";
import { createPaymentService, type PaymentService } from "../services/payment-service.js";
import { createStripeClient } from "../services/stripe-client.js";

interface PaymentsRouterDependencies {
  verifyToken?: RequestHandler;
  service?: PaymentService;
}

function currentUser(request: Request): AuthenticatedUser {
  if (!request.authUser) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to access this endpoint.");
  }

  return request.authUser;
}

function param(request: Request, name: string): string {
  const value = request.params[name];

  if (!value || Array.isArray(value)) {
    throw new ApiError(400, "INVALID_ID", `${name} is required.`);
  }

  return value;
}

function send(response: Response, data: unknown, statusCode = 200): void {
  const payload: ApiSuccessPayload<unknown> = { success: true, data };
  response.status(statusCode).json(payload);
}

function defaultService(): PaymentService {
  const config = getStripeConfig();
  const gateway = isStripeConfigured(config)
    ? createStripeClient({
        secretKey: config.secretKey as string,
        webhookSecret: config.webhookSecret,
      })
    : null;

  return createPaymentService({ orderRepository, paymentRepository, gateway, config });
}

/**
 * Stripe Checkout initiation and webhooks.
 *
 * Initiation is buyer-authenticated and uses only server-side order amounts.
 * This router must be mounted BEFORE the global JSON body parser: the webhook
 * route below consumes the exact raw body (signature verification fails on a
 * re-serialized body), while initiation applies its own JSON parser.
 *
 * An order is marked PAID only from a signature-verified webhook whose session
 * matches the stored payment attempt and order — never from a browser redirect.
 * The frontend returns to the web order page (success/cancel URLs) and re-reads
 * the order status from the API.
 */
export function createPaymentsRouter(dependencies: PaymentsRouterDependencies = {}): Router {
  const router = Router();
  const verifyAccessToken = dependencies.verifyToken ?? verifyToken;
  const service = dependencies.service ?? defaultService();

  router.post(
    API_ROUTES.ORDERS.PAYMENT_INITIATE,
    express.json({ limit: "1mb" }),
    verifyAccessToken,
    verifyBuyer,
    async (request: Request, response: Response) => {
      paymentInitiationSchema.parse(request.body ?? {});
      const payment = await service.initiatePayment(currentUser(request), param(request, "id"));
      send(response, { payment }, 201);
    },
  );

  router.post(
    API_ROUTES.PAYMENTS.STRIPE_WEBHOOK,
    express.raw({ type: "application/json", limit: "1mb" }),
    async (request: Request, response: Response) => {
      const rawBody = Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from(typeof request.body === "string" ? request.body : "", "utf8");
      const signature = request.header("stripe-signature") ?? null;
      const result = await service.handleWebhook(rawBody, signature);
      send(response, { outcome: result.outcome });
    },
  );

  return router;
}

export const paymentsRouter = createPaymentsRouter();
