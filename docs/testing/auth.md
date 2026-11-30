# Authentication test checkpoint

Use an isolated local `ecobike_test_codex_*` database created from the baseline schema and development seed. The test scripts refuse a nonlocal host or a database with a different name. Never run them against `ecobike_db`.

1. Set the backend process `DB_*` variables to the isolated database and `PORT=3011`; run the compiled backend.
2. Set frontend `ECOBIKE_API_PROXY_TARGET=http://127.0.0.1:3011`; run Vite on port 5176.
3. Export the same isolated `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` to the Playwright process. Its UC03 browser test creates a unique temporary user only after checking the local host, database name, and backend health response; it revokes that user's sessions afterward. The disposable test user and immutable audit trail remain in the isolated test database.
4. Run `npm.cmd run test:e2e --workspace frontend` from the root.

Playwright uses installed Chrome. It checks backend health and the database name before each test, takes login screenshots at 390/768/1024/1440/1920px, checks viewport width and console errors, and exercises login, logout, and temporary-account navigation. Screenshots and traces in `frontend/test-results/` are local and ignored by Git.

30 November 2026 result: 9/9 full browser regression tests PASS on `ecobike_test_codex_6d74e745`, including a real UC03 password-change submission, confirmation mismatch, wrong current password, cookie clearing, and login with the new password. The backend regression was 72/72 PASS at the product batch checkpoint; this branch changes no backend source. Production email delivery and OTP verification challenge remain unverified. The reusable `SessionGuard` and `PermissionGuard` are tested and applied to the relevant auth routes; later business routes must apply them explicitly.

## UC06/07 registration and verification checkpoint

- Backend integration against isolated `ecobike_test_codex_6d74e745`: pending account and customer created atomically; duplicate response generic; pending login refused; OTP HMAC, encrypted outbox, worker plaintext send boundary, wrong attempt, expired/exhausted, one-time activation, login after verification, resend cooldown and send cap. Full backend regression 77/77 PASS.
- Playwright Chrome: register form at 390, 768, 1024, 1440, 1920px, account verification and login through live API/PostgreSQL. Full browser regression 10/10 PASS. Screenshots inspected for register 390/1440; verify screenshot is captured.
- Browser E2E obtains the test OTP only by decrypting the isolated database outbox with a test-only secret. It does not prove delivery by a real SMTP provider. Production SMTP and abuse rate controls remain unverified.

## UC08 password recovery checkpoint

- Backend integration verifies generic request response, purpose-bound reset OTP, wrong code, one-time use, password replacement, session revocation, old login refusal and LOCKED account rejection. Full backend regression 79/79 PASS against isolated PostgreSQL.
- Chrome E2E uses the actual form, API and isolated database for request, reset and fresh login. Full browser regression 11/11 PASS. Form screenshots at 390px were inspected; five viewport widths had no horizontal overflow.
- A test-only secret decrypts the isolated outbox for E2E. Real SMTP delivery and production abuse controls remain unverified.
