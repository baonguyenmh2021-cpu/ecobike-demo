# UC60 onboarding evidence and remaining acceptance

All fixture writes use the existing isolated local
ecobike_test_codex_nguyen_finance_20261202, with host/name/current_database guards;
runner also asserts57 baseline tables. Ordinary workers are disabled. No DDL,
reseed, development mutation or immutable-history cleanup.

`backend/test/staff-temporary-auth.integration.test.cjs` first proved2/2 failures
on original compiled Auth: limited session outlived temporary credential and
expired credential could change password via an existing limited session.
Original evidence is retained in ignored uc60-temporary-before-fix.log. The fixes
cap session lifetime and recheck live session/temporary expiry under user lock.

`backend/test/staff-accounts.integration.test.cjs` covers actual PG + HTTP creation,
encrypted outbox confidentiality, safe audit/response, unchanged verification,
working-profile consistency, same-intent retry/changed-intent conflict, duplicate
identity protection, actual Admin/FULL authority, CSRF, unknown fields, stale role
generation, abstract/customer/privileged denial, invalid policy/encryption and
rollback after an actual outbox insertion followed by injected failure.
Temporary login → forced password change → old session revoked → fresh FULL
login is checked against exact DB-derived permissions, including SALES_STAFF UC20.
An initial test incorrectly expected customer UC16; retained failure log is
uc60-focused-initial-failure.log. Corrected7/7 PASS,47210.773ms.

`frontend/test/components/staff-accounts.test.tsx` covers denied access without
requests, intent/key/revision-preserving retry, accurate queued receipt, graph
refresh clearing old role choice, and disabled invalid credential configuration.
Initial label failure is retained; explicit accessible username label and help
description corrected the component. Full component suite74/74 plus strict types
PASS; after final menu/spacing polish, affected4/4 PASS (4.11s) and strict types PASS.

`frontend/test/e2e/staff-accounts.spec.ts` uses installed Chrome, real API and
isolated PostgreSQL. The browser creates a real account/profile/outbox, privately
decrypts only its guarded test invitation, then uses real login/change-password
forms and confirms full role permissions. It does not simulate SMTP or pretend
the notification was sent. Covers Account discovery, keyboard traversal,390/768/
1024/1440/1920 widths, full-page axe/overflow, observed screenshots, recovery
from explicit test transport failure and actual Manager denial. Console/network
errors in the successful workflow fail the test. No excluded axe nodes/rules.

Initial Chrome2/2 PASS51.5s; six screenshots were actually observed. Visual
inspection found duplicate active navigation and duplicate role display; fixed
and final rerun2/2 PASS37.8s. All six final screenshots at five widths were actually observed;7 full-page axe reports0violations/0incomplete archived in ignored test-results/uc60-final-reports. Root polished build PASS (main501.59kB; existing Vite warning retained). No formal screen-reader certification claim.

The separate privileged creation implementation/gates now live in
staff-account-approvals.md. Remaining acceptance includes genuine external
delivery and composed full WF16/UC63. Ordinary onboarding tests do not mark UC60/WF16 VERIFIED.

Final complete compiled sequential backend regression:453/453 PASS
(1277484.2187ms),0fail/skip/cancel/todo, uc60-regression-full.log. All actual
*.test.cjs files were discovered, no helper-load pseudo-test accounting. Same
polished application source as root build/Chrome gates. No backend rebuild or
shared-DB browser mutation during the run. Source review covered30 explicit
paths; staged diff check PASS and secret-pattern scan0. Original local files and
failed evidence preserved. Post-integration gate is recorded in handoff/tracker.
