# EcoBike architecture

The repository uses npm workspaces: NestJS/TypeScript in `backend`, React/TypeScript/Vite in `frontend`, and PostgreSQL with the original 57-table baseline. Actual implementation and acceptance are tracked in [full-stack progress](docs/handoff/fullstack-progress.md) and [64-UC tracker](docs/handoff/uc-tracker.csv); this overview does not imply all modules are finished.

The browser calls the real `/api` HTTP application through the local Vite proxy in development. Session cookies, CSRF protection, permission guards, strict DTO validation and the shared error envelope remain backend responsibilities. Frontend permission-aware navigation does not replace API authorization. Private employee product drafts use `/api/staff/products`; public catalog routes expose eligible ACTIVE products only.

One React Router data-router root retains the existing nested route/layout tree. POS uses a navigation blocker and a native modal to save, explicitly discard or retain unsaved drafts before links/history/local draft changes; hard navigation has a separate beforeunload warning. Saving reuses the existing UC21 version/idempotency API before account logout. Storefront customer logout returns home; staff and limited sessions return to login. These UI controls grant no backend authority. See [draft/exit evidence](docs/testing/pos-draft-exit.md).

Domain services use parameterized SQL with `pg`. TransactionService provides one PoolClient per atomic domain operation; source locks, optimistic source versions, operation-key serialization and immutable audit/ledger records protect write consistency. Modules call owner services when crossing table ownership: product technical authoring calls SpecificationsService and ProductApprovalRequestsService on the same client, not independent transactions.

UC26 writes technical DRAFTs and image-reference metadata. New-SKU submission freezes the technical/image/price/date/warranty proposal for UC55/Owner and transitions the source to PENDING_APPROVAL. Submission itself does not apply price/policy, receive stock or publish the SKU. PricingModule independently decides activation and ACTIVE-SKU PRICE_ONLY proposals, schedules history and applies at/after due time with immutable source/decision proofs. PRICE_ONLY keeps sales ACTIVE and changes only price/version; current policies/defaults and old orders stay intact. New checkout items snapshot the locked current policy version and the opaque quote hash binds it. The opt-in worker and Owner due-action share product/request/history locks. New warranty-policy proposals in activation packages are published only by independent Owner approval through WarrantyPoliciesModule; ACTIVE warranty-only proposals are implemented; standalone policy administration remains pending. See [activation policy](docs/requirements/product-activation-policy.md), [repricing](docs/requirements/active-sku-repricing.md) and [worker architecture](docs/architecture/pricing-worker.md).

Purchase approvals share monthly budget locking; receiving/QC preserves the original approved commitment. QC-accepted stock alone enters sellable accessory valuation. Accountant-confirmed receipt liability and separate supplier installments share source/debt locks while preserving history. These flows are described in `docs/requirements` and their API/testing documents.

Mutation tests use the guarded local `ecobike_test_codex_*` database, never development `ecobike_db`. Build backend before tests; serialize suites that temporarily configure the same budget settings. Chrome tests cover real browser → API → PostgreSQL flows. Deployment preparation is documented in [deployment architecture](docs/architecture/deployment.md); no production deployment is implied.

Public catalogue wraps its existing SQL page function with a read-only projection: original numeric prices remain, exact decimal strings are added before JSON parsing and reference:-marked private image metadata is excluded from public asset fields. Detail and storefront home/list render those exact strings. The baseline function/schema and private metadata are unchanged; actual publication/upload validation is still pending. See [compatibility evidence](docs/architecture/catalog-price-precision-gap.md).

ACTIVE WARRANTY_ONLY uses PRODUCT_WARRANTY_CHANGE with approved-request/decision/applied audits as its schedule, not a price-history row. Shared product/request locks prevent cross-type overlap and serialize current-policy assignment with checkout. WarrantyPoliciesModule can publish a new proposed version during independent approval; ProductDraftsService assigns only warranty/component defaults and source version when due. Applied audit is durable and replayable; old orders/customer warranties and current selling price remain intact. See docs/requirements/active-warranty-changes.md.

