# Four-group closure ledger

User authorized continuous implementation/testing/integration of groups 1-4 on 13 December 2026. This is an acceptance grouping, not module ownership reassignment or a reduced 64-UC scope. Cross-group dependencies must still be tested together. Final personal-mailbox/manual acceptance is separate; real vehicle photographs are expected from the user later.

| Group | UC scope (each UC counted once) | Current gate |
| --- | --- | --- |
| 1 - Accounts and access | UC01, UC02, UC03, UC06, UC07, UC08, UC09, UC46, UC60, UC61, UC62, UC63, UC64 | IN_PROGRESS |
| 2 - Sales and fulfilment | UC04, UC05, UC10, UC11, UC12, UC13, UC14, UC16, UC18, UC20, UC22, UC23, UC28, UC32, UC38, UC39, UC42 | IN_PROGRESS |
| 3 - Procurement and receiving | UC26, UC27, UC29, UC31, UC40, UC41, UC47, UC50, UC55, UC58 | IN_PROGRESS |
| 4 - POS, aftersales, reports and administration | UC15, UC17, UC19, UC21, UC24, UC25, UC30, UC33, UC34, UC35, UC36, UC37, UC43, UC44, UC45, UC48, UC49, UC51, UC52, UC53, UC54, UC56, UC57, UC59 | IN_PROGRESS |

## Actual evidence in this execution

- Latest feature [9a8a59b](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/9a8a59b9777b50c0c2644b0255ff52ace976a61d) implements UC27 rejected-stock supplier return/disposal: Warehouse proposal, independent actual Owner approval, evidence-bound Warehouse execution and append-only withdrawal of unexecuted approvals. Feature pushed; fast-forward integrated into codex/fullstack-integration. No main merge.
- Validation on this source: affected backend25/25 PASS; frontend35 files227/227 PASS; root and reviewed backend/frontend builds plus strict component/affected E2E types PASS. Production Chrome4/4 initial reviewed and post-integration4/4 PASS58.9s, real API/guarded isolated PostgreSQL. Five-width Axe/overflow and observed revised390/1440 screenshots documented in docs/testing/receipt-dispositions.md. Earlier full572 backend regression belongs to its older source, not this tree.
- Original receiving/QC/PO budget/debt/cash history remains intact; physical removal has exact original-cost negative stock movements and explicit terminal serial states. Owner sees frozen receipt/PO/supplier/SKU/cost/frame evidence. Unknown execution retries preserve original intent/key; supersession never rewrites original APPROVED proof.
- Tracker remains64 UC, backend27 TESTED/37 IN_PROGRESS, frontend29 TESTED/35 IN_PROGRESS, zero formal VERIFIED. All four groups remain IN_PROGRESS. Remaining Group3 work: accepted/paid supplier return credits/re-entry, price variance and financial PO closure/full WF03. Closure policy is now user-approved in docs/requirements/receipt-disposition-policy.md; implementation is the next slice.

- Latest Group2 catalogue sourceedbc837: exact promotion projection/display and adjacent-decimal price-filter validation; backend7/7, components208/208, Chrome5/5 + post5/5. Latest Group3 supplier sourceddb21a8: frozen unknown-write retry and detached callback safety; backend7/7, components216/216, Chrome4/4. Both retain live API/isolated PostgreSQL, five-width Axe/overflow and observed390/1440 evidence; full UC/workflow/media gates remain open.

- Latest integrated slices: POS exit source dbab5a8 and logout recovery 0d0249a. Full serial backend106 files572/572 PASS (zero skipped/failed), frontend32 files200/200 PASS, root build/strict types PASS; production Chrome16/16 initial PASS. Post-integration15/16 plus a Windows worker-native exit before the remaining test started is separately tracked, never called a clean16/16. See fullstack-regression-20261214.md and latest handoff for the focused recheck. All four groups still require the open scope below.

- Group 1: source 5a21303; combined account Chrome 12/12 plus post-integration new cases 4/4; targeted components 20/20, types/build. Verification/recovery expired/exhausted/consumed codes, duplicate identity, lockout boundary, committed response loss and session revocation have explicit UI/DB checks. See account acceptance matrix and recovery documentation. This is not full IAM/production acceptance.
- Cross-group backend: seven existing workflow files, 13/13 PASS in 101789.2395ms on isolated 60-table test DB, sequential/worker-disabled (`logs/group-closure-workflows-20261213.log`). WF10 title explicitly limits it to its implemented segment; do not infer all 16 workflows VERIFIED.
- Frontend regression: 29 files, 172/172 PASS in 289.36s before final procurement copy/state refinement (`logs/group-closure-full-components.log`); final targeted checks tracked separately.
- Group 3 active slice: PO detail navigation/write recovery, ten component scenarios and five real Chrome procurement/approval/send tests. See procurement-experience.md.
- Integrated 24-file browser sweep across sales, receipts/QC/debts, POS, returns/repairs, counts, reports/exports and reconciliation completed 34/35 PASS in 19.7m. Report navigation aborted a capability GET; strict monitoring retained and explicit network-idle navigation fix then passed the focused report case 1/1. These are separate executions, not one clean 35/35 run.
- Group 3 draft cancellation: affected backend 31/31, components 15/15/types and corrected Chrome 6/6 PASS. Preserves lines/stock/financial history with live permission, version, transaction, race and retry gates. See purchase-draft-cancellation.md. Draft editing now adds exact supplier/line/quantity/cost changes with immutable before/after proof; source5bc47bd, backend44/44 + audit25/25, components22/22/types/build, final focused Chrome1/1 after layout refinement. See purchase-draft-editing.md and latest fullstack-progress post-integration results.

## Open work and external gates

- Keep the full CSV blockers and original UC/BR alternatives as authoritative work items. Passing a happy-path journey does not close supplier return/variance/financial closure, standalone warranty policy administration, manual cash posting/reversal/period closure, media upload/content verification or other unfinished functions. Reconcile each stale tracker blocker against actual source/tests before changing it.
- Account block expiry, verification/recovery send cap, all six controlled503 actions and remaining committed-response-loss actions now have explicit Chrome/DB evidence; see account-boundaries.md (source197e1cb, combined25/25 then final-helper post-integration13/13). Original UC/BR/manual acceptance and broader IAM review remain. Protected UC63 reset authority stays refused while the separately requested policy is unresolved; do not infer it from UC60 onboarding approval.
- Real SMTP arrival, bank settlement/payout verification, actual supplier transmission and supporting documents require genuine evidence. QUEUED/PENDING or fixture references are not external verification.
- Expense persistence exists on isolated 60-table test DB; development/production 57-to-60 migration still requires Technical Lead approval. Never execute DDL/reseed on ecobike_db.
- Photos alone do not implement media upload, validation, storage or publishing. Preserve real SKU/model/color mapping and do not fabricate specifications.
- Production/cloud resources/deployment and main merge keep their existing approval gates. Continue independent safe work around blockers.

All four groups remain IN_PROGRESS until their complete business scope and acceptance evidence are reconciled. No invented percentage or VERIFIED promotion. The newest fullstack-progress checkpoint records source SHA, run evidence and the next concrete action.
