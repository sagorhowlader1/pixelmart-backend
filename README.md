# PixelMart

PixelMart is a premium digital product marketplace: a TypeScript pnpm monorepo with a Next.js App Router frontend, an Express API, and a shared contracts package. It supports buyer, seller, and admin roles with seller applications, product catalog and approvals, cart/checkout with Stripe payments and verified webhooks, verified-buyer reviews with seller replies and admin moderation, per-role dashboard statistics, and AI product recommendations via Google Gemini.

> Live site: **PLACEHOLDER — no verified production URL is configured in this repository.** Replace this line with the deployed frontend URL once available.

## Repository layout and links

- Backend (root): `https://github.com/sagorhowlader1/pixelmart-backend.git`
- Frontend (nested `apps/web`): `https://github.com/sagorhowlader1/pixelmart-frontend.git`

`apps/web` is a nested Git repository tracked by the root as a gitlink. The root tracks the frontend revision in the `apps/web` pointer.

## Technology stack and architecture

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Shadcn-style UI components. The Next config sets `reactStrictMode`, disables the `poweredBy` header, and `transpilePackages: ["@pixelmart/shared"]`.
- **Backend:** Express 5, TypeScript, Zod validation, native `mongodb` driver (no ODM/Mongoose), Stripe SDK, Google Gemini SDK (`@google/genai`).
- **Auth:** Better Auth (email/password, optional Google) with MongoDB-backed sessions; Express verifies a short-lived JWT via JWKS and reads current role/blocked state from MongoDB per request.
- **Shared package:** `@pixelmart/shared` holds roles, auth contracts, Zod schemas, constants, types, and utilities. Both apps import the compiled `dist` output, so the shared package must be built before app typechecks/builds/tests.
- **Tooling:** pnpm workspaces (via Corepack, pinned `pnpm@10.20.0`), ESLint, Prettier, Vitest, Supertest.

Monorepo layout:

```text
PixelMart/
├─ apps/
│  ├─ web/                     # Next.js App Router frontend (nested git repo)
│  │  ├─ app/                  # Routes, layouts, dashboards, checkout
│  │  ├─ components/           # UI, reviews, dashboards, home sections
│  │  ├─ lib/                  # Clients, env helpers, auth client
│  │  ├─ packages/shared/      # Nested shared copy consumed by the web app
│  │  └─ .env.local            # Local web env (e.g. NEXT_PUBLIC_API_BASE_URL)
│  └─ api/                     # Express API
│     ├─ src/routes/           # Express routers (payments, products, reviews, dashboards...)
│     ├─ src/services/         # Business logic (payments, reviews, recommendations...)
│     ├─ src/repositories/     # Native MongoDB repositories
│     ├─ src/middleware/       # JWT/role authorization
│     ├─ src/config/           # Environment, CORS, Stripe, AI config
│     └─ src/scripts/          # check:env, bootstrap:admin
├─ packages/shared/            # Shared contracts built to dist/ for both apps
├─ docs/                       # Phase guides and bootstrap notes
├─ vercel.json                 # Rewrites all paths to the API (API on Vercel)
├─ .env.example
├─ package.json
├─ pnpm-workspace.yaml
└─ tsconfig.base.json
```

## Implemented features

### Roles and dashboards

- Roles: `admin`, `seller`, `buyer` (new sign-ups default to `buyer`). JWT middleware plus `verifyAdmin`/`verifySeller`/`verifyBuyer` enforce access.
- Admin dashboard (`/dashboard/admin`): platform statistics (users, sellers, pending applications, product/order status counts, revenue from successful payments, review stats).
- Seller dashboard (`/dashboard/seller`): statistics for the seller's products by status, orders by status, sales revenue from paid/completed orders, and review stats; plus product management and customer review listing.
- Buyer dashboard (`/dashboard/buyer`): account overview, quick actions, and buyer order/review statistics.
- Statistics endpoints: `GET /api/admin/dashboard/stats`, `GET /api/dashboard/seller/stats`, `GET /api/dashboard/buyer/stats` (role-scoped; seller/buyer identity derived from the token).

### Seller applications and product approval/rejection

