# Phase 1 foundation notes

Phase 1 creates only the project foundation. It intentionally does not create business collections or feature modules.

## Runtime behavior

- The API validates environment variables with the shared Zod schema.
- CORS origins come only from `WEB_ORIGIN`.
- Request logs include method, path, status, and duration. They do not print headers or credentials.
- `GET /health` reports API status, process uptime, and MongoDB connection state.
- MongoDB connection failure is logged as a warning during foundation setup and does not prevent the health endpoint from starting.
- `SIGINT` and `SIGTERM` close the HTTP server and MongoDB client gracefully.

## Reserved areas

The following folders exist for later phases and are intentionally empty or contain only placeholder files:

- `apps/api/src/repositories/`
- `apps/api/src/modules/`
- `apps/api/src/middleware/`
- `apps/web/features/`
- `apps/api/tests/`

No authentication, RBAC, products, orders, payments, recommendations, or dashboards are implemented here.
