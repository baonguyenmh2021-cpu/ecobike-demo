# Authentication test checkpoint

Use an isolated local `ecobike_test_codex_*` database created from the baseline schema and development seed. The test scripts refuse a nonlocal host or a database with a different name. Never run them against `ecobike_db`.

1. Set the backend process `DB_*` variables to the isolated database and `PORT=3011`; run the compiled backend.
2. Set frontend `ECOBIKE_API_PROXY_TARGET=http://127.0.0.1:3011`; run Vite on port 5176.
3. Export the same isolated `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` to the Playwright process. Its UC03 browser test creates a unique temporary user only after checking the local host, database name, and backend health response; it revokes that user's sessions afterward. The disposable test user and immutable audit trail remain in the isolated test database.
4. Run `npm.cmd run test:e2e --workspace frontend` from the root.

Playwright uses installed Chrome. It checks backend health and the database name before each test, takes login screenshots at 390/768/1024/1440/1920px, checks viewport width and console errors, and exercises login, logout, and temporary-account navigation. Screenshots and traces in `frontend/test-results/` are local and ignored by Git.

30 November 2026 result: 9/9 full browser regression tests PASS on `ecobike_test_codex_6d74e745`, including a real UC03 password-change submission, confirmation mismatch, wrong current password, cookie clearing, and login with the new password. The backend regression was 72/72 PASS at the product batch checkpoint; this branch changes no backend source. Production email delivery and OTP verification challenge remain unverified. The reusable `SessionGuard` and `PermissionGuard` are tested and applied to the relevant auth routes; later business routes must apply them explicitly.
