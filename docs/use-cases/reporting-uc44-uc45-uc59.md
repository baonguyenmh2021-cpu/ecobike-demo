# Reporting acceptance scope after DEC-REPORT-01..05

## UC44 — Accountant financial report

IN_PROGRESS: real existing-schema API/UI and tests for shared revenue, line-total COGS/return, posted ledger and current whole-store debts. Same PoolClient/RR read-only snapshot and safe UC52 projection. Expense storage/confirmation/schedules/frozen periods remain unimplemented; expense/operating result are null/incomplete. No full TESTED/VERIFIED acceptance inferred from these segment gates. Contract: docs/api/finance-report.md; evidence: docs/testing/finance-report.md.

## UC45 — Excel/PDF export

NOT_STARTED: export must use the same source, one consistent snapshot, role-authorized fields, filter/time/source/completeness metadata, visible current-debt basis and unavailable expense markers. Manager scope cannot download COGS/profit through export. Actual XLSX/PDF generation, accessibility/visual checks and UI/API/export parity remain pending. No fake download action or file descriptor is implementation.

## UC59 — Owner profit report

NOT_STARTED: gross profit=net revenue-net COGS; operating profit=gross profit-confirmed expenses; operating margin=N/A for net revenue<=0. Missing COGS/return/expense input prevents a complete result. Shared monthly allocation uses SALE-before-RETURN weights and confirmed closed snapshots, not day-range recomputation. Pure provisional allocation unit evidence is not expense journal, Owner API, margin or UC59 acceptance. No inferred profit from cash.

Review [expense-storage proposal](../architecture/expense-storage-proposal.md) before any migration. Further execution must not repeat settled business questions or silently bypass missing persistence/expense confirmation.