UC55 unapproved recovery uses the existing ProductDraftsService snapshot/lock and approvals owner finalization on one transaction/client. Read-only diagnostics expose only current allowlisted SKU context; original unproven payload remains undisclosed. Rejecting SUBMITTED does not approve its proof or publish price/policy. Conditional draft release protects every other pending/approved-unapplied record and unresolved price history; ACTIVE sources remain unchanged. Original request/audit evidence and replay results are retained. Approved-schedule cancellation and missing-source reconciliation remain outside this implemented slice. See docs/requirements/pricing-unapproved-recovery.md.

StockCountsModule owns stock_counts/items and immutable operation proofs. InventoryCountSnapshotService owns single-statement physical/counter reads and numeric inventory SHARE-lock validation; it does not lock serial rows after inventory, avoiding UC28 lock inversion. ApprovalsModule owns STOCK_COUNT/OWNER request creation on the caller PoolClient. Canonical key ordering makes jsonb round-trip proof comparisons reliable; historical frames come from original snapshot evidence. Draft/submission never mutate inventory, serials, cost or ledger. See docs/requirements/stock-counts-business-rules.md.

UC30 Owner composition stays in StockCountsModule: actual Owner/FULL-session protected review/decision routes call inventory snapshot and approvals finalization owners on one client. Standalone authenticated self-capability endpoint drives navigation without changing auth/me or grants. Original snapshot/CREATE/SUBMIT/current rows and request payload must agree; final review verifies immutable decision audit. Header -> request -> inventory SHARE validation avoids serial lock inversion. Decision audit failure rolls header/request back; cached replay revalidates actual active Owner. Approval does not invoke inventory adjustment. See docs/api/stock-counts.md.


## Stock-count application ownership

UC30 immutable snapshot/classification/source-QC evidence and count-bound Accountant cost confirmation feed independent Owner approve/apply. Inventory owns physical/mean/serial changes and ledger on the caller PoolClient; approval, stock, notification and audit commit together. LOST recovery preserves original identity into count-source QC, isolated from original receipt QC. Native bigint lock/proof ordering and shared read-only product locks coordinate UC14/UC28 and ledger foreign keys. See [application design](docs/architecture/stock-count-application.md), [vehicle/BR19 trace](docs/architecture/vehicle-stock-count-state.md) and [actual verification](docs/testing/stock-count-application.md). Full UC/workflow acceptance remains separate from implemented segment gates.

## Internal inventory report projection

ReportingModule exposes effective-UC53 guarded GETs over inventory/products/movements/serials, without owning or changing their records. One REPEATABLE READ READ ONLY transaction spans counts, current stock, period aggregates and detail pages. A materialized product-ID page bounds expensive ledger aggregation to20 SKUs, using existing product movement indexes; native bigint ordering precedes pagination. Explicit Vietnam date boundaries are timezone-independent. Public caches, costs and operation keys are excluded. All-time ledger/physical serial quantity diagnostics never repair missing source data. The lazy Management screen uses URL filters/pages and responsive, keyboard-focusable tables; see docs/api/inventory-report.md.

## Shared financial read snapshot

UC44 composes the internal UC52 reader on one caller PoolClient/read-only repeatable snapshot; no nested revenue transaction. Checked baseline view/source logic is shared, while Controller permission and explicit response projection keep Manager UC52 free of COGS/profit. Costs read immutable line totals/return snapshots and reject missing data before aggregation. Posted ledger stays separate from revenue and expenses; current debts are whole-store CURRENT_BALANCE/asOf, not historical period balances. Expense confirmation/schedules/month closure are implemented and tested on the existing isolated60-table database. A57-table environment returns STORAGE_REVIEW_REQUIRED and unavailable expense/operating results; the additive migration still requires Technical Lead approval before development/production application. See docs/api/expenses.md, docs/api/finance-report.md and docs/architecture/expense-storage-proposal.md. No DDL is run by report reads or this checkpoint.

## Financial export boundary (UC45)

