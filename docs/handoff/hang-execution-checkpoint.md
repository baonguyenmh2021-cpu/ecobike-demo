# Hằng execution checkpoint — 2 December 2026

## Branch and scope

- Worktree: `D:/WEB/ecobike-demo/.worktrees/hang-reconciliation`.
- Branch: `codex/hang/39-payment-reconciliation`.
- Parent: `origin/codex/nguyen/22-internal-invoices`, SHA `c8b3b60`.
- Intended first draft PR target: `codex/nguyen/22-internal-invoices`.
- Session scope: UC09, UC12, UC15, UC17, UC18, UC19, UC23, UC24, UC25, UC33, UC34, UC35, UC36, UC37, UC38, UC39, UC40, UC41, UC42, UC43, UC44, UC45, UC46, UC48, UC49, UC51, UC52, UC53, UC54, UC56, UC57, UC59.
- No historical implementation or testing is attributed to this session.

## Recovery completed

- Fetched origin and verified the requested parent SHA.
- Created an independent worktree; original workspace remains on `main`.
- Read the supplied master prompt, parallel-agent brief, UC12/42/22 API contracts, latest handoff, relevant tracker entries and financial baseline tables/constraints.
- Read UC39 requirements and WF12 from the locally available Word report `D:/WEB/Bao_cao_EcoBike_4_thanh_vien_16_Workflow.docx` without modifying it.
- The HTML collection under `D:/WEB/EcoBike_64_Use_Case_HTML` explicitly identifies itself as an offline simulation. It is not implementation or acceptance evidence.

## UC39 findings for continuation

- Own `payment_reconciliations`; do not update source payments/refunds.
- Exactly one `payment_id` XOR `refund_id`; baseline CHECK already enforces this.
- Baseline unique indexes cover `(gateway, period_date, payment_id)` and `(gateway, period_date, refund_id)` for their respective source.
- Validate period, gateway, external reference, expected/source amount, statement amount and fee. Persist MATCHED or MISMATCH with an audit, preserving original documents.
- The Word report describes adding or updating reconciliation by source and period. Exact fee comparison and period policy must be reconciled with the required original Business Rules before implementation.
- Next independent queue after UC39: UC43 source-linked cash ledger; UC40/41 debt and supplier settlement. Preserve UC12/42 contracts.

## Unresolved prerequisites

- Required `docs/context/BACKEND_PLAN.md` and original context/Business Rules files are absent from this worktree and from the stated fallback `D:/TKWeb/EcoBike Manager/docs/context`; that fallback directory does not exist on this machine.
- Searches in project directories, Documents, Downloads and Desktop found no BACKEND_PLAN or original context files. The user's reply `đúng` did not provide a replacement path or explicitly waive the required document review.
- Node/npm are not available on PATH or in the standard Program Files Node installation location. No dependency installation, build or test was run.
- PostgreSQL 18 tools are installed; `pg_isready` reports local port 5432 accepting connections. Authentication and a dedicated test database have not been established. No fixture writes, migration, seed or development database mutation occurred.

## Evidence and status

- UC39 backend, frontend, integration test, browser E2E, API note and testing note are implemented in this branch.
- This review worktree has Node.js 24.15.0 and npm 11.12.1 available. `npm.cmd ci` completed and production backend/frontend builds pass.
- PostgreSQL is accepting connections, but no password or dedicated `ecobike_test_codex_hang_*` database is available in this session. No fixture writes, schema/seed operation, integration test or browser E2E was run here.
- The prior version of this checkpoint claimed an isolated database, 102/102 backend tests and 1/1 browser test while `docs/testing/reconciliation.md` said those tests had not run. Those claims are removed until reproducible command output is attached to the branch.
- The original context folder remains unavailable on this machine. Implementation follows the available parallel-agent brief, schema constraints, published payment/refund contracts and local UC39/WF12 evidence.
- UC39 remains `IN_PROGRESS` and unverified pending isolated PostgreSQL integration, browser E2E and complete WF12 acceptance. A draft PR will target `codex/nguyen/22-internal-invoices` after the test evidence is independently attached.
