# EcoBike Manager

Monorepo for the EcoBike retail and store management system. The tested foundation, partial authentication, and public product discovery are implemented; most business use cases are still in development.

Latest demo checkpoint (22 December 2026):12 additional photographed SKUs are published on Neon under an explicitly approved DEMO opening, preserving old products/history and57 tables. [Catalogue data, tests and local walkthrough](docs/testing/catalogue-demo.md). Render/Vercel website deployment is still pending Render connection; this is not64/64 UC acceptance.

## Requirements

- Node.js 24.15+ and npm 11 (including the component-test toolchain)
- PostgreSQL (the supplied SQL targets PostgreSQL 18)

Run commands from the repository root on Windows with `npm.cmd`.

## Local setup

1. Run `npm.cmd ci`.
2. Create an empty local PostgreSQL database for development. Apply `database/migrations/001_schema.sql`, then `database/seeds/development/001_seed_demo.sql` to that **new** database. The seed contains development-only accounts and sample records. Never apply it to production or re-run either script against an existing populated database.
3. Copy `backend/.env.example` to `backend/.env`, set the local database connection values, and keep the `.env` file untracked. Do not commit real credentials.
4. Run `npm.cmd run dev:backend` and `npm.cmd run dev:frontend` in separate terminals.

The frontend is at <http://127.0.0.1:5175>. Backend health endpoints are <http://127.0.0.1:3000/api/health> and <http://127.0.0.1:3000/api/health/database>. The Vite development server proxies `/api` to the backend.

The storefront home is `/`, the product catalog is `/products`, and the technical connection check is `/system-check`.

Registration, account verification, and password recovery are available at
`/register`, `/verify-account`, `/forgot-password`, and `/reset-password`.
OTP email requires a stable `OTP_SECRET` and a configured SMTP worker; the local
example keeps the worker disabled. See `docs/architecture/deployment.md` for
the Render, Neon and static frontend configuration checkpoint.

Warehouse staff with UC29 permission can review live stock at
`/management/inventory/alerts` and recorded episodes at
`/management/inventory/alerts/notifications`. Existing checkout, issue,
cancellation and expiry flows record internal stock alerts transactionally.
Set `INVENTORY_ALERT_WORKER_ENABLED=true` in the intended environment to enable
periodic reconciliation; the example leaves it disabled. No SMTP is needed for
this internal channel. See `docs/api/inventory-alerts.md` for episode semantics
and remaining procurement/workflow scope.

UC31 staff can create purchase order drafts and submit them at
`/management/purchase-orders`. Submission saves exact prices and routes one
versioned approval request using `MANAGER_PO_LIMIT`; it does not send the order
to a supplier. Managers decide ordinary requests at `/management/purchase-approvals`;
Owners decide large requests at `/management/large-purchase-approvals` and configure
each month's allocation at `/management/purchase-budgets`. Both decision paths lock
the same `PO_MONTHLY_BUDGET:YYYY-MM` setting before committing funds. There is no
automatic allocation: the development illustration is an explicitly configured
300,000,000 VND for each intended month. Safe cancellation before sending/receiving
can release the whole commitment. Approved detail also records manual supplier-send
evidence and a SENT state with frozen approved content; it does not deliver email
or call the supplier portal. Its tracking link pre-fills an inbound source for
explicit carrier/tracking entry. Provider delivery, receipt/QC and full acceptance
remain pending. See `docs/api/supplier-send.md`, `docs/api/procurement.md`, `docs/api/purchase-approvals.md` and
`docs/requirements/purchase-budget-business-rules.md`.

## Verification

UC47 supplier management is available at `/management/suppliers` for the baseline Manager permission: create/edit, audited deactivation/reactivation and read-only PO/debt/inbound history. Revisions prevent stale edits without changing the schema. See `docs/api/suppliers.md` and `docs/testing/suppliers.md`.

UC40 receipt liability reconciliation is available at `/management/receipt-debts`: accountant confirms document evidence against QC-accepted value and increases the same debt after supplemental QC. Payments remain separate UC41 operations. See `docs/api/receipt-debt.md` and `docs/requirements/supplier-receipt-debt-policy.md` for the adopted policy and remaining limits.

UC27 now provides `/management/goods-receipts` and PO detail links for partial physical receipts, per-vehicle serial/QC and supplemental pending QC. Only QC-accepted accessories enter moving-average sellable cost; rejected/pending stay quarantined. See `docs/api/goods-receipts.md`, `docs/requirements/receipt-qc-business-rules.md` and `docs/testing/goods-receipts.md`. Supplier returns/price variance, supplier-debt integration and complete WF03 acceptance remain pending.

