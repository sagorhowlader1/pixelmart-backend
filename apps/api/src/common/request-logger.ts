import type { NextFunction, Request, Response } from "express";

import { logger } from "./logger.js";

export function requestLogger(request: Request, response: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();

  response.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

    logger.info("HTTP request completed", {
      method: request.method,
      path: request.originalUrl,
      status: response.statusCode,
      durationMs: Math.round(durationMs),
    });
  });

  next();
}
