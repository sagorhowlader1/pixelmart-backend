# Admin bootstrap script (operator-only)

This script promotes **existing** PixelMart users to the `admin` role. It is intended for first-admin setup and controlled operator use.

## Safety rules

- Runs only as a local/operator script. There is **no** public registration field and **no** API endpoint for admin promotion.
- Uses `ADMIN_BOOTSTRAP_EMAILS` as an explicit allowlist. Only emails in that allowlist can be promoted.
- Refuses to run when the allowlist is empty.
- In production (`NODE_ENV=production`), requires explicit confirmation: `--confirm-production`.
- Updates only matching existing users by email; it does not create users, delete records, or change non-allowlisted users.
- Uses the existing native MongoDB driver and root environment configuration.
- Logs counts only (no passwords, secrets, JWTs, or database credentials).

## Prerequisites

1. The target person must already have a normal PixelMart account (register through the normal app flow).
2. You must have operator access to the project environment and database configuration.
3. Keep real credentials in the local `.env` file. Do not commit secrets.

## Configure the allowlist

In the root `.env`, set a comma-separated allowlist:

```env
ADMIN_BOOTSTRAP_EMAILS=owner@example.com,another-admin@example.com
```

Notes:

- Emails are normalized to lowercase before matching.
- Only these allowlisted emails are eligible for promotion.
- Leave the value empty when not using the script.

## Run the script manually

From the project root:

```powershell
corepack pnpm --filter @pixelmart/api bootstrap:admin
```

Or from `apps/api`:

```powershell
corepack pnpm run bootstrap:admin
```

### Production confirmation

If `NODE_ENV=production`, the script refuses to run unless you pass the explicit confirmation flag:

```powershell
corepack pnpm --filter @pixelmart/api bootstrap:admin -- --confirm-production
```

Use this only when you intentionally want to promote the allowlisted existing account(s) in production.

## Expected result

The script connects to MongoDB, checks only allowlisted emails, and reports:

- allowlisted count
- matched existing users
- promoted users
- already-admin users
- missing emails

If an allowlisted email does not exist yet, create that account through the normal sign-up flow first, then run the script again.

## After promotion

1. Sign in with the promoted account.
2. Open `/admin/seller-applications` (or use the Admin "Applications" header link).
3. Verify admin-only seller application review actions as needed.

## What this script does not do

- It does not start Phase 3 Step 2.
- It does not expose role promotion in the UI or API.
- It does not change any user role automatically.
- It does not accept user IDs/roles from client input.
