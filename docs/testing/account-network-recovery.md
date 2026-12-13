# Account network recovery

This slice hardens the existing UC06/07/08 forms and UC20 list session recovery. It does not change API contracts, authentication rules, database schema or SMTP delivery status.

## Behavior

- Registration, recovery request, verification and reset use an immediate local action lock. Verify/reset and their resend button share the lock. Inputs remain frozen while the submitted intent is pending.
- A failed transport may follow a committed server operation. Keep entered values, release loading state and explain that the result is uncertain. Never automatically resend a mutation. Reset guidance asks the customer to try the new password before repeating recovery.
- Ignore UI callbacks after navigation/unmount; a late success cannot redirect the next screen. Unmounting does not claim to cancel server processing.
- Preserve backend validation errors. A generic resend success does not prove issuance or delivery, so retain the entered code and use conditional copy. No hardcoded countdown or guessed cooldown.
- A current UC20 list read receiving 401 delegates to the shared session handler; it cannot masquerade as an empty list. Superseded reads remain ignored.

## Evidence

- `frontend/test/components/account-network.test.tsx`: 18 passing cases across six actions: duplicate bursts, input retention/retry, late success, shared verify/reset-resend locks, password mismatch and server-validation errors.
- Full component regression: 28 files, 160/160 PASS, 128.46 seconds (`logs/account-network-full-components.log`); strict component types PASS. Root workspace build PASS (`logs/account-network-root-build.log`), with the existing bundle-size advisory.
- `frontend/test/e2e/account-network.spec.ts` uses real API and guarded local PostgreSQL, not production mocks. It deliberately aborts the browser response only after `route.fetch` confirms the actual mutation response. Extra submit events while pending must issue no extra request.
- Corrected complete Chrome regression: 12/12 PASS (`logs/account-network-20261213-browser.log`): three new scenarios plus registration, recovery, four auth, two customer experience and valid staff confirmation. No retries configured.
- Source: https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/57d413e3af2a4e78ad58da28d570286a190a2a19, pushed on `codex/nguyen/account-network-recovery` and fast-forward integrated. Post-integration root build PASS; the three new Chrome cases pass 3/3 in 37.7 seconds (`logs/account-network-post-integration-20261213-browser.log`). Owned test servers stopped.
- Register proof: one user/customer/challenge/outbox after response loss, manual duplicate retry and immediate generic resend; wrong OTP leaves the identity pending; correct verification activates it and login succeeds.
- Reset proof: one submitted reset and one reset audit; a pre-existing session returns 401; a new login succeeds using the changed password despite the deliberately lost reset response.
- Staff proof: a real logout revokes the session; the subsequent list read gets 401 and returns to login rather than showing zero orders.
- Both uncertain-result pages run full-page Axe and overflow checks at 390/768/1024/1440/1920. Screenshots are retained under ignored `test-results/account-network-*`; reset screenshots mask the test OTP. Observed screenshots include register 390 and reset 1440; automated checks are not formal screen-reader certification.

Initial Chrome runs each passed 11/12. Run1 expected the lazy login session probe before it had begun; run2 demonstrated the same 401 arriving after the expectation scope ended. Explicitly await that exact response instead of treating a transient network-idle gap as completion. Original security/data assertions remain, with an additional database ACTIVE assertion. Failures/traces remain in `logs/account-network-20261213-run1-failures.log`, `*run2-failures.log` and `test-results/account-network-run1-registration|run2-registration`. The initial component failure came from a test-only `<output>` adding an unintended status role; its summary remains in `logs/account-network-components-run1-summary.md`.

## Manual follow-up

1. On an agreed test environment, register an address you control and enter the email OTP privately. Record request/arrival times and result, never the code or password.
2. Navigate away while a request is pending. The next screen must remain in place when the old request completes.
3. On a disposable account, interrupt the browser connection during registration/reset. Read the uncertain-result guidance and check email or try the new password before sending another request.
4. Recover normal connectivity and explicitly retry when needed. Existing server cooldown, attempt and duplicate-identity rules still apply.

Later OTP/recovery/boundary acceptance documents add separate username/email collisions, expired/consumed/attempt-limit codes, block expiry, send cap, remaining real committed response loss and six controlled503 actions. See account-boundaries.md and latest handoff for actual source/run evidence; intercepted503 is UI handling evidence, not every genuine backend failure variant. Remaining acceptance includes actual SMTP arrival and full original UC/BR/workflow mapping. No UC is promoted to VERIFIED by this slice. Development `ecobike_db` is untouched; no DDL, reseed, history deletion or worker activation.
