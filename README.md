# PixelMart

PixelMart is a premium digital product marketplace foundation. Phase 2 adds Better Auth authentication, persistent sessions, and server-side role-based authorization on top of the Phase 1 TypeScript monorepo.

Catalog workflows, orders, payments, AI recommendations, and dashboards are intentionally excluded from this phase. See [docs/phase-2-auth.md](docs/phase-2-auth.md) for the full Phase 2 guide and [docs/phase-3-step2-categories.md](docs/phase-3-step2-categories.md) for Admin category management.

## Technology stack

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Shadcn-style UI components
- **Backend:** Express.js, TypeScript, Zod validation
- **Auth:** Better Auth with MongoDB adapter, native `mongodb` driver, JWT plugin
- **Shared package:** Roles, auth contracts, validation schemas, constants, types, and utilities
- **Tooling:** pnpm workspaces, ESLint, Prettier, Vitest, Supertest

No ODM, email verification, or forgot-password flow is used. Payments use Stripe Checkout with signed webhooks (server-only Stripe configuration).

## Folder structure overview

```text
PixelMart/
├─ apps/
│  ├─ web/
│  │  ├─ app/                       # Routes, auth API handler, layouts
│  │  ├─ components/auth/           # Login, register, profile, password input
│  │  ├─ components/layout/         # Session-aware header and footer
│  │  ├─ components/ui/             # Button, card, badge, input
│  │  └─ lib/                       # Better Auth server/client, env helpers
│  └─ api/
│     ├─ src/config/                # Environment, CORS, JWT verification
│     ├─ src/db/                    # MongoClient and typed collection access
│     ├─ src/middleware/             # verifyToken, verifyAdmin/Seller/Buyer
│     ├─ src/routes/                # Protected API routes
│     ├─ src/repositories/          # Native user lookup
│     ├─ src/common/                # Logging, errors, not-found handling
│     └─ src/scripts/               # Environment verification
├─ packages/shared/
│  └─ src/                          # Shared constants, schemas, types, utils
├─ docs/
│  └─ phase-2-auth.md
├─ .env.example
├─ package.json
├─ pnpm-workspace.yaml
└─ tsconfig.base.json
```

## Installation

Use Node.js 20.9 or newer. The repository pins pnpm through Corepack.

```powershell
cd D:\projects\PixelMart
corepack enable
corepack pnpm install
```

OpenCode Desktop and VS Code must both use `D:\projects\PixelMart` as their workspace root.

## Environment setup

Copy `.env.example` to `.env` at the project root **only if `.env` does not already exist**. If it exists, merge the new keys manually and never commit it.

```powershell
Copy-Item .env.example .env
```

Phase 1 variables:

```env
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB_NAME=pixelmart
API_PORT=4000
API_BASE_URL=http://127.0.0.1:4000
WEB_ORIGIN=http://127.0.0.1:3000
```

Phase 2 variables:

```env
BETTER_AUTH_SECRET=replace-with-a-long-random-secret
BETTER_AUTH_URL=http://127.0.0.1:3000
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

`BETTER_AUTH_SECRET` is required before sign-up/sign-in. `BETTER_AUTH_URL` should match the browser origin. Google sign-in is hidden unless both Google values are present.

`WEB_ORIGIN` accepts a comma-separated allowlist. The API uses explicit CORS origins with credentials; do not use `*`.

Verify the environment without printing secrets:

```powershell
corepack pnpm check:env
```

MongoDB setup for Atlas or a local standalone instance is documented in [docs/phase-2-auth.md](docs/phase-2-auth.md#mongodb). If MongoDB is unavailable, `/health` still works but database-backed auth checks cannot pass.

## Development commands

Run both apps:

```powershell
corepack pnpm dev
```

Run separately:

```powershell
corepack pnpm dev:web
corepack pnpm dev:api
```

Defaults:

- Web: `http://127.0.0.1:3000`
- API: `http://127.0.0.1:4000`
- Health: `GET http://127.0.0.1:4000/health`
- Login: `http://127.0.0.1:3000/login`
- Register: `http://127.0.0.1:3000/register`
- Profile: `http://127.0.0.1:3000/profile`
- Unauthorized: `http://127.0.0.1:3000/unauthorized`

## Build and checks

```powershell
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm build
corepack pnpm test
corepack pnpm format:check
```

`build:shared` runs before web/API builds so both apps consume compiled shared contracts.

## Auth summary

- Email/password registration with name, email, optional photo URL, password, and confirm password
- Password: at least 6 characters with one uppercase and one lowercase letter, validated client and server
- New users always get `buyer`; roles are exactly `admin`, `seller`, and `buyer`
- Google sign-in only when both credentials are configured
- Persistent cookie sessions stored in MongoDB; no email verification or password-reset flow
- Express verifies a 15-minute Better Auth JWT with remote JWKS, then reads current role/blocked state from MongoDB
- `401` for unauthenticated requests, `403` for blocked accounts or insufficient roles

## Phase 2 scope

Included:

- Phase 1 monorepo, health endpoint, CORS, logging, and native MongoDB connection
- Better Auth email/password and optional Google sign-in
- Shared auth contracts, safe callback URL helper, and role defaults
- Session-aware navbar, login/register/profile/unauthorized pages
- Express JWT verification and reusable role middleware
- Protected endpoints and automated unit/integration-style tests

Excluded:

- Product, cart, order, review, or dashboard business logic
- Payment integration
- AI recommendations
- Fake dashboard data
- Real credentials in source control

## Phase 3 Step 2 — Category management

Admin-only endpoints manage `categories` with shared Zod contracts, native MongoDB indexes, JWT/RBAC authorization, duplicate name/slug protection, ObjectId validation, and product-reference protection on deactivation. The `/admin/categories` page provides list, create, edit, deactivate/reactivate, validation feedback, confirmation, and toast states. See [docs/phase-3-step2-categories.md](docs/phase-3-step2-categories.md) for endpoints, data model, and Admin usage.
