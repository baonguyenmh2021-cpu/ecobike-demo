# OTP final UI exception acceptance

This continuation exercises the existing registration/verification rules through real Chrome, HTTP API and guarded isolated PostgreSQL. It improves generic verification-error guidance without changing API/security contracts or shared OTP settings. Account recovery source is `57d413e`; integration checkpoint before this branch is `91a6196`.

`frontend/test/e2e/account-otp-acceptance.spec.ts` covers:

- Username-only collision with a fresh email, and email-only collision with a fresh username. Both keep the generic 201 response and verification navigation. The original identity/customer/challenge/outbox snapshot is unchanged and no second identity is created.
- A pending customer enters the correct password but receives login 401, gets no auth session and remains pending. The verification link stays usable.
- An expired disposable challenge cannot activate the account. Only this test's own challenge timestamps are prepared, after checking `current_database()` on the fixture client.
- Wrong codes consume the configured attempt allowance through actual UI/API calls. Even the correct code is then refused; the account stays pending, challenge unused and verification audit absent. The test reads the configured limit without changing it.
- An eligible resend reads the configured cooldown and prepares only its own challenge's last-send time. The UI issues the resend, old pending notification becomes CANCELLED and a new PENDING outbox entry appears. The old code fails, the new code verifies once, and replay fails without changing original used/verified timestamps or adding another verification audit. PENDING is not SMTP delivery.

The common helper `helpers/account-acceptance.ts` retains the previous network suite's local/test-database/health/worker guards, native latest-outbox ordering and exact-method/URL/status/step error monitoring. It does not ignore unrelated console/network/HTTP errors. Unexpected errors fail the test; deliberate 400/401/abort responses must each be observed exactly once inside the controlled step. OTP assertions use booleans where practical to avoid printing codes.

The first run passed 5/8 and exposed an unusable generic HTTP 400 message on invalid/expired/replayed verification. Frontend now recognizes only that generic message in the verification action, suggests checking email/code or requesting resend and does not assert a specific rejection cause. Informative server messages remain intact. Component coverage adds an exact guidance/input-preservation/no-resend assertion; browser assertions require this user-facing guidance and retain all original database/security checks. Original failed log/traces remain in `logs/account-otp-acceptance-20261213-run1-failures.log` and `test-results/otp-run1-*`.

No challenge/account/audit rows are deleted after a run. No production data, personal password, real email or SMTP credential is needed. The expired-verification error state additionally checks full-page Axe/overflow at 390/768/1024/1440/1920, retains masked-code screenshots and checks Tab order from email through code, verify and resend. These checks do not claim screen-reader certification.

Remaining acceptance includes recovery-purpose expired/consumed/attempt-limit UI variants, login lockout boundaries and remaining controlled network/5xx variants; actual personal mailbox delivery and full UC/workflow acceptance remain separate. No VERIFIED promotion follows from these scenarios alone.

Validation: corrected Chrome run 8/8 PASS in 43.5 seconds (`logs/account-otp-acceptance-20261213-browser.log`), comprising five new exception cases and the three original network/session cases after helper extraction. Targeted components 19/19 PASS in 17.71 seconds (`logs/account-otp-components.log`); strict types and root build PASS (`logs/account-otp-component-types.log`, `logs/account-otp-root-build.log`, existing bundle warning). Expired verification passed all five Axe/overflow widths and keyboard order. Observed the actual masked-code 390/1440 screenshots. All owned servers stopped; development database untouched.

Source: https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/888f50a2802f9a4e64f1d242e8ec12e6e45ce3ff on `codex/nguyen/account-otp-acceptance`, pushed and fast-forward integrated from `91a6196`.

Post-integration root build PASS (`logs/account-otp-post-integration-build.log`); all five new Chrome cases PASS again, 5/5 in 27.0 seconds (`logs/account-otp-post-integration-20261213-browser.log`). Owned test API/Vite servers stopped.
