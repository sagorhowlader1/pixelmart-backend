import { createApp } from "./app.js";
import { initializeDatabase } from "./db/init.js";

/**
 * Vercel Node.js function entrypoint. An Express app is itself a valid
 * (req, res) request handler, so it can be exported directly. The optional
 * middleware awaits a cached connection/index initialization promise before
 * any route runs, so each cold start is safe without opening extra clients.
 * The Stripe webhook still receives the exact raw body because it is mounted
 * before express.json() inside createApp().
 */
const app = createApp({
  onRequest: async (_request, _response, next) => {
    try {
      await initializeDatabase();
    } catch {
      // init.ts logs the failure. Database-dependent routes then return 503
      // and /health reports the real connection state.
    }
    next();
  },
});

export default app;
