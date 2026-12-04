# Expense persistence proposal — REVIEW REQUIRED, NOT APPLIED

DEC-REPORT-01..05 is approved business policy; this database design is a proposal. No migration is executed, no baseline file edited and no table is added by this branch. Development ecobike_db remains untouched. Existing57 tables remain unchanged.

## Why existing storage is insufficient

cash_transactions stores payment time/direction/source, not service recognition dates, expense classification, approved documents or monthly frozen revenue weights. Treating OUT as expense duplicates supplier/refund/transfer payments and cannot represent unpaid or multi-month expense. Mutable JSON settings alone cannot enforce document-line uniqueness, schedule totals and immutable period closures under concurrent confirmation.

## Proposed additive model (57 ->60 tables, subject to Technical Lead approval)

- operating_expenses: bigint ID; stable source_type/source_id/source_line reference with unique business key; document reference/evidence URL, description/category; exact numeric amount/currency; direct channel ONLINE/POS or SHARED; status/version; creator and actual Accountant confirmer/timestamps; confirmation operation UUID/fingerprint; optional immutable correction-to reference. No payment insert is an expense confirmation. Immutable confirmed facts; corrections are separate linked entries, no overwrite/delete.
- expense_allocations: expense FK, explicit recognition/service date and Vietnam period_month, scheduled amount; per-channel final amounts ONLINE/POS/UNALLOCATED; allocation stage/provisional status and period-closure FK; version/operation proof. Unique expense schedule line and recognition/channel keys. Confirmed schedule sum must equal confirmed document amount; allocation per schedule line must equal that line's amount. No automatic daily/monthly proration without a real document schedule.
- expense_period_closures: unique month, state/version, verified SALE totals/weights, source cutoff/proof fingerprint and exact totals, active independent reviewer/confirmation metadata and audit reference. Separate period row is needed even when no expense exists, to serialize closure/confirmation and preserve one authoritative frozen denominator for all expenses. No arbitrary two-table overloading of expense rows as period records. Final column/constraint/role contract needs review.

All money uses numeric(18,2), ratio numerator/denominator are exact stored revenue amounts, never JS float. Shared ONLINE=round(shared*SALE_online/SALE_total,2), POS=shared-ONLINE. Zero denominator puts the full amount in UNALLOCATED. Open periods are clearly provisional; closing requires complete eligible SALE snapshots and matching expense totals. Closed-period correction/reopening authority and treatment must be approved before write APIs are implemented, rather than silently restating frozen reports.

## Transaction/security contract to review

Existing UC41-owned source/document confirmation is the proposed write boundary, requiring its effective permission and actual active Accountant; UC44/52/54/59 are read-only and confer no expense-write authority. Verify this ownership/API mapping in review. Lock period rows chronologically, then expense headers and schedule rows by native bigint. Shared caller PoolClient for confirmation/allocation/closure/audit; version checks, CSRF, operation UUID+fingerprint, source uniqueness and rollback/concurrency gates. No hook/job enabled by default. No invoice/provider payment can create expense a second time.

## Migration and acceptance plan

First provide numbered additive SQL with constraints/indexes/FKs and exact approved service contracts, review them, then apply ONLY to a new guarded isolated test database after Technical Lead approval. No baseline mutation or automatic reconstruction of legacy OUT entries. Legacy expense import requires explicit Accountant document confirmation. Backups/rollback and deployment approvals are separate; application feature flag defaults off until storage is present. Never execute DROP/TRUNCATE as rollback against populated history.

Tests required before adoption: source-document duplication, actor/permission/CSRF/versions, multi-month schedule totals, service/payment separation, unpaid expenses, direct/shared channel, zero denominator, exact decimal/residual rounding including one cent/large values, concurrent confirmation/closure, immutable closed snapshot, retry/rollback/corrections, partial day-ranges retaining monthly denominator, and UI/API/Excel/PDF parity. Current branch implements existing-schema revenue/COGS/cash/current-debt reads and marks expenses/operating profit unavailable; this proposal is not completed expense implementation or UC59 acceptance.
