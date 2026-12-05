# CargoMesh — System Overview & Initial Architecture

## Purpose

This document describes the initial engineering foundation for **CargoMesh**, a B2B freight coordination and transportation management platform. It intentionally establishes a minimal, runnable baseline before domain features are implemented.

## Architectural Style: Modular Monolith

CargoMesh starts as a **modular monolith** organized as an npm workspaces monorepo with two deployable units:

1. **`client/` (React + Vite + Tailwind CSS):** Single-page web application communicating with the backend over REST + JSON.
2. **`server/` (Node.js + Express + Mongoose):** Single backend service exposing versioned `/api/v1/*` endpoints and connecting to MongoDB.

### Why a Modular Monolith Instead of Microservices

- **Shared Domain Transactions & Consistency:** Core workflows—such as shipment creation, carrier assignment, status transitions, and proof-of-delivery confirmation—require tightly coordinated state updates and validation. Keeping these modules in one backend avoids distributed transactions and eventual-consistency complexity during early product iteration.
- **Faster Iteration & Refactoring:** As customer discovery refines workflows, module boundaries (organizations, shipments, providers, fleet records, delivery confirmation) can be refactored safely within one codebase without cross-service API versioning overhead.
- **Lower Operational Overhead:** One API server, one MongoDB database, and one frontend build keep local development, automated testing, and deployment straightforward for a small engineering team.
- **Clean Future Extraction Path:** Separating HTTP routing, middleware, configuration, controllers, and future domain services prepares individual modules to be extracted later only if scaling demands justify it.

## Backend Architecture (`server/`)

```text
server/src/
├── app.js                  # Express app assembly (security, CORS, JSON, routes, error handling)
├── server.js               # Startup lifecycle (env validation, DB connect, HTTP listen, shutdown)
├── config/
│   ├── env.js              # Environment loading and strict validation
│   └── database.js         # Mongoose connection management and safe status reporting
├── routes/                 # Versioned REST route definitions (/api/v1)
├── controllers/            # HTTP request/response adapters
└── middleware/             # 404 not-found and centralized safe error handling
```

### Key Design Decisions

- **Separation of App Configuration and Startup:** `createApp()` returns a configured Express instance without opening network ports or connecting to MongoDB, making Supertest HTTP tests fast and deterministic. `server.js` owns process signals (`SIGINT`, `SIGTERM`), environment validation, database connection, and graceful shutdown.
- **Fail-Fast Environment Validation:** Missing or invalid `MONGODB_URI`, `PORT`, `NODE_ENV`, or `CORS_ORIGIN` values stop startup immediately with safe diagnostics that never print secret values.
- **Centralized Error & Security Boundaries:** `helmet` headers, explicit origin-based CORS, bounded JSON body parsing (`1mb`), a catch-all 404 handler, and centralized error middleware prevent leaking stack traces or infrastructure internals.
- **Safe Health Reporting:** `GET /api/v1/health` exposes API status, Mongoose connection state (`200` when connected, `503` when degraded), and server ISO timestamp without exposing database URIs or credentials.

## Frontend Architecture (`client/`)

```text
client/src/
├── services/api.js         # Reusable REST client reading VITE_API_BASE_URL
├── components/Layout.jsx   # Shared CargoMesh shell layout
└── App.jsx                 # Foundation workspace and live health connectivity panel
```

### Key Design Decisions

- **Centralized API Service:** All HTTP requests flow through `src/services/api.js`, which normalizes `VITE_API_BASE_URL`, handles JSON parsing and timeouts/aborts, and converts failures into structured `ApiError` objects.
- **Explicit Async UI States:** The initial workspace surfaces `loading`, `success` (including `degraded` database warnings), and `error` states transparently while avoiding premature UI libraries or unrequested business screens.