- Buyers submit seller applications; admins list/detail and approve/reject (`POST /api/admin/seller-applications/:id/approve|reject`). Rejection requires a reason (min length enforced by Zod); self-review is blocked; role/status update on decision.
- Products are created by sellers and listed as pending; admins approve (`PUBLISHED`) or reject (`REJECTED` + `rejectionReason`) via `POST /api/admin/products/:id/approve|reject`. Sellers see rejection reasons on their products. Supplying status/ownership fields from the client is rejected by strict schemas.

### Product search, filtering, sorting, and pagination

- Public catalog and seller product lists support search, category, min/max price, status, sorting (e.g. newest/oldest), and pagination (bounded limit) via the products API and the catalog UI. Query parameters are validated; filters and pagination combine.

### Cart, checkout, Stripe payments, and webhooks

- Buyers build a cart, checkout an order, and initiate a Stripe Checkout session (`POST /api/orders/:id/payments/initiate`), which records an attempt and returns the hosted Checkout URL.
- Stripe webhooks are received at `POST /api/payments/stripe/webhook` with the **raw body** (mounted before the JSON parser) and verified with `STRIPE_WEBHOOK_SECRET`. Only `checkout.session.completed` and `checkout.session.async_payment_succeeded` mark an order paid, and only after signature, metadata/amount/currency/order matching, and PaymentIntent uniqueness checks. Idempotency is guarded by order-PAID state, PaymentIntent uniqueness, and idempotent payment/order updates.
- Success/cancel return paths re-read order status from the API; orders are marked paid only from verified webhooks, never from a browser redirect.

### Buyer verified reviews

- Only buyers with a paid+completed order containing the product can review; duplicate reviews are prevented (unique buyer/product); sellers cannot review their own products. Buyers can edit/delete their own reviews (ownership-enforced).

### Seller review replies

- Sellers can create or edit a single reply (`PUT /api/reviews/:reviewId/reply`) to a review of their own product. Identity comes from the JWT; the reply is stored as an optional `sellerReply` subdocument on the review (MongoDB native driver, no new collection). Replies are hidden for removed reviews. Buyers/public see a read-only "Seller Response".

### Admin review moderation

- Admins list reviews and remove them (`PATCH /api/reviews/admin/:reviewId/remove`) with a required moderation reason; moderator identity and timestamps are recorded. Removed reviews are excluded from public/seller listings. (Restore/approve and append-only audit history are not implemented.)

### Admin user management

- Admins list and search users (`GET /api/admin/users?search=&page=&pageSize=`, bounded `pageSize` up to 100), change a user's role (`PATCH /api/admin/users/:id/role` with `{ role }` restricted to `buyer`/`seller`/`admin`), and block/unblock accounts (`PATCH /api/admin/users/:id/blocked` with `{ blocked }`). All are admin-only and return sanitized summaries (id, name, email, role, `blocked`, `createdAt`).
- Guarded operations: a user cannot remove their own admin role or block their own account, and an admin cannot demote the last active admin (`403` with a specific code; invalid role/id returns `400`/`404`). Role changes require `verifyToken` + `verifyAdmin`, and blocked accounts are rejected with `403 ACCOUNT_BLOCKED`.
- Web UI: `/dashboard/admin/users` (`apps/web/app/dashboard/admin/users/page.tsx`) with a client view (`apps/web/components/dashboard/admin-users-view.tsx` and `apps/web/lib/users-api.ts`) providing search, page-size/page navigation, a role selector, block/unblock buttons, and an inline confirmation dialog for destructive actions; it exposes loading/empty/error/success states and maps API error codes to friendly messages.

### Homepage dynamic reviews and sections

