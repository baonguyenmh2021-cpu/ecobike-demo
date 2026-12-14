# Submission release validation

Worktree `.worktrees/submission-release`, branch `codex/nguyen/submission-release-20261215`, baseline integration `d55708e`. Existing workspace/unfinished WF10 source and unrelated CRLF changes preserved.

## Expiry/cancellation correction

The native barrier regression reproduced customer cancellation HTTP500 against the original compiled source while the targeted hold sweep held inventory and cancellation held the order. The worker and lazy checkout formerly acquired expiry order locks after inventory. The corrected implementation locks the expired order set in native order first, freezes that set, then locks inventory/reservations and rechecks status/actual expiry. New expirations wait for a later pass rather than acquiring unreviewed orders after inventory. Release timestamps use the live database clock; source money/stock/hold states and caller transaction remain intact. No retry hides a deadlock.

- Original failing focused log retained at the primary workspace `logs/wf10-expiry-cancellation-red.log` (one failure, HTTP500 rather than201).
- Workflow4/4 PASS24361.4936ms, including real guest cart/checkout initial holds for accessory and vehicle, targeted expiry, repeat release, fresh hold/actual Sales confirmation/Warehouse issue, original serial/cost preservation, alert episode lifecycle, report privacy and the native cancellation race.
- Related sequential backend12files73/73 PASS236203.7232ms, zero skipped/failed; `logs/submission-release-regression.log`. This precedes the new email transport and is not a whole-project pass.

## HTTPS email

SMTP remains the default transport. Explicit `MAIL_TRANSPORT=apps-script` validates the fixed Google endpoint, shared secret and namespace. Signed payloads are sent only by POST to `script.google.com`; a Google content-response redirect is followed by GET without forwarding mail/signature. The acknowledgement must bind namespace and notification ID. Outbox plaintext payload/recipient/subject shape is unchanged; stable delivery ID is a separate private argument. Retry/FAILED state stays owned by the existing outbox transaction, with sanitized errors.

- Relay unit7/7 PASS, including VM evaluation of the reviewed Apps Script with isolated doubles. These tests do not send real email or prove mailbox arrival.
- Auth/outbox/temporary-credential/deployment regression7files22/22 PASS74664.1135ms, zero skipped/failed; `logs/submission-mail-auth-regression.log`. Includes original outbox success/backoff/failure/concurrency assertions, actual local PostgreSQL/API. Ordinary workers are off.
- Provider setup, Google authorization, live mail delivery and online acceptance remain BLOCKED until user account setup. No email is sent to arbitrary recipients by these test suites.

## Deployment artifacts

Vercel config generator2/2 PASS, fails closed for localhost/credentials/incomplete targets, proxy before SPA and private API cache policy. Render Blueprint is Free, migration/seed-free, workers off pending controlled setup. Baseline57 tables remain unchanged; no cloud database writes, production resources/paid plan, domain purchase or secret publication. User explicitly authorized public access for the newly created Vercel demo project after automatic review initially refused that setting; the retry succeeded. App authentication/RBAC remains enabled. No frontend deployment exists yet.

Final source SHA, root build, browser observations, cloud checks and report render evidence are recorded after actual execution. Existing source/reference screenshots and local tests do not prove cloud deployment or64UC/16workflow VERIFIED.
