# CargoMesh Engineering Guidelines (`AGENTS.md`)

These rules apply to all contributors and coding agents working in this repository.

## 1. Follow Existing Project Conventions
- Use JavaScript with ES modules (`"type": "module"`). Do not introduce TypeScript unless explicitly approved.
- Keep `client/` (React + Vite + Tailwind CSS) and `server/` (Node.js + Express + Mongoose) dependencies strictly separated within their respective npm workspaces.
- Preserve the modular monolith layout under `server/src/` (`config/`, `routes/`, `controllers/`, `middleware/`, and future domain `services/` and `models/`).

## 2. Keep Business Logic Separate from HTTP Controllers
- Controllers should only parse HTTP inputs, invoke domain/service functions, and format HTTP responses.
- Keep business rules, state transitions, and persistence logic out of route files and Express middleware.

## 3. Validate External Input
- Validate all request bodies, query parameters, path parameters, and environment variables at the boundary before processing.
- Reject invalid inputs early with structured `4xx` JSON responses.

## 4. Never Expose Secrets
- Never commit `.env` files, API keys, database passwords, or tokens to Git.
- Never log raw connection strings containing credentials, and never return stack traces, environment dumps, or internal infrastructure details in API responses.

## 5. Use Consistent Error Handling
- Route all errors through the centralized `errorHandler` middleware so clients receive predictable JSON `{ error: { code, message } }` payloads.
- Do not swallow errors silently; log server-side `5xx` failures safely without leaking sensitive fields.

## 6. Write Tests for Important Behavior
- Use Vitest (plus Supertest for API endpoints and React Testing Library for UI behavior).
- Cover happy paths, validation/error cases, and configuration boundaries for every new module.

## 7. Avoid Unnecessary Dependencies
- Prefer Node.js standard library APIs, Express primitives, Mongoose, and native `fetch` before adding third-party packages.
- Do not introduce microservices, extra state managers, or heavy UI component libraries without clear justification.

## 8. Never Claim Tests Passed Without Running Them
- Always execute the relevant test suites and build commands after making changes, and report exact observed outcomes—including any failures or unverified steps.

## 9. Do Not Modify Unrelated Files
- Keep changes tightly scoped to the task at hand and preserve unrelated existing code, documentation, and configurations.
