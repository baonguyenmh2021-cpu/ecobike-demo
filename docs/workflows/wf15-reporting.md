# WF15 — Reporting integration (IN_PROGRESS)

Original scope UC44/45/52/53/54/59. Approved definitions are in docs/requirements/reporting-recognition-policy.md and BR34 trace. UC52/53 have their own TESTED read scopes; partial UC44 now composes the same revenue source with protected COGS, ledger and current debt in one snapshot. No full WF15 verification.

Current path: effective role/session permission -> validated Vietnam period/channel/pages -> single repeatable read-only client -> checked baseline view/source -> shared revenue -> historical COGS/return completeness -> posted ledger -> CURRENT_BALANCE/asOf whole-store debt -> incomplete expense/result marker -> permission-safe actual UI.

Exceptions covered by current segment tests: unauthorized Manager cost request, invalid/repeated filters, cross-period return, missing/partially NULL COGS, unknown earlier return cost, unallocated channel cash, concurrent committed SALE between income/cost reads, historical filter leaving current debts unchanged, empty pages and exact decimal math. No source mutation/reconciliation fabricated by a report.

UC45 now extends this read path into actual Excel/PDF with both effective UC44/UC45 permissions, bounded all-page source data, exact text money and the same incomplete/current-balance basis. Export reads a new single snapshot at download time and states this explicitly; no falsely frozen earlier screen. See docs/api/report-export.md and docs/testing/report-export.md for own verification.

Remaining: approved expense schema and document confirmation, real multi-month service schedule, provisional/frozen monthly allocations, closed-period correction authority, Owner profit/margin, expense-dependent export content, dashboard, complete project regression and whole16-workflow/64-UC acceptance. User defers the57->60 proposal until independent existing-schema UCs are finished. Baseline57 stays unchanged until a reviewed additive migration is explicitly approved. No Manager/unauthorized cost/profit export and no full acceptance from build/HTTP200 alone.
