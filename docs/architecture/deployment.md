# Deployment configuration checkpoint

The target topology is a static React build on Vercel, a Render Node web service,
and a separate Neon demo PostgreSQL database. Verified on22 December2026:
`https://ecobike-demo-baonguyen.vercel.app` is public and proxies to
`https://ecobike-demo.onrender.com`; database health confirms `neondb`57 tables.
Vercel deployment62af438 is READY; Render was provisioned manually by the user
with source fda3557. The agent still has no Render management connection. No paid
service is authorized. Read the latest handoff before changing deployment.

## Backend on Render

- Build from repository root: `npm ci --include=dev --ignore-scripts && npm run build --workspace backend`.
  The build explicitly installs devDependencies for Nest CLI/TypeScript even with
  `NODE_ENV=production`; dependency lifecycle scripts remain disabled.
- Start from repository root: `node backend/dist/main.js`.
- Render health check path: `/api/health`; also verify `/api/health/database`
  before publishing the frontend.
- Set `NODE_ENV=production`, `HOST=0.0.0.0`; use Render's `PORT` value.
- Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL=true`
  from the chosen Neon connection details. TLS certificate verification stays
  enabled. Never commit those values or a full connection string.
- Set `FRONTEND_ORIGINS` to the exact HTTPS origin(s) of the deployed static app.
  Wildcard origins are not used with credentialed requests.
- The reviewed demo uses a Vercel `/api/*` rewrite to the real Render HTTPS
  origin. Browser API requests share the frontend origin; use
  `COOKIE_SAME_SITE=lax`, Secure/HttpOnly cookies and exact frontend CORS origins.
  Verify the actual proxy/cookie behavior, including F5 and logout, after deploy.
- Set a stable server-only `OTP_SECRET` of at least 32 high-entropy characters.
  The demo uses `MAIL_TRANSPORT=apps-script` with private `EMAIL_RELAY_URL`,
  `EMAIL_RELAY_SECRET`, and `EMAIL_RELAY_NAMESPACE`. The relay has been configured
  privately; localhost delivery evidence is separate from cloud delivery. Enable
  `NOTIFICATION_WORKER_ENABLED=true` only after reviewing actual outbox recipients
  and agreeing to a controlled live-mail check. Keep the key stable while encrypted
  notices or active challenges exist. Do not drain example recipients to real mail.
- User approved demo-only `CHECKOUT_TAX_RATE_PERCENT=0` and
  `CHECKOUT_DELIVERY_FEE_VND=0` on14 December2026. These are configured explicitly in
  `render.yaml`; they are not a real trading tax policy. Enable the hold sweeper
  deliberately after target/configuration validation. Ordinary test runs keep all
  workers off; pricing remains opt-in.

## Static frontend

- Generate `vercel.json` only after obtaining the actual healthy Render origin:
  `node scripts/configure-vercel.mjs https://ACTUAL-BACKEND.onrender.com`.
- Leave `VITE_API_BASE_URL` empty for this same-origin rewrite topology. Never
  put private database or relay settings in frontend build variables.
- Build from repository root: `npm ci --include=dev --ignore-scripts && npm run build --workspace frontend`.
- Publish `frontend/dist` and route unknown paths to `index.html` for React
  Router. No frontend runtime secret is required.

## Release gate

The user has already approved a free public demo on the selected Vercel account
and separate Neon database. Do not ask for that same authorization again. Never
run a migration/seed/reset at service start or against `ecobike_db`; Neon already
has its authorized bootstrap and12 photographed ACTIVE products. Check the static
build, real health endpoint, exact CORS, cookie/CSRF behavior, HTTPS mail and
critical workflows against the deployed environment. Public GET/HEAD catalogue,
images, anonymous authorization and SPA refresh have passed live checks. Full
authenticated/mail/workflow acceptance remains open; all four workers started
disabled. Enable notification/hold processing deliberately after reviewing the
queue and configure the exact confirmed frontend origin. Full64UC acceptance is
a separate gate; a successful deployment does not close it.

The host binding and `PORT` behavior follow [Render's web service guidance](https://render.com/docs/web-services).
The explicit origin list follows [NestJS CORS guidance](https://docs.nestjs.com/security/cors).
The public build variable behavior follows [Vite's environment guidance](https://vite.dev/guide/env-and-mode).
The TLS pool option follows [node-postgres SSL guidance](https://node-postgres.com/features/ssl).
