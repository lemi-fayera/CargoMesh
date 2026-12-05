# CargoMesh — System Overview & Identity Architecture

## Purpose

This document describes the architecture of **CargoMesh**, a B2B freight coordination and transportation management platform. It covers the modular monolith foundation and the initial Identity and Organization Management vertical slice.

## Architectural Style: Modular Monolith

CargoMesh is organized as an npm workspaces monorepo with two deployable units:

1. **`client/` (React + React Router + Vite + Tailwind CSS):** Single-page web application communicating with the backend over REST + JSON with credentialed cookies and synchronizer CSRF tokens.
2. **`server/` (Node.js + Express + Mongoose):** Single backend service exposing `/api/v1/*` endpoints and connecting to MongoDB (including MongoDB-backed session storage).

### Why a Modular Monolith Instead of Microservices

- **Shared Domain Transactions & Consistency:** Registration atomically coordinates `User`, `Organization`, and `OrganizationMembership` creation; upcoming shipment workflows require similarly tight state coordination.
- **Faster Iteration & Refactoring:** Domain modules (`models/`, `services/`, `controllers/`, `middleware/`, `routes/`) maintain clear boundaries inside one codebase without distributed API overhead.
- **Lower Operational Overhead:** One API server, one MongoDB cluster, and one frontend build keep development, testing, and deployment simple.

## Core Domain Architecture (Identity & Organization)

CargoMesh models three distinct domain entities so a single human user can belong to multiple organizations in future releases:

```text
User (1) ──────< OrganizationMembership >────── (1) Organization
                    • user (ObjectId, ref User)
                    • organization (ObjectId, ref Organization)
                    • role (enum)
                    • status (active | invited | suspended)
                    • unique compound index: { user, organization }
```

### Entities

1. **`User` (`server/src/models/User.js`):**
   - Represents an individual human account (`fullName`, normalized unique `email`, `passwordHash` with `select: false`, `accountStatus`, `emailVerified` defaulting to `false`, timestamps).
   - Never stores plaintext passwords and intentionally contains **no** global `organizationId` or global role.
2. **`Organization` (`server/src/models/Organization.js`):**
   - Represents a business operating on CargoMesh (`name`, unique `slug`, `status`, `createdBy`, timestamps).
3. **`OrganizationMembership` (`server/src/models/OrganizationMembership.js`):**
   - Connects a `User` to an `Organization` with a scoped `role`, `status`, and optional `invitedBy` reference, enforced by a unique compound index `{ user: 1, organization: 1 }`.

### Membership Roles

| Role | Intended Responsibility |
| :--- | :--- |
| `organization_owner` | Initial creator/owner of an organization; full administrative and billing/membership authority (assigned automatically on registration). |
| `organization_admin` | Administrative control over organization settings, users, and operations. |
| `operations_manager` | Manages shipment execution, carriers, and fleet operations. |
| `dispatcher` | Assigns vehicles/drivers and updates live shipment milestones. |
| `viewer` | Read-only visibility into organization shipments and status. |

## Authentication, Session & CSRF Lifecycle

CargoMesh uses **server-managed HTTP-only cookie sessions** backed by MongoDB (`connect-mongo`) rather than `localStorage` tokens:

1. **CSRF Acquisition (`GET /api/v1/auth/csrf-token`):** Initializes an anonymous session (if absent), generates a cryptographically random 32-byte hex `csrfToken` stored in `req.session.csrfToken`, and returns `{ csrfToken }`. The frontend keeps this token in memory only and sends it via `X-CSRF-Token` on all mutating (`POST`/`PUT`/`PATCH`/`DELETE`) requests.
2. **Registration (`POST /api/v1/auth/register`):**
   - Rate-limited (`10` attempts / `15` min per IP) and CSRF-protected.
   - Validates input (`fullName`, normalized `email`, `organizationName`, password `12`–`128` chars without arbitrary complexity rules).
   - Pre-hashes passwords with a domain-separated SHA-256 digest (`cargomesh:pw:v1:`) before `bcryptjs` (default work factor `12`), preventing bcrypt's 72-byte truncation on long or multibyte UTF-8 passphrases.
   - Creates `User`, `Organization`, and `organization_owner` `OrganizationMembership` inside a MongoDB transaction when supported (replica set / `mongos`), or uses compensating rollback cleanup (`deleteOne`) on standalone MongoDB instances so partial failures never leave orphaned records.
   - Regenerates the session (`req.session.regenerate`), stores `userId`, `organizationId`, and a rotated `csrfToken`, sets an `HttpOnly`, `SameSite=Lax` (`Secure` in production) `cargomesh.sid` cookie, and returns safe DTOs.
