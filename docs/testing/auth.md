# Authentication test checkpoint

Use an isolated local `ecobike_test_codex_*` database created from the baseline schema and development seed. The test scripts refuse a nonlocal host or a database with a different name. Never run them against `ecobike_db`.

1. Set the backend process `DB_*` variables to the isolated database and `PORT=3011`; run the compiled backend.
2. Set frontend `ECOBIKE_API_PROXY_TARGET=http://127.0.0.1:3011`; run Vite on port 5176.
3. Run `npm.cmd run test:e2e --workspace frontend` from the root.

Playwright uses installed Chrome. It checks backend health and the database name before each test, takes login screenshots at 390/768/1024/1440/1920px, checks viewport width and console errors, and exercises login, logout, and temporary-account navigation. Screenshots and traces in `frontend/test-results/` are local and ignored by Git.

30 November 2026 result: 3/3 browser tests PASS on `ecobike_test_codex_6d74e745` after effective permission loading was added. Backend regression: 68/68 PASS. Production email delivery, OTP verification challenge, and the browser password-change submission remain unverified. The reusable `SessionGuard` and `PermissionGuard` are tested and applied to the relevant auth routes; later business routes must apply them explicitly.
