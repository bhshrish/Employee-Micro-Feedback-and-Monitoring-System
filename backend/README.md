# CalmWork backend

Express + JavaScript + Mongoose API for CalmWork. All API endpoints are versioned under `/api/v1`; the API landing page is `/api/docs` and the machine-readable contract is `/api/openapi.yaml`.

## Run locally

1. Copy `.env.example` to `.env`, set independent random `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `JWT_ADMIN_SECRET` values, and configure MongoDB and SMTP.
2. Use Node.js 20.19+ and run `npm install`
3. `npm run dev`

MongoDB must be reachable before the server starts. `GET /api/v1/health/live` is the liveness probe; `/api/v1/health/ready` also checks MongoDB readiness.

## Scripts

- `npm run dev` — watch-mode server
- `npm run build` — syntax-check the API entry point
- `npm run lint` — static lint
- `npm test` — Vitest unit and Supertest suite
- `npm run migrate:legacy` — add current workspace and subscription fields to legacy accounts and teams
- `npm run migrate:roles` — migrate legacy User roles (`admin` to `business`; `manager` and `employee` to `individual`) and invitation roles to `individual`
- `npm run seed` — create an owner using `SEED_EMAIL`, `SEED_PASSWORD` (12+ characters), and `SEED_NAME` environment variables
- `npm run seed:admin` — create the separate platform administrator from `OPS_ADMIN_*`; this is required before platform admin password or OTP login
- `npm start` — start the API server

During database initialization, the backend checks for and migrates legacy workspace and subscription fields. Back up the database before upgrading. Run `npm run migrate:roles` once for databases created by a legacy release; it maps legacy workspace administrators to Business, legacy managers/employees to Individual, and every pending invitation to Individual. `npm run migrate:legacy` remains available to run the workspace migration manually.

From the repository root, `docker compose --env-file backend/.env -f backend/docker-compose.yml up --build` runs the API and MongoDB using the local-only values in `backend/.env`.

Individuals may use any valid email address. Business signup requires an allowed business email address; Gmail is accepted, while Yahoo, Outlook, Hotmail, and similar consumer providers are blocked. Workspace invitations always create Individual accounts. User roles are `individual`, `business`, or `admin`; the separate platform operations administrator is never self-registered. Users sign in with email and password or request a one-time email/SMS code; SMS sign-in requires an enrolled phone number. Password-reset links and email codes are delivered through Nodemailer using SMTP, and reset links are single-use and time-limited. Configure `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, and a verified `SMTP_FROM`; `SMTP_PORT` defaults to 587 and `SMTP_FROM_NAME` defaults to CalmWork. Email-dependent flows return a clear error if SMTP is missing or delivery fails. Seed the platform administrator using `OPS_ADMIN_NAME`, `OPS_ADMIN_EMAIL`, and a unique `OPS_ADMIN_INITIAL_PASSWORD`, then run `npm run seed:admin`; remove the initial password after the seed succeeds. Admin sessions use a separate HTTP-only cookie and are invalidated when the password is reset.

## Security and privacy

Passwords use bcrypt cost 12. Access tokens are short-lived JWTs; refresh tokens are random, hashed at rest, rotated on every refresh, and family-revoked when reuse is detected. Refresh tokens are only returned in an HTTP-only cookie. Tenant IDs are derived from the authenticated user, never accepted as caller-controlled scope.

MongoDB indexes (including tenant uniqueness, refresh-token expiry, and invitation expiry indexes) are created on production startup before the API listens. For large pre-existing databases, schedule index builds as part of a maintenance deployment.

Pulse responses contain only team/workspace identifiers, week, and three bounded ratings. Optional comments are discarded. User-linked weekly receipts are stored separately from response records. Team aggregates, alerts, and reports omit groups below five responses; no individual pulse response/comment is exposed. Activity records are visible to their owner only.

## Burnout score and alerts

The weekly team score normalizes each rating to a 0–100 risk value:

- stress risk = `(average stress - 1) / 4 × 100` (30% weight)
- workload risk = `(average workload - 1) / 4 × 100` (25% weight)
- inverse mood risk = `(5 - average mood) / 4 × 100` (25% weight)
- participation risk = `(1 - submitted / active team members) × 100` (20% weight)

The base score is the weighted sum of those four values. A positive increase in that base score from the prior eligible week is capped at 100 and contributes 10% to the final score; the base contributes 90%. When no eligible previous week exists, the change contribution is zero. Scores below 40 are low, 40–64 are medium, and 65–100 are high. Analytics are emitted only when the response count meets the organization's `minGroupSize`. Aggregated planned task minutes, meeting minutes, and approved leave days can additionally influence burnout scoring without exposing task details or individual pulse responses.

The evaluator opens a deduplicated team/type alert for burnout risk at score 40 or higher, stress increases of at least 15% for three consecutive eligible weeks, mood at or below 2.5, or participation falling from at least 70% to 50% or less. It runs after pulse submission and on a scheduled UTC cron. Alerts contain only aggregate metrics and never identify respondents.

Razorpay subscriptions are optional for local startup. Configure a Razorpay key ID, key secret, webhook secret, and the six recurring plan IDs to enable checkout. Webhook signatures are verified against the raw request body and processed events are deduplicated. Payment details are entered on Razorpay-hosted checkout pages; CalmWork does not accept or store card numbers or CVCs.

