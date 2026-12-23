# Customer available-stock quantities —23 December2026

Scope: user-approved exact available-to-order quantities on home, listing/search and detail for guests and signed-in customers. [API contract](../api/products.md) defines fields, privacy and no-store behavior. No schema, view/function, threshold or domain write changes.

## Verification sources

| Layer | Source | Checks |
| --- | --- | --- |
| PostgreSQL / HTTP API | `backend/test/catalog-stock.integration.test.cjs` | Physical minus reserved minus quarantine; all protected stock unavailable; true zero distinct from missing inventory; tiers and eligibility; three-page list/search consistency; exact-price compatibility; no private counts/costs/storage/serials; no-store headers; inventory/version/cost unchanged after reads |
| Existing API regression | `products.integration.test.cjs`, `catalog-precision.integration.test.cjs`, `catalog-precision.unit.test.cjs`, `catalog-reference.integration.test.cjs` | Existing filters, pagination, invalid inputs, inactive visibility, exact money/promotion data and private image references remain protected; old blanket count-prohibition assertion replaced by the approved field's explicit integer/null contract |
| Components | `frontend/test/components/catalog-stock.test.tsx` | All three pages, vehicle/accessory units, count formatting, zero/unknown, no purchase action when unavailable, legacy server fallback and invalid values |
| Browser / live API | `frontend/test/e2e/catalog-stock.spec.ts` | Two separate Chrome contexts, actual customer login, identical guest/member payloads, real SQL fixtures, home/list/detail at390/768/1024/1440/1920, full-page Axe, page and SKU overflow, keyboard open, reload, no unexpected console/network errors and unchanged inventory |

Fixtures are explicitly **read-projection fixtures** in guarded local `ecobike_test_codex_nguyen_finance_20261202`; they do not claim receiving, serial/ledger, payment or full workflow acceptance. Every fixture stage checks the test environment/database. Four workers remain off. Development `ecobike_db` and Neon data are untouched. No existing inventory/audit/history is deleted or repaired.

Run the root build before compiled Backend tests, then serial Node tests with the guarded test DB environment. Run targeted components with `npm.cmd run test:components --workspace frontend -- catalog-stock.test.tsx catalog-precision.test.tsx` and `test:components:types`. Browser requires installed Chrome, explicit `ECOBIKE_E2E_BASE_URL` and `ECOBIKE_API_PROXY_TARGET`, real isolated Backend/PostgreSQL and a current frontend build. Never rebuild Backend while its Node tests run. Private connection settings belong in ignored environment files, not commands/output/source.

## Evidence and limits

Online rollout was subsequently verified at11:09UTC on23 December2026: Vercel exact source `ce5a37f`, deployment `dpl_BR4qSQh4iPyGSEjuc3Ze3w6BRzWq` READY/production; Render now returns the new quantity fields and `Cache-Control: no-store`. Real public Chrome home/list/detail ×five widths generated15 full-page Axe reports with zero violations, no page/SKU overflow or unexpected console/network errors. All requests were GET/HEAD; no cloud fixtures, orders or inventory writes. Actual `XE004` available quantity2 matched the customer label. Four original captures were opened/observed; two are published with hashes in [rollout evidence](../submission/catalog-stock-rollout-20261223.json). This closes the earlier old-Backend rollout blocker. The exact Render dashboard commit was not independently read; online signed-in customer acceptance remains distinct from the local two-context test.

![Live public quantity on mobile](assets/catalog-stock-online/list-390.png)

![Live public product detail](assets/catalog-stock-online/detail-1440.png)

Final targeted results: root build PASS; final CSS frontend rebuild PASS; Backend/API regression6/6 PASS; components14/14 PASS; full component and targeted E2E TypeScript PASS; final real Chrome scenario1/1 PASS (1.5m, case1.3m). All30 full-page Axe reports across2 contexts ×3 pages ×5 widths have zero violations; page/SKU overflow and zero-unexpected-console/network assertions pass. Fourteen final PNGs were generated and six representative final captures were opened/observed across all five widths. This is automated accessibility plus visual inspection, not formal screen-reader certification.

Three unchanged original captures and their hashes are published in [the evidence manifest](assets/catalog-stock/evidence.json). They show isolated projection fixtures, not live inventory or customer transactions:

![Available vehicle quantity on mobile detail](assets/catalog-stock/guest-detail-390.png)

![Stock states and wrapped SKU text at768px](assets/catalog-stock/guest-list-768.png)

![The same available quantity for a signed-in customer](assets/catalog-stock/member-detail-1440.png)

Build/API/component/type and final browser results are recorded in the newest [handoff](../handoff/fullstack-progress.md). Local raw logs use `logs/catalog-stock-*` and `logs/bank-transfer-catalog-stock-*-browser.log`; browser captures/manifests use `test-results/catalog-stock/`. The first run retained a zero-network-error assertion failure caused by navigating away before the member's `/auth/me` request settled; corrected the test to await the visible authenticated account slot on every navigation/reload, without suppressing errors. Its original trace/captures remain in `test-results/catalog-stock-first-failure/` and `catalog-stock-first-captures/`.

Initial screenshots also exposed long fixture SKUs overflowing narrow cards; CSS now wraps those strings and the final browser scenario asserts element overflow too. Counts use sentence case and a larger label size for readability. No source exception, assertion or Axe rule was disabled.

This targeted feature does not mark a UC or workflow VERIFIED. Previously recorded bank-reference HTML pattern and shipping keyboard-scroll issues from the end-to-delivery guide are separate open defects, not fixed or retested by this catalogue scope. Actual online deployment is separate from local build/browser evidence and must be verified explicitly.
