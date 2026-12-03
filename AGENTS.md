# EcoBike working instructions

## Recover context

- Read the latest checkpoint in `docs/handoff/fullstack-progress.md` and the relevant row of `docs/handoff/uc-tracker.csv` before continuing. Historical checkpoints describe earlier states; use the newest evidence.
- Canonical integration branch: `codex/fullstack-integration`. Work on business-scoped `codex/nguyen/*` branches from the latest integration. The user currently asks one agent to finish the project; do not assume other members are actively implementing their historical module assignments.
- Original requirements, API/UI reference, SQL schema/seed and BACKEND_PLAN are under `docs/context/`. These may be untracked local user files. Do not stage them or unrelated local deletions automatically. Inspect Git status before changing branches or staging.
- UC27 policy decided by the user: only QC-accepted accessories enter moving-average sellable cost; rejected/pending stock stays physically present and quarantined. See `docs/requirements/receipt-qc-business-rules.md`. Monthly purchase budget policy is in `docs/requirements/purchase-budget-business-rules.md`.
- Supplier liability policy decided by the user: accountant explicitly confirms document evidence; one GOODS_RECEIPT supplier debt equals QC-accepted value. Additional accepted QC requires a new reconciliation increasing that same debt, preserving payments. QC never auto-posts debt/cash. See `docs/requirements/supplier-receipt-debt-policy.md`. Payment and confirmation share PO → receipt → debt locks; legacy whole-PO obligations block overlapping receipt liabilities.
- UC47 owns supplier writes. Baseline has only code/name/status; revision comes from current fields + latest UC47 audit marker, not a new column. Deactivate instead of delete and preserve PO/debt/transport history; no cascade financial correction or invented supplier contacts. See `docs/api/suppliers.md`.
- UC26 activation packages route exclusively to Owner/UC55 (user decision). Warehouse only drafts/submits frozen technical, image-reference, proposed-price/effective-date and warranty-policy data; it cannot activate or apply price/warranty. See `docs/requirements/product-activation-policy.md`.

## Database and domain safety

- Never migrate, reseed, truncate, drop or run mutation tests against development `ecobike_db`. Keep the baseline 57 tables, constraints and immutable history. Schema changes require Technical Lead approval.
- Tests must assert local host, a name matching `ecobike_test_codex_*`, and `SELECT current_database()` before fixture writes. The existing isolated database for this workspace is `ecobike_test_codex_nguyen_finance_20261202`; do not reseed it. Private connection settings live in ignored `backend/.env`; never print or commit them.
- All domain changes and their audit/ledger writes share one PoolClient/transaction. Respect table ownership through owner services, revalidate DB state and permission, handle CSRF, stale versions, idempotency and concurrency. Do not disable protections or delete immutable audit/financial history to clean fixtures.
- Receiving and QC do not spend the PO budget again. Preserve approved_at and the original commitment. Never fabricate supplier delivery, customer reviews, payment success, financial closure or warranty activation.

## Verification and delivery

- Run `npm.cmd run build`. Backend tests use compiled `backend/dist`; never rebuild the backend while its tests are running. Use Node `--test --test-concurrency=1` against the guarded test DB for regression. Keep the inventory alert worker disabled during tests unless its specific test enables it.
- Browser tests use `frontend/playwright.config.ts`, installed Chrome, real API and isolated PostgreSQL. Set `ECOBIKE_E2E_BASE_URL` and the Vite proxy/backend ports explicitly. Observe generated screenshots before claiming visual QA; check 390/768/1024/1440/1920 widths, keyboard, states and console/network errors. Stop only test servers started by the agent.
- Serialize backend regression and browser suites that change shared settings such as purchase budgets on this test DB; row locks protect operations, not one suite's temporary configuration from another suite's fixtures.
- Do not count builds or HTTP 200 alone as acceptance. Keep tracker states and blockers honest; full UC/16-workflow acceptance is required before VERIFIED. Preserve failed-run evidence and fix causes without weakening assertions, skipping tests or bypassing security.
- User authorizes normal feature commits, pushes and integration without asking repeatedly. Review diff and secrets, stage explicit paths, use Conventional Commits, push the feature branch, integrate safely, test again and push integration. No reset --hard, git clean, force push, branch deletion, overwriting teammates or merge into main. Main approval belongs to the Technical Lead.
- Update handoff and tracker with the actual code SHA, GitHub link, tests, remaining work and point of continuation. Do not promise background execution after the session ends or claim production deployment without evidence/approval.