UC45 requires both UC44 read scope and UC45 export permission. It captures the
existing finance projection on one read-only repeatable snapshot, with bounded
all-page queries, then renders actual XLSX/PDF from explicit authorized fields
after releasing the database client. No persistent file, new table or browser
renderer is needed. Exact money/IDs are text in Excel; Noto Sans is embedded in
PDF. Current debts retain their whole-store/current-time basis; unavailable
expenses/operating profit remain marked unavailable when reviewed expense storage is absent. Shared revenue aggregates
order items once by order before joining, avoiding repeated per-order scans
without changing original price/discount/return/cost definitions. See
docs/api/report-export.md. Isolated60-table expense/export tests do not imply approval to migrate the development/production database.

## Employee profile ownership (UC46)

EmployeesModule owns employee code/department/working-status writes and matching
immutable audit records. It reads linked accounts but cannot mutate users,
credentials, roles or sessions. Revision is derived from current profile and
latest UC46 audit marker without schema changes. Caller-client SessionService
permission validation composes auth-owned session lookup and RBAC reads in the
same transaction; write locks follow operation key -> shared RBAC graph -> sorted
users -> sorted employees. Future role-graph writes use the matching exclusive
ecobike:rbac-graph key. Offboarding account locks stay in UC62, not a profile side
effect. See docs/api/employees.md and docs/workflows/wf16-employees-access.md.

## Account status ownership (UC62)

UC60 creation composes users-owned identity insertion, employees-owned profile
provisioning/revision audit, auth-owned temporary credentials and notifications-
owned encrypted invitation on one caller transaction. Shared RBAC graph and
active-Admin invariant locks precede identity registry and actor locks. No
credential is returned or logged in audit packages. Role revision binds current
graph generation; privileged direct creation fails closed and uses a separate frozen
Owner approval workflow. The approvals owner persists STAFF_ACCOUNT_CREATE
headers; Users composes private original-proof review, independent Owner decision
and Admin activation through account/profile/auth/outbox owners. Role-only Owner
authority is scoped to decisions without changing RBAC grants. Qualified-source
superseding preserves immutable headers and prevents revival of prior intent. See docs/api/staff-onboarding.md.

UsersModule owns status transitions and immutable decision audits; auth owns
session revocation on the same caller client. Actual concrete Admin/FULL/UC62
revalidation follows operation/shared graph/global Admin-account/sorted user
locks. The baseline has no account version column: revision binds safe current
identity/role/status plus the latest native-ID-ordered decision marker. Independent
Admin membership mutations in UC60/61 share this invariant lock order.
Revocation uses actual execution time so a concurrent login created after BEGIN
cannot violate the preserved revoked_at>=created_at constraint. Unlock creates
no sessions and changes no employee/credential/role fields. See docs/api/account-status.md.

## Audit read boundary (UC64)

AuditModule reads one repeatable-read/read-only snapshot for authorization,
count and paginated metadata. Auth owns session/effective-permission proof;
UsersService provides actual concrete Admin proof on that same client. The
reader does not select arbitrary before/after JSON or actor names. A reviewed
finite public action/entity catalogue keeps accidental secrets in legacy
metadata out of responses, while retaining redacted row IDs/time/actor/target.
Filtering is exact and parameterized; order uses native audit time/ID columns.
This preserves57-table history and prevents an audit privilege from bypassing
financial-read permission. See docs/api/audit-reader.md.

### UC61 configuration review boundary

RbacReviewService composes auth same-client live permission checks and the users-owned concrete Admin proof inside a single repeatable-read/read-only transaction. It reads only roles/permissions/role_inheritance/role_permissions and derives finite transitive grant-source closure and cycle diagnostics. Runtime RbacService is unchanged. No reader-side user/session/audit mutation or configuration repair occurs; graph writes retain the exclusive shared graph contract and independent approved intent.

### UC61 approved graph writes

RbacChangeService coordinates immutable approval-owned RBAC_CHANGE packages, independently granted actual Owner decisions and Admin application. One exclusive graph/user-lock transaction checks original proof/source/version, replaces approved graph sets and calls auth-owned affected-session revocation before applied/operation audits. Graph review and runtime permission reads remain unchanged in semantics; canonical package hashing accounts for JSONB key order. Baseline57 is unchanged and Owner bootstrap is an explicit prerequisite, never startup mutation.
