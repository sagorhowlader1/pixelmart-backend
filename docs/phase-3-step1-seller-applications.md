# Phase 3 Step 1 — Seller application workflow

This phase adds a Buyer-facing seller application, Admin review endpoints/pages, seller role assignment, and seller profile creation. It does not add products, catalog, cart, checkout, payments, reviews, recommendations, or seller/admin dashboards beyond the application management page.

## Collections and indexes

Created by `sellerApplicationRepository.ensureIndexes()` when the API starts with MongoDB connected:

| Collection           | Index                                                                 | Purpose                                      |
| -------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| `sellerApplications` | `applicantId` unique                                                  | One application document per applicant       |
| `sellerApplications` | `status`, `createdAt`                                                 | Admin listing/sorting                        |
| `sellerApplications` | `applicantId`, `status` partial unique for active statuses             | No duplicate active applications             |
| `sellerProfiles`     | `userId` unique                                                       | One seller profile per approved applicant    |

All access uses the native `mongodb` driver. No ODM is used. Existing records are never deleted.

## API endpoints

| Method | Endpoint                                              | Access                    | Purpose                                   |
| ------ | ----------------------------------------------------- | ------------------------- | ----------------------------------------- |
| GET    | `/api/seller-applications/mine`                       | Authenticated user        | View own application and status           |
| POST   | `/api/seller-applications`                            | Buyer                     | Submit application                        |
| PATCH  | `/api/seller-applications/:id`                        | Buyer, owner              | Edit pending/rejected application         |
| GET    | `/api/admin/seller-applications`                      | Admin                     | List applications (optional `status`)     |
| GET    | `/api/admin/seller-applications/:id`                  | Admin                     | View application details                  |
| POST   | `/api/admin/seller-applications/:id/approve`          | Admin                     | Grant Seller role, create profile         |
| POST   | `/api/admin/seller-applications/:id/reject`           | Admin                     | Reject with required reason               |

JWT verification, role checks, DB role lookup, and blocked-account checks are reused from Phase 2. User IDs and roles are never accepted from request bodies.

## Web routes

| Route                       | Purpose                                             |
| --------------------------- | --------------------------------------------------- |
| `/seller/apply`             | Buyer application submit/edit and status            |
| `/admin/seller-applications`| Admin-only application list, details, decisions     |

Buyer Dashboard links to the application page. The session-aware header links to the application page for Buyers and the admin review page for Admins. Existing Profile and Buyer Dashboard pages remain unchanged except for the related application link.

## Admin provisioning prerequisite

No Admin account exists in the current database. Live approval/rejection with a real Admin account was therefore not performed; automated tests cover the server-side decision flow with fakes.

A secure operator-only bootstrap script is now available (not run automatically): `apps/api/src/scripts/bootstrap-admin.ts`. It promotes only explicitly allowlisted existing emails (`ADMIN_BOOTSTRAP_EMAILS`) and requires `--confirm-production` when `NODE_ENV=production`. See [`docs/admin-bootstrap.md`](./admin-bootstrap.md) for exact manual commands. Do not expose admin promotion through public registration or any API endpoint.

## Manual verification performed

With MongoDB connected, disposable Buyer accounts were created through the normal registration page/API. No roles were changed and no records were deleted. Buyer submission, duplicate rejection, status retrieval, pending edit, invalid-edit rejection, buyer block on admin endpoints, page route responses, and logout were verified over HTTP. Admin approve/reject with a real admin account remains unverified because no admin exists.
