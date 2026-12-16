# Deployment configuration checkpoint

The target topology is a static React build, a Render Node web service, and a
Neon PostgreSQL database. This repository prepares configuration only; no cloud
resource, production database, or paid service has been created.

## Backend on Render

- Build from repository root: `npm ci && npm run build --workspace backend`.
- Start from repository root: `node backend/dist/main.js`.
- Health check path: `/api/health/database`.
- Set `NODE_ENV=production`, `HOST=0.0.0.0`; use Render's `PORT` value.
- Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL=true`
  from the chosen Neon connection details. TLS certificate verification stays
  enabled. Never commit those values or a full connection string.
- Set `FRONTEND_ORIGINS` to the exact HTTPS origin(s) of the deployed static app.
  Wildcard origins are not used with credentialed requests.
- Set `COOKIE_SAME_SITE=none` when the frontend and backend are on different
  sites. This adds a Secure cookie and requires HTTPS. For same-site custom
  domains, `lax` can be used. Third-party cookie restrictions may affect the
  different-site setup, so verify login in the target browsers before release.
- Set a stable server-only `OTP_SECRET` of at least 32 high-entropy characters.
  Configure SMTP variables and enable `NOTIFICATION_WORKER_ENABLED=true` only
  after the sender account is available and tested. Keep the key stable while
  encrypted notices or active challenges exist.
- Before enabling checkout, approve and set `CHECKOUT_TAX_RATE_PERCENT` and
  `CHECKOUT_DELIVERY_FEE_VND`, then set `HOLD_SWEEP_ENABLED=true` so expired
  reservations are released every minute. Production quote/checkout rejects
  missing fee or tax settings. The zero values in local development are test
  fixtures, not a production policy.

## Static frontend

- Set `VITE_API_BASE_URL` to the public HTTPS backend origin, without `/api`.
  This value is embedded in the browser bundle; it must never contain secrets.
- Build from repository root: `npm ci && npm run build --workspace frontend`.
- Publish `frontend/dist` and route unknown paths to `index.html` for React
  Router. No frontend runtime secret is required.

## Release gate

Before any production deployment, provision a separate reviewed database and
approve a migration plan for the 57-table baseline. Do not run the development
seed in production. Check the static build, health endpoint, credentialed CORS,
cookie behavior, SMTP delivery, and each critical workflow against the intended
cloud environment. These cloud checks are currently BLOCKED by missing accounts
and deployment approval.

The host binding and `PORT` behavior follow [Render's web service guidance](https://render.com/docs/web-services).
The explicit origin list follows [NestJS CORS guidance](https://docs.nestjs.com/security/cors).
The public build variable behavior follows [Vite's environment guidance](https://vite.dev/guide/env-and-mode).
The TLS pool option follows [node-postgres SSL guidance](https://node-postgres.com/features/ssl).
