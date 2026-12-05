# CargoMesh

CargoMesh is a B2B freight coordination and transportation management platform designed for businesses that manage shipments and coordinate external transportation providers.

## Implemented Capabilities

- **Engineering Foundation:** Modular monolith (`client/` + `server/`), MongoDB connectivity, centralized error handling, and `/api/v1/health`.
- **Identity & Organization Management:**
  - Server-managed MongoDB-backed sessions (`express-session` + `connect-mongo`) with HTTP-only `SameSite=Lax` cookies.
  - Synchronizer-token CSRF protection (`X-CSRF-Token`) and bcrypt password hashing (`bcryptjs`).
  - Registration (`User` + `Organization` + `organization_owner` `OrganizationMembership`), login, logout, current-user retrieval, and organization context endpoints.
  - React authentication pages (`/register`, `/login`) and protected organization workspace (`/dashboard`).

## Planned MVP Scope (Next Slices)

- Shipment creation and management
- Transport provider records
- Vehicle and driver records
- Shipment assignments, status updates, proof of delivery, and shipment history

## Technology Stack

- **Frontend:** React, React Router, Vite, Tailwind CSS (`@tailwindcss/vite`)
- **Backend:** Node.js 24 LTS, Express (ES modules), `express-session`, `connect-mongo`, `bcryptjs`, `express-rate-limit`
- **Database:** MongoDB with Mongoose ODM
- **API Style:** REST + JSON (cookie-based sessions + `X-CSRF-Token`)
- **Testing:** Vitest, Supertest, React Testing Library
- **Package Management:** npm workspaces

## Repository Structure

```text
CargoMesh/
├── client/                 # React + Vite frontend application
├── server/                 # Express REST API backend
├── docs/
│   └── architecture/       # Architecture and domain documentation
├── .editorconfig
├── .env.example
├── .gitignore
├── .nvmrc
├── AGENTS.md               # Persistent engineering conventions and rules
└── package.json            # Root npm workspace configuration
```

## Prerequisites

- **Node.js:** `24.x` LTS (see `.nvmrc`)
- **npm:** `10.x` or newer
- **MongoDB:** Running locally on port `27017` (required for the backend server and MongoDB integration tests)

## Installation

Install all workspace dependencies from the repository root:

```bash
npm install
```

## Environment Setup

Create workspace environment files from the provided examples before running the applications.

Backend (`server/.env`):

```bash
cp server/.env.example server/.env
```

Generate and set a strong `SESSION_SECRET` (at least 32 characters) in `server/.env`, for example:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Frontend (`client/.env`):

```bash
cp client/.env.example client/.env
```

Environment variables:

| Variable | Workspace | Purpose | Example / Default |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `server` | Runtime mode (`development`, `test`, `production`) | `development` |
| `PORT` | `server` | HTTP listening port | `5000` |
| `MONGODB_URI` | `server` | MongoDB connection string | `mongodb://localhost:27017/cargomesh` |
| `CORS_ORIGIN` | `server` | Comma-separated explicit allowed origins (no `*`) | `http://localhost:5173` |
| `SESSION_SECRET` | `server` | Secret key (>= 32 chars) for signing session cookies | *(generate locally)* |
| `SESSION_TTL_HOURS` | `server` | Session lifetime in hours (`1`–`720`) | `24` |
| `BCRYPT_WORK_FACTOR` | `server` | Bcrypt cost factor (`10`–`14`) | `12` |
| `TRUST_PROXY` | `server` | Express `trust proxy` setting (`false`, `true`, or hop count) | `false` |
| `VITE_API_BASE_URL` | `client` | Base URL for backend API requests | `http://localhost:5000` |

> Never commit `.env` files or real credentials to Git.

## Development Commands

Run both backend and frontend concurrently from the repository root:

```bash
npm run dev
```

Or run each workspace independently:

```bash
# Backend API (http://localhost:5000)
npm run dev:server

# Frontend web app (http://localhost:5173)
npm run dev:client
```

Verify the backend health endpoint:

```bash
curl http://localhost:5000/api/v1/health
```

## Production Build

Build the frontend production bundle:

```bash
npm run build
```

Start the backend server in standard mode:

```bash
npm run start
```

## Testing Commands

Ensure MongoDB is running and configured via `TEST_MONGODB_URI` (or `MONGODB_URI` in `server/.env`, from which `server/src/__tests__/auth.test.js` automatically derives an isolated `*_identity_test` database that is dropped after tests complete), then run:

```bash
npm test
```

Or run workspace test suites individually:

```bash
npm run test:server
npm run test:client
```
