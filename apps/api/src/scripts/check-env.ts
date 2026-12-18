import { API_SERVICE_NAME, redactUri } from "@pixelmart/shared";

import { env } from "../config/env.js";
import { logger } from "../common/logger.js";

logger.info("Environment configuration is valid", {
  service: API_SERVICE_NAME,
  nodeEnv: env.NODE_ENV,
  port: env.API_PORT,
  apiBaseUrl: env.API_BASE_URL,
  allowedOrigins: env.WEB_ORIGIN,
  databaseName: env.MONGODB_DB_NAME,
  mongodbUri: redactUri(env.MONGODB_URI),
});
