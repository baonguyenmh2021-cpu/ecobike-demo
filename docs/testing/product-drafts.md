# UC26 verification evidence

All writes use localhost `ecobike_test_codex_nguyen_finance_20261202` after environment-name, host and current_database assertions. No reseed, schema/role changes or development database writes. Keep fixture history and immutable audit.

`backend/test/product-drafts.integration.test.cjs` covers six PostgreSQL/HTTP cases:

1. ACCESSORY/BICYCLE/E_BICYCLE/E_MOTORBIKE classification and private DRAFT state; version, required zero price placeholder, no applied warranty/stock/history/request; public lookup by the actual SKU refuses; frozen idempotent replay and changed-body conflict.
2. Session/RBAC/CSRF/key, strict top-level and nested mass assignment, positive technical dimensions, type/category checks, duplicate SKU and malformed/repeated filters.
3. Technical editing with optimistic version/status/source-reference protection; price/warranty retention; motor warranty remains after electric spec updates and prevents removal through reclassification.
4. HTTPS/no-userinfo image metadata, product scope, first/new primary selection, unlink and primary recovery, order/limit20 and replay. URLs are never downloaded and no upload/storage delivery is claimed.
5. Concurrent same-key creation, competing edits and same-key submissions; incomplete source/past timestamp/false attestation/malformed price rejection; frozen UC55/OWNER package and request/version; pending SKU cannot edit/publish/apply warranty or price.
6. Injected audit failure after mutations rolls back create/spec update/image/submission, source versions and proposal. Same key can retry successfully after failure.

Initial targeted gate: **6/6 PASS**, zero skips/failures, 40619ms. Full build passed; UC26 pages are lazy loaded, main chunk ~493kB rather than raising Vite's warning limit. Final gates are recorded in the newest handoff checkpoint.

First broad attempt was invalidated by overlapping backend regression and browser suites sharing global budget/inventory fixtures: backend **145/148 PASS, 3 failures**, Chrome **10/11 PASS, 1 failure**. The supplier-send browser invariant observed the used budget change from253167.50 to40253167.50; a backend approval invariant observed unrelated inventory changes, another approval returned409, and the receipt-debt test process failed without individual results. Do not count this as a passing gate or assume a precise root cause for the process failure. Failed logs remain locally in ignored `uc26-regression-first-shared-settings-failure.log` and `uc26-browser-first-shared-settings-failure.log`. Recovery serializes whole suites; it does not change assertions, constraints, permissions or timeouts.

Sequential rerun: **156/156 backend/PostgreSQL PASS**, zero failures/skips/cancellations (523406ms). This includes two specification unit groups. Final review then tightened nested specs to object-or-null (reject arrays) and added a read-only submitted price/date/policy summary; the final build and affected tests after these changes are recorded in the checkpoint separately.

After those final changes: full project build PASS and affected UC26/specification/public-catalog/UC31 PostgreSQL/HTTP **12/12 PASS** (32245ms), no failures/skips. This explicitly includes array/string spec rejection, nonexistent policy and invalid calendar timestamp refusal, and the persisted submitted summary. No backend changes followed this gate.

`frontend/test/e2e/product-drafts.spec.ts` uses installed Chrome, real API and this same PostgreSQL database. First case creates a bicycle/spec draft through UI, edits technical data, records two external image references, removes the primary, reloads the retained primary, proposes future price/existing policy and submits via keyboard. It asserts persisted source/request authority/version/package and public SKU 404 with unchanged price/warranty. Initial run **1/1 PASS** (18.7s, 22.7s runner).

Second case checks duplicate and stale edit errors preserve entered fields, explicit reload recovers the concurrent saved version, and literal empty filtering shows an honest empty state. Only the two intended write409s are allowed. Neither case mocks successful API/data or disables security. Monitor page/console/request/HTTP errors. Expected public404 uses the separate API request context and is explicitly asserted.

Viewport overflow and screenshots: 390/768/1024/1440/1920; create, proposal, submitted and error screenshots at390/1440. Initial actual screenshot review found oversized browser-blue checkboxes and an overly large long-SKU heading; corrected with scoped sizing/brand accent/left alignment and responsive title size. Final observed screenshots and gate counts belong in the handoff/visual checklist after rerun.

Final combined Chrome **12/12 PASS** (1.4 minutes), including UC26's two cases plus procurement/budget/manual-send/shipping/receipt/debt/supplier regression. After screenshot review, the submitted summary reused exact string-based VND grouping and displays an explicitly labelled Vietnam-local timestamp instead of raw UTC. Final frontend build PASS; affected Chrome **2/2 PASS** (11.9s +6.0s; 21.2s runner), unchanged 90-second test timeouts and assertions strengthened for the saved formatted price. Actual final submitted screenshots at390/1440 were inspected; earlier create390, proposal390/1440, submitted1440 and error390 were also viewed. No unexpected page/console/network errors; only the two planned conflict responses in the recovery case.

After fast-forward integration: UC26/specifications/public-catalog/UC31 **12/12 PASS** (46811ms), zero failures/skips. Agent-started test servers stopped. Source code and original feature branch are retained; no reset/reseed/history cleanup was used.

The UC55 new-SKU continuation and separate ACTIVE-SKU price-only proposals are now implemented; see [pricing](pricing.md) and [repricing](repricing.md) evidence. Acceptance still pending includes standalone/ACTIVE warranty-only changes, actual media upload/content validation, remaining unit/component coverage, exhaustive accessibility and full workflow acceptance. The two pure specification unit groups cover the technical classification matrix and zero/control-character rejection, not every UC26 service branch. UC26 is IN_PROGRESS, not VERIFIED. See [business policy](../requirements/product-activation-policy.md).

New warranty version proposals within activation packages are now implemented; see [policy proposal lifecycle](../requirements/warranty-policy-proposals.md) and [test evidence](../testing/warranty-policy-proposals.md). PRICE_ONLY remains unchanged and cannot author a policy.