- The homepage renders dynamic recent reviews from `GET /api/reviews/recent` (published products' active reviews, bounded limit), plus additional sections (hero/marketplace, "Why", creators, AI recommendations). Loading/error/empty states are handled.

### AI product recommendations

- `POST /api/recommendations` (buyer-only) uses Google Gemini (`@google/genai`, model `gemini-3.8-flash`) to generate product recommendations from published catalog context. The service validates returned product IDs against fetched products and returns only real products; it classifies upstream errors (503/429/timeout/other) into appropriate responses. Leaving `AI_API_KEY` empty disables the feature (503). See `apps/api/src/services/recommendation-service.ts` and `apps/web/components/home/ai-recommendations.tsx`.

## Authentication and role-based access

- Email/password registration (name, email, optional photo, password + confirmation) and optional Google sign-in. Password rules enforced client and server. New users default to `buyer`; roles are exactly `admin`, `seller`, `buyer`.
- Persistent cookie sessions in MongoDB; no email verification or password-reset flow.
- Express verifies a short-lived Better Auth JWT via remote JWKS, then reads current role/blocked state from MongoDB per request; bodies/custom headers are not trusted for identity.
- `401` unauthenticated; `403` blocked accounts or insufficient roles. Admin-only endpoints use `verifyAdmin`; seller/buyer routes use `verifySeller`/`verifyBuyer`.
- Operator-only admin bootstrap via `ADMIN_BOOTSTRAP_EMAILS` and the `bootstrap:admin` script.

## Stripe payment and webhook configuration

- Provider: Stripe Checkout (sole provider; no SSLCommerz). Currency defaults to `BDT` (`STRIPE_CURRENCY`) and must match order currency or initiation fails safely.
- Server-only secrets: `STRIPE_SECRET_KEY` (to create sessions) and `STRIPE_WEBHOOK_SECRET` (to verify signatures). Never expose these to client code.
- Checkout session creation is authenticated buyer-initiated (`POST /api/orders/:id/payments/initiate`) using server-side order amounts and an idempotency key.
- Webhook: `POST /api/payments/stripe/webhook` requires the `Stripe-Signature` header and is verified against the raw body. Handled paid events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Only fully verified, matching sessions fulfill an order; duplicate/replayed events are prevented by order-PAID state, PaymentIntent uniqueness, and idempotent updates. Non-paid/async events are ignored until fully paid.
- The webhook route is mounted before the global JSON body parser so the raw body is preserved for signature verification.

## Gemini AI recommendation integration

- Server-side only: `AI_API_KEY` (leave empty to disable). Used by `POST /api/recommendations` (buyer-only).
- The service fetches published products as context, calls Gemini (`@google/genai`, model `gemini-3.8-flash`), validates returned IDs against the catalog, and returns only real products. Timeouts/retries and error classification (503/429/timeout/other) are handled; invalid model output yields a `502` failure.

## MongoDB Native Driver

- The API uses the official `mongodb` Node.js driver directly (no Mongoose/ODM). Collections are accessed via typed helpers; repositories implement queries, aggregates, and indexes (e.g., unique buyer/product review index, PaymentIntent uniqueness). MongoDB is required for auth, data, and dashboard checks; `/health` still responds without a DB.

## Environment variable names (never values)

Copy `.env.example` to `.env` at the repo root and fill placeholders. Never commit `.env`. Server-only secrets must not reach the client.

- Core: `NODE_ENV`, `MONGODB_URI`, `MONGODB_DB_NAME`, `API_PORT`, `API_BASE_URL`, `WEB_ORIGIN` (comma-separated allowlist; no `*` with credentials).
- Auth: `BETTER_AUTH_SECRET` (required), `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (Google sign-in hidden unless both set).
- Operator: `ADMIN_BOOTSTRAP_EMAILS`.
- Images (server-only): `IMGBB_API_KEY`.
- Payments (server-only): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CURRENCY` (default `BDT`).
- AI (server-only): `AI_API_KEY`.
- Frontend client: `NEXT_PUBLIC_API_BASE_URL` (in `apps/web/.env.local`, e.g. `http://localhost:4000` locally).

Verify configuration without printing secrets: `corepack pnpm check:env`.

## Local installation and development

Prerequisites: Node.js 20.9+ and Corepack-provided pnpm (pinned `pnpm@10.20.0`). OpenCode/VS Code should use the repo root as workspace.

```powershell
cd D:\projects\PixelMart
corepack enable
corepack pnpm install
```

Copy environment file (only if it does not already exist; merge manually otherwise) and never commit it:

```powershell
Copy-Item .env.example .env
```

Provide real values for `BETTER_AUTH_SECRET`, `MONGODB_URI`, and (for payments/AI) the respective keys. MongoDB must be running (Atlas or local).

Run both apps (builds shared first):

```powershell
corepack pnpm dev
```

Or individually:

```powershell
corepack pnpm dev:web
corepack pnpm dev:api
```

Defaults: Web `http://127.0.0.1:3000`, API `http://127.0.0.1:4000`, health `GET http://127.0.0.1:4000/health`. The API listens on `API_PORT`; the web calls the API via `NEXT_PUBLIC_API_BASE_URL`.

Optionally bootstrap an admin (operator-only):

```powershell
corepack pnpm --filter @pixelmart/api bootstrap:admin
```

## Shared package build workflow

`@pixelmart/shared` compiles to `dist/` (main/types point at `dist/index.js`/`.d.ts`), and both apps consume the built output (the web app also has a nested `apps/web/packages/shared` copy it transpiles). Always build shared before app builds/typechecks/tests. Root scripts handle this:

- `build:shared` → `pnpm --filter @pixelmart/shared build`
- `build` → shared, then web, then API
- `dev:web` / `dev:api` and `typecheck` / `test` build shared first as needed

## Testing, linting, typecheck, and production build

From the repo root:

```powershell
corepack pnpm install
corepack pnpm build:shared
corepack pnpm --filter @pixelmart/shared test
corepack pnpm --filter @pixelmart/api test
corepack pnpm --filter @pixelmart/web test
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm build
```

- `test` builds shared, then runs shared, API, and web Vitest suites.
- `typecheck` builds shared, then runs web and API `tsc --noEmit`.
- `lint` / `format:check` run ESLint / Prettier across the repo (`format` writes).
- `build` compiles shared, then the web (Next) and API (`tsc -p tsconfig.build.json`) production bundles; API runs via `node dist/server.js`.

Note: the web test suite includes `components/home/ai-recommendations.test.tsx`, which currently has two pre-existing TypeScript errors (see Known limitations). The test suite itself passes; these are type errors in that one test file.

## Deployment

- Frontend: Next.js app in `apps/web` (build via `pnpm build`; start via `next start`). Root `vercel.json` rewrites all paths to `/api`, indicating the API is deployed on Vercel with the web handled separately — configure the actual platform/target per your host and set `NEXT_PUBLIC_API_BASE_URL` to the deployed API URL.
- API: Express app in `apps/api` (`pnpm build`, run `node dist/server.js`, listen on `API_PORT`). Configure `WEB_ORIGIN` to the deployed frontend origin, `MONGODB_URI`, `BETTER_AUTH_URL`/`BETTER_AUTH_SECRET`, and Stripe secrets.
- Stripe: configure the webhook endpoint at the deployed `/api/payments/stripe/webhook` URL, subscribe to `checkout.session.completed` and `checkout.session.async_payment_succeeded`, and set `STRIPE_WEBHOOK_SECRET` to the endpoint's signing secret. Ensure `STRIPE_SECRET_KEY`, `STRIPE_CURRENCY`, and the Stripe account currency align.
- Shared: ensure `dist/` is built on the deploy/build step (root `build`/`build:shared`) so both apps resolve the latest contracts.

## npm/pnpm packages and major dependencies

- Workspaces: `apps/web` (`@pixelmart/web`), `apps/api` (`@pixelmart/api`), `packages/shared` (`@pixelmart/shared`).
- Backend key deps: `express`, `mongodb` (native driver), `stripe`, `@google/genai`, `zod`, `dotenv`, `cors`, `jose`, `multer`; dev: `typescript`, `tsx`, `vitest`, `supertest`, `@types/*`.
- Frontend key deps: `next`, `react`, `react-dom`, `better-auth`; Tailwind/UI components; the web app transpiles `@pixelmart/shared`.
- Shared: Zod schemas, types, constants, and utilities consumed by both apps.

## Known limitations (verified)

- Two pre-existing TypeScript errors in the frontend test file `apps/web/components/home/ai-recommendations.test.tsx`: line ~46 passes no `callbackUrl` to `AiRecommendationsLoginPrompt`, and line ~58 passes an `isBuyer` prop that is not on `AiRecommendationsFormProps`. These are type errors only; the Vitest suite still passes. They were not modified.
- Admin review moderation currently supports removal with a reason only; restore/approve and append-only audit history are not implemented.
- Stripe webhook idempotency relies on order/PAID and PaymentIntent-state guards rather than a stored event-id ledger.
- Dashboard statistics are lifetime totals (no date-range filtering), and admin/seller revenue aggregate different sources (payments vs paid/completed order line totals), so figures can differ.
- Live production URL is not configured in this repository (placeholder above).