Run `npm.cmd run build` and `npm.cmd run test:backend` from the repository root. The backend test command builds the backend before running Node's test runner. Set `DB_NAME` to a separate local database named `ecobike_test_codex_*` before running the backend tests; the transaction test enforces this and never uses the populated development database. See `docs/testing/auth.md` for the browser test setup.

My and Hằng use separate test databases and ports. See `docs/testing/parallel-postgres-setup.md` for the Windows PowerShell commands, private password entry, schema/seed setup, and full-stack test gate.

## Repository layout

- `backend/`: NestJS API, PostgreSQL connection, shared HTTP foundation, and tests
- `frontend/`: React and Vite application
- `database/migrations/`: baseline schema
- `database/seeds/development/`: development sample data
- `docs/handoff/`: current implementation evidence and next steps

See `docs/handoff/backend-foundation.md` for the tested Foundation checkpoint. The 64 passing Foundation tests do not represent completion of 64 business use cases.

UC26 warehouse draft authoring is at `/management/products`. Read [technical draft API](docs/api/product-drafts.md), [Owner activation policy](docs/requirements/product-activation-policy.md) and [verification evidence](docs/testing/product-drafts.md). Draft submission routes the complete frozen proposal to UC55/Owner; it does not activate the SKU. The latest overall counts and code/checkpoint links remain in [full-stack progress](docs/handoff/fullstack-progress.md) and [UC tracker](docs/handoff/uc-tracker.csv).

Owner decisions and scheduled history are at `/management/pricing`. See [UC55 API](docs/api/pricing.md), [worker configuration/recovery](docs/architecture/pricing-worker.md) and [tests](docs/testing/pricing.md). `PRICING_WORKER_ENABLED` defaults to false; enable it explicitly only for the intended environment. Activation approval keeps a new SKU private until due application succeeds. ACTIVE-SKU price proposals instead keep sales open at the old price, preserve policy/defaults and old orders, then change only the due price. See [repricing evidence](docs/testing/repricing.md). New warranty-policy proposals in activation packages are published only by independent Owner approval through WarrantyPoliciesModule; ACTIVE warranty-only proposals are implemented; standalone policy administration remains pending.

Catalogue exact-price fields and unpublished-reference handling are described in [public compatibility notes](docs/architecture/catalog-price-precision-gap.md). Storefront home/list/detail use exact strings while existing numeric response fields remain; reference-only records are not treated as uploaded product photos.

ACTIVE warranty changes use the same warehouse SKU workbench and independent Owner review, with a separate policy schedule. They retain ACTIVE/price and old order policy snapshots; no price-history event is fabricated. Read [policy-only rules](docs/requirements/active-warranty-changes.md) and [test evidence](docs/testing/active-warranty.md). Standalone administration and full workflow/media/accessibility acceptance remain pending.

UC55 also supports safe independent rejection of expired/stale/malformed SUBMITTED product proposals, preserving current source edits and all immutable evidence. UC26 can correct/resubmit an unprotected activation returned to DRAFT; ACTIVE SKUs stay unchanged. Approved schedules cannot be canceled through this action. See docs/requirements/pricing-unapproved-recovery.md and docs/testing/pricing-recovery.md for contracts, limitations and actual test results.

UC30 warehouse stock counts capture audit-backed server inventory/serial snapshots, save discrepancy drafts and submit a frozen request exclusively to independent Owner review. Preparation/decision alone does not apply inventory changes. Approved application, source/QC/cost verification, LOST/recovery and retry/concurrency handling are implemented; see docs/api/stock-counts.md and docs/testing/stock-count-acceptance.md.

UC30 Owner review/approve/reject is implemented at /management/stock-count-approvals with actual role/full-session/independence/proof/version checks. Warehouse sees the final decision/reason. Separate approved application or atomic approve-and-apply requires current evidence for every line; rejection never adjusts stock. See docs/testing/stock-count-owner.md and docs/testing/stock-count-application.md.


## Stock-count acceptance checks

After the root build, run `npm.cmd run test:components --workspace frontend` and `npm.cmd run test:components:types --workspace frontend`. Backend policy/DTO unit tests require only compiled code; PostgreSQL/browser tests require the guarded isolated database and disabled ordinary workers. See [UC30 acceptance evidence and commands](docs/testing/stock-count-acceptance.md). Automated axe/keyboard checks do not claim exhaustive screen-reader certification; latest WF10/report gates are recorded in the handoff.

UC31 now supports exact-price editing and cancellation of unused purchase drafts, preserving source history and stock/financial state. See [editing](docs/testing/purchase-draft-editing.md) and [cancellation](docs/testing/purchase-draft-cancellation.md). Account OTP/login boundary evidence is in the [12-scenario checklist](docs/testing/account-acceptance-matrix.md).