3. **Login (`POST /api/v1/auth/login`):**
   - Rate-limited (`15` attempts / `15` min per IP) and CSRF-protected.
   - Verifies email + password using constant-time comparison (including a dummy bcrypt comparison when the email does not exist) and returns a generic `401` `"Invalid email or password."` on any mismatch or inactive account.
   - Resolves an active organization membership, regenerates the session, rotates `csrfToken`, and returns safe DTOs.
4. **Session Inspection (`GET /api/v1/auth/me`):**
   - Protected by `requireAuth` and `requireOrganizationMembership`; always re-verifies the user, organization, and membership live in MongoDB.
5. **Logout (`POST /api/v1/auth/logout`):**
   - CSRF-protected and authenticated; destroys the session record in MongoDB and clears the `cargomesh.sid` cookie.

## API Endpoints (`/api/v1`)

| Method & Path | Auth / Protection | Purpose |
| :--- | :--- | :--- |
| `GET /api/v1/health` | Public | API and MongoDB readiness status (`200` ok / `503` degraded). |
| `GET /api/v1/auth/csrf-token` | Public (session-bound) | Issues synchronizer CSRF token for the active session. |
| `POST /api/v1/auth/register` | Rate limit + CSRF | Registers user, creates organization & `organization_owner` membership, opens session. |
| `POST /api/v1/auth/login` | Rate limit + CSRF | Authenticates credentials, regenerates session, sets active organization. |
| `POST /api/v1/auth/logout` | CSRF + `requireAuth` | Destroys server session and clears session cookie. |
| `GET /api/v1/auth/me` | `requireAuth` + `requireOrganizationMembership` | Returns safe user, organization, membership, and current `csrfToken`. |
| `GET /api/v1/organizations/current` | `requireAuth` + `requireOrganizationMembership` | Returns current authorized organization and membership role. |

## Security Decisions & Known Limitations

- **Zero Browser Token Storage:** Session identifiers reside solely in `HttpOnly` cookies (`cargomesh.sid`). CSRF tokens are stored only in React/API client memory and re-fetched when needed.
- **Strict Tenant Isolation:** `requireOrganizationMembership` resolves authorization from `req.session.organizationId` (or parameterized `:organizationId` verified against `OrganizationMembership` in MongoDB) and never trusts client-supplied roles or arbitrary organization IDs. `scopeQueryToOrganization(filter, organizationId)` provides a reusable pattern for upcoming shipment and fleet collections.
- **Explicit CORS with Credentials:** `cors` enables `credentials: true` and strictly validates explicit `http`/`https` origins from `CORS_ORIGIN` (wildcards `*` are rejected at startup).
- **Known Limitations (Current Scope):**
  - `emailVerified` remains `false` until an outbound email verification flow is built.
  - Multi-organization switching, member invitations (`invited` memberships), and password reset are not yet implemented (domain models already support them; login currently deterministically selects the earliest active membership sorted by `{ createdAt: 1, _id: 1 }`).
  - Rate limiting currently uses `express-rate-limit`'s in-memory store (appropriate for a single-node modular monolith; move to a shared Redis/Mongo store before horizontal scaling).
  - Production deployments behind a TLS-terminating reverse proxy must set `TRUST_PROXY=true` (or exact hop count) so Express trusts `X-Forwarded-Proto: https` and issues `Secure` session cookies.
