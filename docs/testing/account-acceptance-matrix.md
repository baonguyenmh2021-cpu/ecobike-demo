# Account acceptance checklist

This checklist covers UC01–UC03 and UC06–UC09. It supplements the customer demo runbook; it does not promote any UC to VERIFIED.

## Environments

- Automated fixtures belong only in a guarded local `ecobike_test_codex_*` database. Assert the configured name and `SELECT current_database()` before writes, match the API health database, and disable all background workers except a worker-specific test.
- Browser OTP tests extract a test-only challenge from the isolated outbox. This proves the application flow, not real SMTP delivery.
- The customer performs personal-account login, password entry and mailbox verification themselves. Never put their password, OTP, SMTP password or session cookie in this document or test logs.
- Manual writes affect the database used by the running backend. Agree on that environment before registration, reset or repeated-login tests. Do not lock or reset somebody else's account.

## Twelve scenarios

| # | Scenario and expected result | Existing automated evidence | Remaining acceptance |
| --- | --- | --- | --- |
| 1 | Register a fresh address, receive OTP, verify and log in. Account must remain pending until verification. | `registration-verification.integration.test.cjs`, `registration.spec.ts`, WF08 identity lifecycle | Customer confirms actual mailbox delivery; record timing/result without recording OTP. |
| 2 | Repeat username/email registration. No duplicate identity/customer; response follows the generic-response policy. | Registration integration and WF08 coverage | Run both duplicate variants through the final UI and map explicit assertions. |
| 3 | Wrong OTP refuses activation, records attempts and preserves useful form state. | Registration integration | Confirm final UI error, retry and attempt-limit behavior. |
| 4 | Expired/consumed OTP cannot activate or be reused. | Registration integration expiry/exhaustion/replay coverage | Exercise final UI variants on isolated fixtures. Never edit real-user challenges to simulate expiry. |
| 5 | Resend before cooldown is refused; permitted resend rotates the challenge and invalidates the old code. | Registration resend/cooldown/send-cap integration | Final UI countdown/resend/error checks and repeated-click request counts. |
| 6 | Pending customer cannot obtain a full login session. | Registration integration and WF08 | Final UI guidance back to verification. |
| 7 | Correct password logs in; wrong password fails; repeated failures enforce server policy. | `auth-login.integration.test.cjs`, `auth.spec.ts` | Map all lockout thresholds/unlock behavior to current requirements; do not test repeated failures against personal/demo shared accounts. |
| 8 | F5/new tab/direct protected URL restore a valid session; guest returns to login without loops. | `customer-experience.spec.ts`, customer component suite | Re-run after session/router changes. |
| 9 | Global logout revokes active sessions; protected content is unavailable in sibling tabs and on reload. | Auth integration, customer Chrome suite | Preserve global scope in labels; no invented current-device logout endpoint. |
| 10 | Switching A to B never displays A's late profile/order response or lets A's late 401 revoke B. | Customer component race regressions; Chrome cross-tab/session checks | Retain these regressions on every relevant change; full browser profile-response race remains a separate enhancement. |
| 11 | Recovery is generic, purpose-bound and one-time; successful reset invalidates old credentials/sessions. | `password-recovery.integration.test.cjs`, `password-recovery.spec.ts`, WF08 | Actual reset-email delivery and UI error variants remain to be recorded. |
| 12 | Controlled network/5xx/response-loss failure preserves inputs, recovers loading state and creates no duplicate effects. | Existing component/Chrome 5xx and retry coverage | Missing: complete registration/resend/reset double-click and server-committed-but-response-lost scenarios, with request/DB effect assertions. |

## Manual record template

Record one attempt at a time:

```text
Case: ACC-01 ... ACC-12
Source commit / branch:
Environment / database identity:
Browser / viewport:
Test account (no password):
Steps actually performed:
Expected result:
Observed result: PASS / FAIL / BLOCKED
Screenshot or redacted evidence:
Issue / next action:
```

Real email smoke test: the customer creates a fresh account with an address they control, records request/arrival times, enters the code privately, verifies successful login and reports PASS/FAIL. SMTP authentication alone and QUEUED/PENDING notifications are insufficient evidence of delivery. Do not repeat sends to addresses the tester does not control.

Before formal acceptance, reconcile each scenario with the original UC alternative/exception flows and business rules. A row listing a test filename is an evidence pointer, not proof that every variant has passed on the latest source.
