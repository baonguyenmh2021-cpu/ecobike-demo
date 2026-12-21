# Live cloud smoke -22 December2026

Frontend: https://ecobike-demo-baonguyen.vercel.app. Backend:
https://ecobike-demo.onrender.com. Frontend source
`62af4385d6d029d08f7d6427ee95f8d3748c651d`, Vercel production deployment
`dpl_5e5s2TftKGZaXFSMkM2AbFmbGtsD` READY; Render user-created Free Web Service
running source `fda3557`. Source/build and deployment are distinct evidence.
Machine-readable receipt: `docs/submission/cloud-deployment-20261222.json`.

## Observed checks

- Direct and same-origin proxied `/api/health`200/UP; database health200,
  `neondb`,57 tables/20 retained product rows. No migration/seed/cloud fixtures.
- Public root/account SPA200; anonymous `/api/auth/me`401 JSON and unknown API
  path404 JSON, private/no-store. API rewrite precedes SPA fallback.
- Real installed Chrome GET/HEAD-only:12 detail APIs,24 original image hashes,
  six retired SKUs404.390/768/1024/1440/1920px full-page Axe WCAG A/AA,
  overflow and console/network checks passed. Actual listing390/1440,
  detail1920 and report detail1440/390 screenshots observed.
- Anonymous account navigation redirects to login; F5 preserves that behavior;
  staff orders API401. Exactly two auth/me401 responses and their paired console
  messages were asserted; no other console/network errors ignored.
- Neon RR READ ONLY outbox review:0 PENDING/RETRY;6 SENT,2 CANCELLED,1 FAILED
  preserved. Recipients/credentials were not printed; emails sent in this check:0.

Local ignored evidence: `test-results/live-demo/browser-result.json`,
`anonymous-session.json`, `mail-queue-status.json` and screenshots under that
directory. Report screenshots are published under `docs/submission/assets/`.
Initial browser harness failed because Axe requires an explicit browser context;
fixed the harness context with the same assertions, retained initial failure log,
then completed the checks. Do not count the initial failed run as PASS.

## Next manual Render configuration

Set the exact `FRONTEND_ORIGINS=https://ecobike-demo-baonguyen.vercel.app`,
`NOTIFICATION_WORKER_ENABLED=true`, `HOLD_SWEEP_ENABLED=true`, then save/redeploy.
Keep `PRICING_WORKER_ENABLED=false`, `INVENTORY_ALERT_WORKER_ENABLED=false` and
the existing OTP key. Private Neon/relay variables are already imported, never
copy them into frontend config/Git/chat. Agent has no Render management access.
No worker was enabled or mail sent by these GET/HEAD checks.

Then verify real email arrival using an authorized recipient; test authenticated
Secure/HttpOnly cookie, F5/new tab/logout/RBAC and permitted business workflows.
These remain NOT_RUN on cloud; anonymous/public checks cannot prove them.
Online PICKUP completion still needs its independent business/implementation
gate. No64UC/16-workflow VERIFIED promotion.

## Open technical follow-ups

- Production-only npm audit:2 high/0 critical, ExcelJS4.4.0 and transitive
  unzipper, advisory GHSA-2756-j7rr-9464. Current reviewed use creates exports;
  no archive import route identified, but this is not a complete reachability
  proof. Review/update without npm audit fix --force or weakening behavior;
  no package changes were made in this deployment batch.
- Account/API responses had nosniff/referrer headers; public root did not show
  them in the observed response. Record the gap rather than claim every route
  passes hardening. Functional public checks above remain scoped separately.
- Full current regression, authenticated cloud acceptance, real mail and
  financial/stock/workflow acceptance are separate outstanding gates.