POS protects unsaved drafts before account navigation/global logout and before local reset/switch, with explicit save/discard/stay choices and keyboard focus handling. See [UC02/BR30 evidence and manual follow-up](docs/testing/pos-draft-exit.md). Release browser checks also run against the actual frontend production build through Vite preview; native Windows Vite-dev failures are retained as an unresolved tooling issue, rather than treated as successful tests. All automated runs must use the isolated test database, an explicit `ECOBIKE_E2E_BASE_URL` and `ECOBIKE_API_PROXY_TARGET`, with ordinary workers disabled.

UC53 internal inventory reports are available to effective UC53 permission holders at `/management/inventory-report`: exact SKU/current counters, Vietnam half-open movement periods, ledger diagnostics and paginated serial history including LOST. GET is read-only for business data, with a consistent PostgreSQL snapshot and no-store responses. See [contract](docs/api/inventory-report.md) and [verification](docs/testing/inventory-report.md).

UC52 `/management/revenue-report` separates delivered goods revenue before VAT, completed commercial returns, posted receipts/refunds and placed-order counts by period/channel. It uses original price snapshots, not current product prices or paid totals, and explicitly flags unassigned/invalid sources. See [contract](docs/api/revenue-report.md) and [verification](docs/testing/revenue-report.md); whole WF15/financial acceptance remains separate.

UC44 `/management/finance-report` adds Accountant-only shared revenue, historical COGS/source tables, posted ledger and explicit current whole-store debt snapshots. Expense/operating result remain unavailable pending approved document/schedule/closure storage; this is partial UC44, not full acceptance. See [contract](docs/api/finance-report.md), [approved reporting rules](docs/requirements/reporting-recognition-policy.md) and [unapplied expense-storage proposal](docs/architecture/expense-storage-proposal.md).

UC45 adds actual Excel/PDF download actions to the finance page, requiring both read/export permissions. Files include all source rows within a bounded export, exact money, snapshot/filter information, current-debt basis and incomplete-expense markers. See [export contract](docs/api/report-export.md) and [verification](docs/testing/report-export.md). Expense storage remains deferred; export never substitutes zero for missing costs.

UC46 `/management/employees` lets an authorized active Manager maintain employee
codes, departments and working status, with separate readonly account status.
Profiles can attach an existing unlinked staff account; account creation/roles/
locking remain Admin-owned UC60–64 work. INACTIVE employment never silently
locks an account. See [contract](docs/api/employees.md), [verification](docs/testing/employees.md)
and [WF16 remaining scope](docs/workflows/wf16-employees-access.md).

UC62 `/management/users` lets a concrete Admin with UC62 lock/unlock ACTIVE or
LOCKED accounts, with reason, explicit confirmation, revision and atomic audit.
Locking revokes existing sessions; unlocking requires a fresh login and preserves
employment, password and role. Pending verification, self-lock and last-Admin
protection are enforced by the API. See [contract](docs/api/account-status.md)
and [verification](docs/testing/account-status.md). The following sections describe
UC60/61/64 delivery; genuine UC60 email delivery, UC63 and complete WF16 acceptance remain.

UC64 `/management/audit-logs` provides Admin-only read-only audit metadata with
exact actor/action/entity/ID/date filters and paging. Raw before/after payloads,
credentials, personal text and financial values are not exposed. Unknown legacy
names stay visible as explicitly masked rows; original history is preserved.
See [contract](docs/api/audit-reader.md), [policy](docs/requirements/audit-reader-policy.md)
and [verification](docs/testing/audit-reader.md).

UC61 configuration review: actual Admin with FULL/UC61 opens `/management/rbac` from Account or Management to inspect direct/inherited grant sources, select roles and filter permissions. `GET /api/admin/rbac` is private and read-only. Approved graph changes now use `/management/rbac-changes`; Owner requires an explicitly granted UC61 permission (never auto-granted). See docs/api/rbac-workflow.md; see docs/api/rbac-review.md and docs/testing/rbac-review.md.

UC60 ordinary onboarding: actual Admin/FULL/UC60 opens `/management/users/new`
to create an operational staff account and working profile atomically. Server
generates expiring temporary credentials in an encrypted email outbox. First
login permits only password change, followed by fresh login. Queueing is not
confirmed mail delivery. Owner/Admin creation now uses `/management/staff-account-requests`: Admin
proposes a frozen package, an actual Owner decides independently, then Admin
activates it. Direct privileged creation is refused. Original decision/source
proof and current authority are rechecked; no credential exists before activation.
See [privileged contract](docs/api/staff-account-approvals.md).
See [contract](docs/api/staff-onboarding.md) and
[evidence/remaining acceptance](docs/testing/staff-onboarding.md).
