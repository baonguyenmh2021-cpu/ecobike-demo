# EcoBike parallel Full Stack assignments — 2 December 2026

> Historical assignment. The user subsequently assigned all remaining implementation to the Nguyên session. Current development and review take place on `codex/fullstack-integration`; My/Hằng ownership and branch queues below are retained as historical context. PostgreSQL setup and evidence requirements still apply. See `finance-review-checkpoint.md` for the latest finance work.

This assignment supersedes historical owner labels in `uc-tracker.csv` for work beginning after commit `5e2efd9`. Historical commits and PRs retain their actual authors. My and Hằng implement their assigned UCs end to end, including frontend. Nguyên implements UC22 only and supervises cross-branch integration. The three sets below partition UC01–UC64 exactly once.

| Agent | UC IDs | Count |
|---|---|---:|
| My | 01, 02, 03, 04, 05, 06, 07, 08, 10, 11, 13, 14, 16, 20, 21, 26, 27, 28, 29, 30, 31, 32, 47, 50, 55, 58, 60, 61, 62, 63, 64 | 31 |
| Hằng | 09, 12, 15, 17, 18, 19, 23, 24, 25, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 48, 49, 51, 52, 53, 54, 56, 57, 59 | 32 |
| Nguyên | 22 | 1 |

## Shared execution contract

Send each agent the original full EcoBike master prompt, including the continuation of sections 14–24, and that agent's assignment below. Other Codex sessions do not inherit this conversation. Read `AGENTS.md`, `docs/context/BACKEND_PLAN.md`, the relevant UC and Business Rules, `docs/handoff/uc-tracker.csv`, and the most recent handoff checkpoint. The `docs/context/` directory is local untracked data in the current workspace; read it from the original workspace if the worktree lacks it, and never stage it accidentally.

Each agent must continue across all assigned UCs. A UC is a vertical slice: real Backend, Frontend, baseline PostgreSQL, integration/security tests, and browser E2E. After each batch: build, test, fix, run regression, inspect Chrome screenshots at 390/768/1024/1440/1920px, review diff and secrets, commit, push, open draft PR, update its tracker row and per-UC API/testing notes, then start the next batch. Do not claim visual QA without viewing screenshots or VERIFIED without full acceptance evidence. If a dependency blocks one UC, work on an independent assigned UC. Near a session limit, push a truthful checkpoint and stop without promising background work.

### PostgreSQL gate for every new batch

A running PostgreSQL process is not test evidence. Follow `docs/testing/parallel-postgres-setup.md` for the verified Windows PowerShell setup and hidden local password entry. Before fixture writes, verify `DB_HOST` is local, `DB_NAME` matches the agent's `ecobike_test_codex_*` namespace, and `SELECT current_database()` returns that exact name. Load the approved baseline schema and seed into that isolated database only if the database is new; verify 57 public tables. Run `npm test` from `backend` with those test DB settings, then browser E2E against the frontend and backend connected to the same isolated database. The PR and handoff must record the test database name, the actual `current_database()` result, the exact test commands and PASS/failure counts, and whether browser assertions observed the expected database rows. If PostgreSQL was unavailable or a test was skipped, report it as BLOCKED/untested; do not claim a full-stack PASS. Never print a password or connection string in logs or PRs.

Use distinct worktrees, branches (`codex/my/`, `codex/hang/`, `codex/nguyen/`), local test databases (`ecobike_test_codex_my_*`, `ecobike_test_codex_hang_*`, `ecobike_test_codex_nguyen_*`) and server ports. Verify `current_database()` before fixture writes. Never mutate `ecobike_db`, modify the 57-table baseline without review, print credentials, force push, reset hard, clean, overwrite another branch, or merge to `main`. Commit as the actual agent/author. Start from the latest `origin/codex/nguyen/22-internal-invoices` and initially target that branch with draft PRs; after the supervisor publishes a new integrated base, use that base. Do not independently merge shared branches.

For later batches, branch from the latest supervisor-published integration base if it already contains the agent's previous work. Otherwise, stack a new branch on that agent's previous pushed branch and target the immediate parent branch with the draft PR. Never claim a PR is independent if its diff includes an earlier unmerged batch. Another agent must not base work on a peer's unreviewed branch. Each agent may continue coding while the supervisor reviews earlier PRs, but must keep the parent SHA and dependencies explicit in the handoff.

