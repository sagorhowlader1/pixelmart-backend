# Phase 2 — Authentication and role-based authorization

Phase 2 adds Better Auth email/password and optional Google sign-in to the Next.js app, plus JWT-based role checks in Express. No product, payment, recommendation, or dashboard features are included.

## Environment

Add these to the untracked root `.env` file. Do not overwrite an existing `.env` with another file; merge the new keys manually.

```env
BETTER_AUTH_SECRET=replace-with-a-long-random-secret
BETTER_AUTH_URL=http://127.0.0.1:3000

# Optional. Google sign-in is hidden unless BOTH are configured.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

Generate a secret with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

`BETTER_AUTH_URL` must match the browser-visible web origin. If omitted, the first `WEB_ORIGIN` value is used, but setting it explicitly is recommended.

### MongoDB

Better Auth uses the native `mongodb` driver through `@better-auth/mongo-adapter`. It creates the `user`, `session`, `account`, `verification`, and `jwks` collections automatically. No Mongoose model or manual migration is needed.

For local MongoDB (standalone), Phase 2 sets `transaction: false` because standalone servers do not support multi-document transactions:

```env
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB_NAME=pixelmart
```

For MongoDB Atlas:

1. Create a cluster and database user.
2. Allow your IP in Network Access.
3. Use the SRV connection string with the password URL-encoded:

```env
MONGODB_URI=mongodb+srv://USER:URL_ENCODED_PASSWORD@CLUSTER.mongodb.net
MONGODB_DB_NAME=pixelmart
```

If MongoDB is unavailable, `GET /health` still returns 200 with `checks.mongodb` set to `connecting` or `disconnected`, but sign-up, sign-in, sessions, and protected API calls cannot succeed.

## Web routes

| Route                | Purpose                                                               |
| -------------------- | --------------------------------------------------------------------- |
| `/register`          | Email/password registration with optional photo URL                   |
| `/login`             | Email/password and optional Google sign-in                            |
| `/profile`           | Protected account details; redirects to login when signed out         |
| `/unauthorized`      | Friendly 403 page                                                     |
| `/api/auth/[...all]` | Better Auth handler, including `/api/auth/token` and `/api/auth/jwks` |

Password rule: at least 6 characters, one uppercase letter, and one lowercase letter. The rule is enforced in the browser and again in a Better Auth `before` hook on `/sign-up/email`.

New users are always stored with `role: "buyer"` and `blocked: false`. Both fields are Better Auth `additionalFields` with `input: false`, so public registration cannot set them. Role values are exactly `admin`, `seller`, and `buyer`.

Sessions are stored in MongoDB and kept in cookies. Reloading `/profile` does not sign the user out. A safe internal `callbackUrl` is preserved from `/login?callbackUrl=/profile`; external URLs are rejected.

## Express protected endpoints

The JWT plugin signs a short-lived (15 minute) token containing only `sub`, `iat`, `exp`, `iss`, and `aud`. Express verifies it against Better Auth's JWKS with `issuer`, `audience`, and expiration checks. Role and blocked state are then read from MongoDB on every request; request bodies and custom headers are never trusted.

| Endpoint                    | Required role   |
| --------------------------- | --------------- |
| `GET /api/protected/me`     | Any active user |
| `GET /api/protected/admin`  | `admin`         |
| `GET /api/protected/seller` | `seller`        |
| `GET /api/protected/buyer`  | `buyer`         |

Obtain a token while signed in:

```text
GET http://127.0.0.1:3000/api/auth/token
```

Then call the API:

```powershell
curl -H "Authorization: Bearer <TOKEN>" http://127.0.0.1:4000/api/protected/me
```

Expected success body:

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "...",
      "name": "Ava Maker",
      "email": "ava@example.com",
      "image": null,
      "role": "buyer",
      "blocked": false
    }
  }
}
```

`401` means missing/invalid/expired token or unknown user. `403` means blocked account or insufficient role. Tokens and secrets are never logged.

## Manual verification with MongoDB running

1. Start both apps: `corepack pnpm dev`.
2. Open `http://127.0.0.1:3000/register`.
3. Try `Ab1` as the password — the browser should reject it.
4. Register with `StrongPass1`, a name, email, and an optional photo URL.
5. Confirm `/profile` shows the name, email, photo (if supplied), and `Buyer`.
6. Reload `/profile`; the session must remain active.
7. Use Logout in the navbar, then visit `/profile`; it should redirect to `/login?callbackUrl=%2Fprofile`.
8. Sign in again and confirm you return to `/profile`.
9. Request `GET http://127.0.0.1:3000/api/auth/token`, then call each protected endpoint above.
10. Sign in with a buyer account and call `/api/protected/admin`; expect 403.

## Tests

```powershell
corepack pnpm test
```

Unit tests cover:

- Password rules and registration confirmation matching
- Registration always defaulting to Buyer and dropping public `role`/`blocked`
- Safe internal callback URLs
- JWT signature, issuer, audience, and expiration verification
- 401 for unauthenticated requests and 403 for blocked/insufficient roles
- Protected routes returning 200 only for the matching role

Database-backed registration/login/session persistence is not automatically claimed as passing. It requires a reachable MongoDB instance and must be verified manually with the steps above or with a dedicated integration environment.
