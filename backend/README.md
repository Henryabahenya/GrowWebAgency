# GrowWebAgency backend

Express API for the GrowWebAgency modular monolith. Routes are rooted at
`/api/v1`; authentication uses Redis-backed server-side sessions and the
HttpOnly `gwa_session` cookie.

## Configuration

Copy `.env.example` to `.env` for local development, then set independent
MongoDB and Redis targets. Never commit `.env` or use production data in tests.

Required settings are `NODE_ENV`, `PORT`, `MONGODB_URI`, and `REDIS_URL`.
`SESSION_SECRET` is additionally required when `NODE_ENV=production`. It is a
deployment secret for future/auxiliary signing needs; the current Redis session
implementation uses opaque random `gwa_session` identifiers and does not read
or use this value to sign cookies. `CORS_ORIGINS` is a comma-separated list of
exact frontend origins, without paths or trailing slashes. Production startup requires at
least one HTTPS origin. Requests without an `Origin` header (same-origin and
non-browser clients) are accepted; browser origins outside the allowlist do
not receive CORS permission. Credentialed CORS is enabled for allowlisted
origins.
Session cookies are opaque random identifiers stored in Redis; the session
implementation does not sign cookies with a shared secret.

Because the production cookie is `SameSite=Strict`, a separately hosted
frontend must still be same-site with the API (for example, separate HTTPS
subdomains under the same registrable domain). CORS permission alone does not
make a cross-site cookie available.

`TRUST_PROXY_HOPS` defaults to `0`. Set it only to the known number of trusted
reverse proxies between the client and Express. This controls Express client-IP
resolution, including the IP used in authentication rate limits. Do not trust
arbitrary forwarded headers.

Production cookies use `Secure`, `HttpOnly`, `SameSite=Strict`, and `Path=/`.
Terminate TLS before serving the frontend and API, and serve the frontend from
an origin listed in `CORS_ORIGINS` when it is hosted separately.

## Single-service Render deployment

Create one Render Web Service from the repository root. Its build command is:

```sh
npm --prefix frontend ci && npm --prefix frontend run build && npm --prefix backend ci
```

Its start command is:

```sh
npm --prefix backend start
```

Set these Render environment variables:

- `NODE_ENV=production`
- `MONGODB_URI` and `REDIS_URL` for the production services
- `SESSION_SECRET` as required by the deployment configuration. The current
  Redis session implementation uses opaque random session IDs and does not read
  or use this value to sign cookies.
- `CORS_ORIGINS=https://your-app.onrender.com` (replace with the deployed app's
  exact HTTPS origin)
- `TRUST_PROXY_HOPS=1`

Render supplies `PORT` to the web service. The build command creates
`frontend/dist`; Express serves its static files and client-side routes in
production (or whenever `SERVE_FRONTEND=true` and `frontend/dist/index.html`
exists). API routes remain under `/api/v1`, and unknown `/api` paths return the
JSON 404 response. Local development remains split: run Vite from `frontend/`
and the Express API from `backend/` as before.

## API areas

- `/auth`: registration, verification, login, current user, logout, password
  changes and resets. Login, registration, verification, and password flows
  have Redis-backed request limits.
- `/users`: current profile; admin-only client and team lists; team access
  management.
- `/services`, `/project-requests`, `/projects`: public service catalog and
  authenticated lead/project workflows.
- `/quotations`, `/invoices`, project collaboration messages, and file
  metadata. Payment recording is an admin-entered record of a received
  payment; online checkout and binary file upload/download are not implemented.

Admin project setup uses `GET /users/clients`, `POST /projects`, project
assignment routes, and project milestone routes. Client and team members
change their own name/phone profile with `PATCH /users/me`; password and
session controls use `/auth/change-password`, `/auth/logout-all`, and
`/auth/logout`. Billing creation and manual payment recording are admin-only.

See route files under `src/modules/*/*.routes.js` for accepted methods and
role requirements. Request validation is implemented in the corresponding
module validation files.

## Tests

`npm test` is fail-closed. It requires `NODE_ENV=test`, the explicit
`GWA_AUTH_TEST_INFRA_CONFIRMED=I_CONFIRM_TEST_ONLY_INFRASTRUCTURE` marker, and
separate test MongoDB and Redis URLs. The Mongo database name must identify a
test database, and both test targets must differ from application `.env`
targets. Use disposable test services; the suite cleans its own records but
does not provision infrastructure.

Run `npm test` from `backend/`. In `frontend/`, run `npm run test:ui` for the
responsive/source checks and the browser workflow check, and `npm run build` to
verify the production bundle.

`npm run test:live` runs the live-stack browser test. It starts the actual
Express app and Vite frontend, then exercises the UI and API against MongoDB and
Redis. It requires Google Chrome (or set `CHROME_BIN` to its executable), an
available `localhost:5173`, and disposable MongoDB and Redis test services.
The MongoDB database name must include `test`; the Redis URL must select a
different server or logical database from the application `.env` targets. The
test environment checks these constraints and requires an explicit confirmation
marker before connecting. It cleans its own records and stops its local browser
and web servers; it does not provision or start database infrastructure.

For example, after starting dedicated test-only services, run the following
from `frontend/` with the connection values for those services:

```sh
NODE_ENV=test \
GWA_AUTH_TEST_INFRA_CONFIRMED=I_CONFIRM_TEST_ONLY_INFRASTRUCTURE \
GWA_AUTH_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/gwa_live_test?replicaSet=rs0&directConnection=true' \
GWA_AUTH_TEST_REDIS_URL='redis://127.0.0.1:6379/15' \
npm run test:live
```

Use only test-only database and Redis targets in these variables. The sample
addresses are examples, not a request to use application or production
services; ensure Redis database `15` is isolated from the application's Redis
database before running. Run `npm run test:ui` and `npm run build` from the same
`frontend/` directory.
