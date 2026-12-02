# Purchase approvals and monthly budget verification — 3 December 2026

Database: local `ecobike_test_codex_nguyen_finance_20261202`, checked through current_database() before fixtures. No writes to ecobike_db, schema/seed changes or disabled security/immutable triggers.

`backend/test/purchase-approvals.integration.test.cjs` covers:

- Authentication, distinct UC50/UC58/UC31 scope, CSRF, unknown body fields, reason validation, precise amounts and no premature SENT/cash mutation.
- Creator/requester self-decision refusal; stale versions, expired requests, changed snapshots/totals; immutable final approval; same-key replay and changed-payload conflicts; opposite decisions with different keys create one final decision.
- Both actor scopes racing for one insufficient monthly envelope: exactly one approval succeeds, the other remains SUBMITTED with a budget error. Missing/invalid configuration cannot approve or automatically reject. Lowering below committed total is refused.
- Injected failure after PO update rolls back approval status, version and commitment; same-key retry after restoration succeeds.
- Whole commitment release once; received quantities, SENT and source-linked debt block cancellation. SENT remains counted; status changes do not debit again.
- Vietnam half-open month boundaries and all five committed statuses; excluded DRAFT/SUBMITTED/REJECTED; budget update RBAC, stale expected allocation and audit.
- Budget reconfiguration racing approval under the same month lock: either the cap change or the approval succeeds, never an underfunded result. Configuration matching-key concurrency/replay has one audit event; changed payload conflicts.

Initial six cases passed 6/6 (14131ms) after correcting the new budget endpoint to the Owner UC58 scope and fixing a PostgreSQL parameter cast in the PO state update. Assertions and triggers were retained; no role permission/seed was changed. A setup failure now closes its test application so a failing assertion cannot leave the test process hanging. The seventh configuration-race case was added for the final gate.

`frontend/test/e2e/purchase-approvals.spec.ts` uses installed Chrome, actual API/PostgreSQL and three roles. Initial 2/2 PASS (22.3s): explicit configuration, Manager approval, prevented underfunding, safe cancellation; Owner budget shortage blocks approval, allows reasoned rejection, then an audited increase funds another approval and safe release. No acceptance mock/interception. Page errors/failed requests/console errors are checked; only the planned underfunding 409 is allowed. Keyboard focus is checked.

Widths 390,768,1024,1440,1920 pass overflow checks for budget, Manager and Owner screens. Screenshots for each at 390/1440 were actually viewed. Review found cramped action/month controls; spacing was corrected and the final rerun is recorded at the final gate below. No comprehensive accessibility or complete WF03 acceptance is claimed.

Fixtures configure budgets explicitly through the audited Owner API; missing/invalid-setting tests prepare/restore only the isolated DB setting. Final immutable approval/audit/source history is retained; successful test approvals are canceled through the safe API to release their commitments. This is test data, not evidence of production deployment.

Final gate:

- Backend/frontend builds PASS. Full sequential backend/PostgreSQL **122/122 PASS**, zero failures/skips (151989ms), including the configuration-vs-approval race. After adding the audited malformed-setting repair assertion, targeted UC31 + approvals/budget **10/10 PASS** (21500ms) on unchanged application code.
- Pre-publish approvals/budget rerun **7/7 PASS** (15455ms) after strengthening the approval/rejection assertion to compare complete inventory and stock/debt/cash/receipt ledger counts. No application code changed after the full gate.
- After the spacing fix, Chrome stock monitoring + UC31 + UC50/UC58/budget **4/4 PASS** (26.7s). Budget and both approval screens pass all five viewport overflow checks. Initial six 390/1440 screenshots were inspected; final budget-390 and Manager-1440 screenshots were inspected again after the spacing correction. Source stock/debt remains unchanged on decisions, and safe cancellation returns budget usage to its pre-approval amount.
- Baseline 57 tables, Foundation filter behavior and existing permissions/triggers are preserved. Four explicit budget BusinessException codes are the user-authorized API extension. The Owner can repair invalid configuration via expectedAmount=INVALID with audit and the same commitment floor check.

Unit/component acceptance, exhaustive accessibility, supplier transmission/receipt/QC and full workflow acceptance remain pending. UCs remain IN_PROGRESS, not VERIFIED.
