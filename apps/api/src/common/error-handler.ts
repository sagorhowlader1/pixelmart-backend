import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

import { ApiError } from "./api-error.js";
import { logger } from "./logger.js";

interface HandledError {
  statusCode: number;
  code: string;
  message: string;
}

function resolveError(error: unknown): HandledError {
  if (error instanceof ApiError) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
    };
  }

  if (error instanceof ZodError) {
    return {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
    };
  }

  if (error instanceof SyntaxError && "body" in error) {
    return {
      statusCode: 400,
      code: "INVALID_JSON",
      message: "Request body contains invalid JSON",
    };
  }

  return {
    statusCode: 500,
    code: "INTERNAL_SERVER_ERROR",
    message: "An unexpected error occurred",
  };
}

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  request: Request,
  response: Response,
  next: NextFunction,
): void => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const handled = resolveError(error);

  if (handled.statusCode >= 500) {
    logger.error("Unhandled API error", {
      method: request.method,
      path: request.originalUrl,
      reason: error instanceof Error ? error.message : "unknown",
    });
  }

  response.status(handled.statusCode).json({
    success: false,
    error: {
      code: handled.code,
      message: handled.message,
    },
  });
};
