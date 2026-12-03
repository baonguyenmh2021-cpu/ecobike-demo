# UC55 verification

All fixture writes use localhost `ecobike_test_codex_nguyen_finance_20261202` after host/name/current_database guards. No reseed, schema, constraint, role grant or ecobike_db write. Both background workers are disabled for ordinary tests. Preserve immutable approval/audit/history fixtures.

Backend `pricing.integration.test.cjs` has seven scenarios:

1. Independent Owner approval freezes a scheduled history, leaves SKU/price/warranty unapplied before due, refuses early/wrong-version application and applies once across concurrent retry keys. Public SKU visibility changes only after activation, motor/product policy months match, history columns except applied_at stay identical, and no inventory appears.
2. Rejection returns a draft to warehouse editing and a new submitted request; the old final request remains identical and is never overwritten.
3. Owner scope, CSRF, version, independent actor, expiry, explicit image review, strict bodies and audit/source/package integrity. Corrupted source/request fixtures refuse rather than being repaired silently.
4. Competing approve/reject operations produce one final decision. Due scanning refuses changed source yet applies a healthy package.
5. Decision audit failure rolls back schedule/request/source. Both applied-audit and outer operation-audit failures roll back product, electric warranty specs and history; the same key may retry successfully.
6. Inactive-brand approval refuses while rejection remains possible; an APPROVED marker/history without the immutable Owner decision audit cannot activate a SKU.
7. BICYCLE/ACCESSORY retain the approved policy/base months but never acquire battery/motor component fields or an electric spec record. This guard was added in final domain review after the broad gate; final affected evidence is recorded separately.

Two pure worker tests cover explicit opt-in, waiting for in-flight work on shutdown, and progressing past twenty invalid schedules before wrapping to retry. Initial five PostgreSQL scenarios **5/5 PASS** (52289ms); extended six +two unit gate **8/8 PASS** (57281ms). Final broad/post-integration results are recorded in the latest handoff.

Final full project build PASS. Sequential backend/PostgreSQL regression **164/164 PASS**, zero failures/skips/cancellations (701114ms), including final submission-proof checks on detail reads and Owner decisions. The schema still has57 public tables. Backend regression completed before browser writes started; no shared-fixture overlap is counted as a passing gate.

Final domain review added component-default filtering and the seventh PostgreSQL case: battery months must stay NULL for BICYCLE/ACCESSORY, with no motor/electric spec record created. After that correction, full build PASS and UC55/worker/UC26/public-catalog **16/16 PASS** (99653ms), no failures/skips. This affected gate follows the164-case broad run; it is not a claim that the newly expanded165-case suite was all rerun. No backend changes followed this final affected gate.

Chrome `pricing.spec.ts` uses real UC26 APIs to author complete reference-image proposals, then Owner UI to approve, wait for actual DB-clock due time, apply, reload and inspect persisted public price/policy with a single applied audit. Another package is rejected via UI, warehouse corrects/resubmits through real APIs and the old decision remains unchanged. No clock/schema/audit rewrite is used to make a future schedule due. Initial affected Chrome **1/1 PASS** (28.7s; 36.0s runner).

The second browser case captures a stale UI after another session's real approval, asserts a409 and retained reason, then reloads the approved schedule without overwriting it. Only that one planned UI conflict is allowed. Five widths390/768/1024/1440/1920 check overflow; screenshot paths include pricing-proposal/scheduled/active/rejected/error at390/1440. Actual initial proposal390 and active1440 were inspected; link affordance and brand context were improved after review. Final observations/gates are recorded separately.

Final combined Chrome **14/14 PASS** (3.1 minutes): UC55's two workflow/error cases plus existing draft/procurement/budget/manual-send/receipt/shipping/debt/supplier regression. Actual final screenshots inspected include error390 with retained reason, unapplied schedule1440, ACTIVE390 and REJECTED1440. There are no unexpected page/console/network failures; the stale case permits exactly one intended decision409. Prices retain cents and proposal/actual source states remain distinct.

A third browser case checks populated Owner lists, keyboard focus to row actions inside the phone's horizontal table scroll, and an honest empty later page at all five widths. Initial extra gate1/1 (5.6s) passed. Screenshot review found an unstyled filter button and split money/status text; the list now reuses scoped management form styling and keeps numeric amounts/statuses unbroken. Final frontend build and list gate **1/1 PASS** (4.7s;8.4s runner). Actual final list1440, action-focused phone390 and empty390 screenshots were inspected. It performs read-only domain inspection and no financial/source fixture writes.

After the component-default correction, final Chrome UC55 **3/3 PASS** (37.8s runner), including an actual DB assertion that the UI-activated accessory has NULL battery_warranty_months. Original90-second timeouts/assertions remain; no backend changes followed the16-case final affected gate. Final phone table/action screenshot was re-inspected with unbroken monetary/status text.

After fast-forward integration, UC55/worker/UC26/public-catalog **16/16 PASS** (85449ms), no failures/skips. Feature source/history retained and both agent-started test servers stopped; no development DB, schema/role change or immutable-history cleanup was used.

ACTIVE-SKU PRICE_ONLY repricing and old-checkout snapshot regression are now implemented; see [repricing evidence](repricing.md). Remaining acceptance: standalone/ACTIVE warranty-only changes, broader source-change/rejection recovery, actual image storage/content verification, remaining units/components/accessibility and complete UC55/WF06 acceptance. Approval/image-review declarations in automated tests are test fixtures, not a claim that external sample images were downloaded or verified. Applying an SKU policy is not customer warranty registration; no payment or deployment success is implied.

New warranty version proposals within activation packages are now implemented; see [policy proposal lifecycle](../requirements/warranty-policy-proposals.md) and [test evidence](../testing/warranty-policy-proposals.md). PRICE_ONLY remains unchanged and cannot author a policy.