Shared files (`AppRouter.tsx`, `ManagementLayout.tsx`, `app.module.ts`, tracker) should receive minimal additive edits. Each PR lists shared files and API contracts. The supervisor reviews and integrates branches sequentially, resolves cross-branch conflicts, reruns regression, and updates the shared `fullstack-progress.md`. Agents write per-UC handoff notes and edit only their own tracker rows. The legacy frontend owner label Toàn in source material does not limit the new full-stack assignments above.

## My: 31 UCs

My owns identity/platform, storefront and order flow, catalog and stock, supplier/procurement and shipping, and purchase/price approvals. Existing IN_PROGRESS UCs remain in progress; preserve their code and finish actual gaps rather than replacing them.

1. **Platform:** UC01–08 and UC60–64. Complete login/logout/password/register/verification/recovery and user, RBAC, lock/reset/audit flows. Preserve existing session and CSRF contracts. Coordinate customer profile data with Hằng's UC09/24/46.
2. **Storefront and orders:** UC04/05, UC10/11/13/14/16/20/21. Finish real cart/checkout/tracking/cancel/history/online order and POS paths. UC21 requires draft ownership, price snapshot, captured money or approved debt, stock issue and handoff; do not complete a POS sale with missing payment/debt. Consume Hằng's UC12/42 payment contracts instead of rewriting them.
3. **Catalog, warehouse and supply:** UC26–32, UC47, UC55. Begin with UC32 outbound shipment to connect existing UC20/28; delivered does not imply COD paid. Then UC29/30 inventory, UC47 supplier → UC31 PO → UC27 receipt/QC, UC26 technical product data, UC55 base price/policy. Preserve existing UC28 serial and multi-line issue. Repairs' part use in Hằng's UC36 must call an agreed inventory contract.
4. **Purchase/price approvals:** UC50 and UC58 for PO thresholds, in coordination with UC31; UC55 owns base selling policy. Hằng owns UC23/48 promotion discounts and UC56 discount exceptions.

Suggested first branch: `codex/my/32-shipping`, base the latest `origin/codex/nguyen/22-internal-invoices`. After that, work in dependency order across the full queue. Do not stop after UC32. Do not edit UC22, payment/refund core, reconciliation/cash/debt, return/warranty/repair or reporting implementations.

## Hằng: 32 UCs

Hằng owns customers/service, payment/refund follow-ups, promotions, aftersales, finance and reporting. Existing IN_PROGRESS UCs remain in progress; preserve their code and finish actual gaps rather than replacing them.

1. **Financial source and controls:** UC12/42 follow-ups, UC39 reconciliation, UC43 cash ledger, UC40/41 debt and supplier payments. Start with UC39 using existing payment/refund data: exactly one payment XOR refund per reconciliation, period/gateway/reference/amount/fee validation, MATCHED or MISMATCH without changing the source. UC43 must show source-linked cash entries, not create duplicate money. UC12/42 changes require compatibility with their published contracts.
2. **Customer and service:** finish UC09/24 and implement UC19/49 feedback plus UC46 employee profile management. My owns login/user/RBAC data; coordinate employee-to-user link rather than rewriting authentication.
3. **Promotions and approval:** UC23/48 policy and application; UC56 excessive discount approval. My owns base price UC55; do not change product list price as a promotion shortcut.
4. **After-sales:** UC15/25 returns; UC17/18/33/34 warranties; UC35/36/37 repairs; UC51/57 return/warranty approvals. Separate request, approval, QC, stock and refund transitions. Consume My's shipping/inventory contracts; do not change inventory quantities or mark refunds SUCCESS from a return request alone.
5. **Invoices and insight:** UC38 invoice management after Nguyên publishes UC22's issued-invoice contract; UC44/45/52/53/54/59 reports and dashboard. Derive revenue, cash, refunds, debt and COGS from real transactions with documented periods; avoid fake KPI/testimonial data.

Suggested first branch: `codex/hang/39-payment-reconciliation`, base the latest `origin/codex/nguyen/22-internal-invoices`. Continue all assigned UCs after UC39; if My's shipping blocks returns, progress finance, promotions or customer/service independently. Do not edit UC22 issuance, identity/RBAC core, order/POS core, inventory/procurement/shipping or base pricing implementations.

## Supervisor handoff

For every PR send the supervisor: UC IDs and business rules covered; branch/base/SHA/PR; exact build and test counts; database name; screenshots actually inspected; shared files/API contracts; blockers and unfinished acceptance criteria; next assigned batch. The supervisor will reconcile the shared tracker and integrate sequentially without merging to `main`.
