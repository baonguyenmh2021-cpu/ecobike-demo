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
| 2 | Repeat username/email registration. No duplicate identity/customer; response follows the generic-response policy. | Registration integration and WF08; network Chrome retries the same identity after response loss; `account-otp-acceptance.spec.ts` separately tests username-only/email-only UI collisions with unchanged identity/customer/challenge/outbox and no second user. | Retain these cases when registration contracts change; broader UC rule mapping remains. |
| 3 | Wrong OTP refuses activation, records attempts and preserves useful form state. | Registration integration; network wrong-code/valid retry; verification and recovery acceptance both exhaust the configured allowance through actual UI requests, then reject a correct code with unused/proof assertions; component input retention/guidance. | Retain purpose isolation and original UC rule mapping. |
| 4 | Expired/consumed OTP cannot activate or be reused. | Verification and recovery UI tests expired disposable challenges and replay after success, with preserved used/verified timestamps and exactly one verification/reset audit; failed reset preserves original credentials and existing session. | Never edit real-user challenges to simulate expiry; real delivery remains separate. |
| 5 | Resend inside cooldown creates no new challenge/outbox; eligible resend rotates the challenge and invalidates the old code. Generic success is not proof of issuance/delivery. | Registration integration, component locks, eligible rotation/old-code refusal; account-boundaries.spec.ts drives both verification and recovery UI through the actual configured send cap, checks cooldown/capped state/hash/outbox unchanged and latest-code usability. | Real mailbox delivery and original UC/BR reconciliation remain. No invented countdown: generic responses expose no authoritative next-send time. |
| 6 | Pending customer cannot obtain a full login session. | Registration integration and WF08; OTP UI correct-password 401, zero auth sessions, pending identity and working verification link. | Original UC exception/abuse-control mapping remains separate. |
| 7 | Correct password logs in; wrong password fails; repeated failures enforce server policy. | Auth integration/Chrome and recovery failure boundary; account-boundaries.spec.ts additionally drives own-user block expiry, correct-password login, counter/deadline reset, unchanged authority and original failure/success audit counts. | Original UC/BR acceptance remains; do not repeatedly fail personal/shared demo accounts. UC62 administrative unlock is a separate workflow. |
| 8 | F5/new tab/direct protected URL restore a valid session; guest returns to login without loops. | `customer-experience.spec.ts`, customer component suite | Re-run after session/router changes. |
| 9 | Global logout revokes active sessions; protected content is unavailable in sibling tabs and on reload. | Auth integration, customer Chrome suite | Preserve global scope in labels; no invented current-device logout endpoint. |
| 10 | Switching A to B never displays A's late profile/order response or lets A's late 401 revoke B. | Customer component race regressions; Chrome cross-tab/session checks | Retain these regressions on every relevant change; full browser profile-response race remains a separate enhancement. |
| 11 | Recovery is generic, purpose-bound and one-time; successful reset invalidates old credentials/sessions. | Recovery integration/Chrome/WF08; expired/exhausted/consumed codes and real committed reset response loss; boundaries add recovery cooldown/send cap and request/resend transport cases, controlled503 then real retry. | Actual reset-email delivery and original UC/BR/workflow reconciliation remain. |
| 12 | Controlled network/5xx/response-loss failure preserves inputs, recovers loading state and creates no duplicate effects. | Six-action component matrix, original committed register/reset response loss and revoked staff-list session; account-transport-boundaries.spec.ts adds controlled intercepted503 for all six actions plus actual committed verify/verify-resend/forgot/reset-resend response loss, one request, retained input, preserved/expected real DB source and valid explicit recovery. See account-boundaries.md for exact runs. | Controlled503 is browser UI evidence, not a production server outage or every backend exception variant. Real mailbox/external evidence and full per-UC rules remain. |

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
