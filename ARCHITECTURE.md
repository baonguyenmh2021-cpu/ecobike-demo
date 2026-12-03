# EcoBike architecture

The repository uses npm workspaces: NestJS/TypeScript in `backend`, React/TypeScript/Vite in `frontend`, and PostgreSQL with the original 57-table baseline. Actual implementation and acceptance are tracked in [full-stack progress](docs/handoff/fullstack-progress.md) and [64-UC tracker](docs/handoff/uc-tracker.csv); this overview does not imply all modules are finished.

The browser calls the real `/api` HTTP application through the local Vite proxy in development. Session cookies, CSRF protection, permission guards, strict DTO validation and the shared error envelope remain backend responsibilities. Frontend permission-aware navigation does not replace API authorization. Private employee product drafts use `/api/staff/products`; public catalog routes expose eligible ACTIVE products only.

Domain services use parameterized SQL with `pg`. TransactionService provides one PoolClient per atomic domain operation; source locks, optimistic source versions, operation-key serialization and immutable audit/ledger records protect write consistency. Modules call owner services when crossing table ownership: product technical authoring calls SpecificationsService and ProductApprovalRequestsService on the same client, not independent transactions.

UC26 writes technical DRAFTs and image-reference metadata. Submission freezes the technical/image/price/date/warranty proposal for UC55/Owner and transitions the source to PENDING_APPROVAL. It does not write price history, activate a warranty, receive stock or publish the SKU. Independent Owner decisions and scheduled price application remain separate pending UC55 work. See [activation policy](docs/requirements/product-activation-policy.md).

Purchase approvals share monthly budget locking; receiving/QC preserves the original approved commitment. QC-accepted stock alone enters sellable accessory valuation. Accountant-confirmed receipt liability and separate supplier installments share source/debt locks while preserving history. These flows are described in `docs/requirements` and their API/testing documents.

Mutation tests use the guarded local `ecobike_test_codex_*` database, never development `ecobike_db`. Build backend before tests; serialize suites that temporarily configure the same budget settings. Chrome tests cover real browser → API → PostgreSQL flows. Deployment preparation is documented in [deployment architecture](docs/architecture/deployment.md); no production deployment is implied.
