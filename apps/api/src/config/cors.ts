import { withLoopbackOriginVariants } from "@pixelmart/shared";
import type { CorsOptions } from "cors";

import { env } from "./env.js";

const allowedOrigins = new Set(withLoopbackOriginVariants(env.WEB_ORIGIN));

export const corsOptions: CorsOptions = {
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`Origin ${origin} is not allowed by CORS`));
  },
};