The weekly cron job scores eligible aggregated pulse data and creates at most one alert per team/week. A reminder job runs every minute on a persistent server, claiming due calendar reminders and emailing the event owner through the configured SMTP server.

Business accounts can invite Individuals using `POST /api/v1/workspace/invitations`; the API returns a one-time, seven-day acceptance token. The token is hashed at rest. The People page creates a shareable acceptance link.

The `/api/v1/tools` routes provide tenant-scoped planner, calendar, leave, signature acknowledgment, and employee-only salary estimate workflows. Salary input is ephemeral and is not stored. Electronic signatures in this workflow are acknowledgments with an integrity hash, not a third-party qualified digital-signature service.

The built-in rate limiter uses Express's per-process store. Use a single API instance or add a shared store/API gateway limit before running multiple API replicas.

## Deploy to Vercel

Create a separate Vercel project for this API and set its Root Directory to `backend`. `src/server.js` exports a request handler for Vercel, and `vercel.json` routes all paths to that handler. Database connections are initialized lazily and reused when the function instance is warm; CORS preflight requests are answered without requiring a database connection, and database connection errors pass through Express so allowed frontend origins still receive CORS headers. In the API project's Production environment settings, configure a hosted MongoDB URI, all three independent JWT secrets, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `COOKIE_SECURE=true`, the frontend URL, and the frontend origin in `CORS_ORIGINS`. `SMTP_FROM_NAME` is optional and defaults to CalmWork. Environment variables set only on the frontend project or only for Preview/Development are not available to the production API. Redeploy the API after changing its environment variables so the new deployment receives them. Seed the platform administrator using the production database and `npm run seed:admin` before enabling admin login; remove `OPS_ADMIN_INITIAL_PASSWORD` from the deployment environment after seeding. Password reset is performed by email. Set `CORS_ORIGINS` to the frontend origin (scheme and host, no path); a trailing slash is ignored. Production cookies use `SameSite=None; Secure` for cross-origin frontend/API requests. Browser third-party-cookie restrictions can still affect separate default `*.vercel.app` domains, so custom frontend and API domains under the same registrable domain are recommended. Do not deploy with local MongoDB or development secrets.

Vercel functions are not persistent servers, so the in-process scheduled alert, trial-expiration, and calendar-reminder jobs are not reliable there. Configure an external scheduler to invoke equivalent maintenance tasks, or deploy the API on a persistent Node.js host if those jobs must run on schedule.

## Tests

Tests use `mongodb-memory-server` and Supertest; no external MongoDB is required. The in-memory server may need to download the matching MongoDB binary on first run.
### Google sign-in

The sign-in page supports Google OAuth for Business accounts only: the Google button is shown on the Business tab (it is not shown for employees) and requests `accountType=business`. Configure the provider credentials as backend environment variables; never commit secrets. Leaving `GOOGLE_OAUTH_*` empty disables Google sign-in (the API redirects back to `/login` with `oauth_error=not_configured`) instead of breaking the rest of the API.

- **Google:** In Google Cloud Console, select or create a project, configure the OAuth consent screen, and create an OAuth client ID with application type **Web application**. Add the frontend origins `http://localhost:3000` and `https://<frontend-domain>` to Authorized JavaScript origins. Add the API callback URLs to Authorized redirect URIs: locally, `http://localhost:4000/api/v1/auth/oauth/google/callback`; in production, `https://<api-host>/api/v1/auth/oauth/google/callback`. Redirect URIs must match `GOOGLE_OAUTH_REDIRECT_URI` exactly; do not use the frontend login URL or add a trailing slash/query string.
- Copy the Google client ID and secret to backend-only `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`, and set `GOOGLE_OAUTH_REDIRECT_URI` to the corresponding API callback. The frontend origin is used in Google JavaScript origins; it is not the OAuth callback.
- On the backend deployment, set `FRONTEND_URL` to the frontend origin and include it in `CORS_ORIGINS`. On the frontend deployment, set `NEXT_PUBLIC_API_URL` to the API origin plus `/api/v1`. Set `COOKIE_SECURE=true` when deployed over HTTPS, then redeploy both projects after changing environment variables. A custom frontend and API domain under the same registrable domain is recommended because browsers may block cookies between separate `*.vercel.app` domains.
- Production session cookies use `SameSite=None; Secure`; the OAuth state cookie uses `SameSite=Lax` so it is sent on Google's top-level callback navigation. Express enables `trust proxy` in production. Leave `COOKIE_DOMAIN` unset unless both apps intentionally share a cookie domain; a domain cannot bridge unrelated Vercel subdomains.
- Keep the client secret in backend deployment secrets only. Never put it in `NEXT_PUBLIC_*` variables, frontend config, source control, or chat.

OAuth uses state, PKCE, and nonce validation and requires a verified Google email. Existing active business accounts are linked using the provider subject, and an email with no existing account creates a new business workspace on first Google sign-in. Employee accounts cannot use the Business Google button: the callback enforces `accountType=business`, so a non-business account is rejected with `business_only`. Callback failures redirect to `/login` with a specific `oauth_error` query value, which is also recorded in backend logs. Verify the registered origins/callbacks and test-account/review requirements before enabling production sign-in.
