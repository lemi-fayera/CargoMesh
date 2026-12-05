# CargoMesh

CargoMesh is a B2B freight coordination and transportation management platform designed for businesses that manage shipments and coordinate external transportation providers.

## Initial MVP Scope (Planned)

The engineering foundation supports future incremental delivery of:
- Organization management
- Shipment creation and management
- Transport provider records
- Vehicle and driver records
- Shipment assignments
- Shipment status updates
- Delivery confirmation and proof of delivery
- Shipment history

## Technology Stack

- **Frontend:** React, Vite, Tailwind CSS (`@tailwindcss/vite`)
- **Backend:** Node.js 24 LTS, Express (ES modules)
- **Database:** MongoDB with Mongoose ODM
- **API Style:** REST + JSON
- **Testing:** Vitest, Supertest, React Testing Library
- **Package Management:** npm workspaces

## Repository Structure

```text
CargoMesh/
├── client/                 # React + Vite frontend application
├── server/                 # Express REST API backend
├── docs/
│   └── architecture/       # Architecture documentation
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
- **MongoDB:** Running locally on port `27017` or accessible via a connection URI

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

Frontend (`client/.env`):

```bash
cp client/.env.example client/.env
```

Environment variables:

| Variable | Workspace | Purpose | Example |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `server` | Runtime mode (`development`, `test`, `production`) | `development` |
| `PORT` | `server` | HTTP listening port | `5000` |
| `MONGODB_URI` | `server` | MongoDB connection string | `mongodb://localhost:27017/cargomesh` |
| `CORS_ORIGIN` | `server` | Comma-separated allowed frontend origins | `http://localhost:5173` |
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

Run all backend and frontend tests from the repository root:

```bash
npm test
```

Or run workspace test suites individually:

```bash
npm run test:server
npm run test:client
```
