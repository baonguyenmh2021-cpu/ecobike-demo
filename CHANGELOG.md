# Changelog

## 23 December2026 - customer available-stock quantities

- Home, product list/search and detail now display the number customers can order, for both guests and signed-in customers. Counts reuse physical minus reserved minus quarantined stock; zero, low-stock and unknown inventory remain distinct. Detail explains checkout revalidation; stock labels are more readable and long SKUs wrap within cards.
- Public APIs add only available quantity and disable response storage. Internal inventory counts, costs and serials remain private; baseline schema, stock thresholds, checkout and inventory writes are unchanged. See [API contract](docs/api/products.md) and [targeted verification](docs/testing/catalog-stock.md). This implements the user's newly approved public quantity scope, not full UC04/UC05/WF01 acceptance.

## 23 December 2026 - fresh illustrated guest/account delivery walkthrough

- Rebuilt the walkthrough from initial product selection through both customer delivered views, using44 observed original screenshots from one fresh Chrome/API/isolated PostgreSQL run, two DELIVERY orders and distinct vehicle serials. Added a reproducible browser scenario, four-machine role assignment, exact buttons and presenter lines; previous guides remain historical references.
- Both test orders reached DELIVERED/PAID with matching payment/cash, issue ledger, holds, distinct frames, warranty links and private-view ownership assertions. Root build/strict new E2E types pass. Overall browser test remains FAIL: bank-reference HTML pattern emits two console errors; full-page Axe finds shipping-table keyboard scroll focus at768/1024px. Kept every assertion and failure trace, documented defects and did not change application code, schema, cloud data or claim real email/bank/carrier delivery.

## 23 December 2026 - two-customer delivery presentation script

- Extended the selected presentation scope to two fresh DELIVERY orders, guest email lookup versus account history, Accountant reconciliation, Sales confirmation, Warehouse serial/issue and manual handover/delivery updates, ending on both customer views. Added exact buttons/routes, four-machine assignment, a15-minute target and an A/B evidence sheet.
- Documentation only: five observed original Stage2 screenshots are explicitly reused for ORD4667, not presented as a new two-order vehicle delivery run. Prior19-image PICKUP/unpaid evidence is preserved and clearly separated. New end-to-end rehearsal/timing/real email/settlement/delivery remain NOT_RUN; application, deployments and UC/WF statuses unchanged.

## 23 December 2026 - two customer ordering demonstration

- Added the selected guest-versus-account ordering script with same-run Chrome screenshots, role-specific steps and presenter lines for a10–15 minute presentation. Three isolated browser contexts create two unpaid orders, verify the guest's order-specific email challenge, show the account's own history and let Sales inspect both. Scope ends before money/stock issue/delivery; local encrypted-outbox OTP is distinct from actual Gmail delivery.
- Added a guarded real-API/PostgreSQL browser scenario with financial/stock/ownership assertions and five-width Axe/overflow checks. The previous warranty/accountant demo proposal is clearly marked as historical; original stage documents remain unchanged.

## 23 December 2026 - quick presentation script

- Added a10–15 minute Vietnamese demo script for product discovery, checkout/QR, private order history, Accountant review and Sales intake; optional warranty uses a clearly identified pre-existing eligible sale. Includes role/window setup, presenter lines, preparation sheet and fallbacks. Documentation only; live timed rehearsal and real settlement are not claimed.

## 23 December 2026 - Stage 5 QR walkthrough

- Added a standalone Vietnamese QR-payment walkthrough with seven observed Chrome screenshots: customer checkout/mobile/private detail, accountant pending/recorded payment and POS. Includes role-specific buttons, static-QR sharing instructions, no-order troubleshooting and a twelve-case online checklist starting NOT_RUN. Existing four-stage Word/PDF remain separate; no UC/WF acceptance promotion.
- Preserved original money/stock/permission assertions while adding repeatable screenshot points. Build, strict affected E2E types and real Chrome/API/guarded local PostgreSQL5/5 PASS; no application/schema/cloud-payment changes.

## 23 December 2026 - manual bank-transfer instructions

- Completed the original QR image: lossless701x860 PNG recovered from the user-supplied clipboard image, decoded/receiving-account/CRC verified without regenerating the QR. Display/download uses the reviewed exact bytes and correct PNG filename. Root build, components25/25, strict types and real Chrome5/5 with five-width Axe/observed QR screenshots PASS; both rendered desktop/mobile QR screenshots decode correctly. No automatic payment confirmation or cloud data mutation.
- Added user-approved public BIDV receiving details, exact outstanding amount, source-bound memo and clipboard actions after checkout, on private order detail and in saved POS bank-transfer drafts. The initial text-only release handled the missing original image explicitly; that image gate is now resolved above. Viewing/copying instructions never posts money, changes order status or issues stock.
- Tracking now provides a private/no-store, ownership-protected additive payment-instruction projection that excludes expired/final/non-transfer/paid orders. Guarded PostgreSQL6/6, components24/24, strict types, root build and real Chrome5/5 with five-width Axe/screenshots PASS. Original QR scan/image and full UC/workflow acceptance remain pending. See `docs/ui-ux/bank-transfer-guidance.md`.

## 22 December 2026 - approved demo catalogue

- Published12 additional demo SKUs with24 original, model/color-reviewed photos on Neon through the user's explicit BOOTSTRAP/OPENING exception. Exact approved prices/costs, balanced synthetic units/ledger, collision/replay/rollback guards and one honest technical audit preserve all existing history and57 tables.
- Cart now displays only its published product thumbnail; home/list/detail contain full portrait and square photos without clipping. Real Chrome8/8, guarded importer2/2, backend10/10, cart components21/21 and build/types PASS; full64UC acceptance and cloud website deployment remain separate. See `docs/testing/catalogue-demo.md`.

## Unreleased — 14 December 2026

- UC10/UC11 recheck live customer/session or exact guest-cart capability and actual expiry across native lock waits and before commit; denied writes preserve cart/stock/order history. Main cart prevents checkout of unsaved edits and uses authoritative reload after uncertain results. Backend50/50, components21/21, Chrome8/8 plus post8/8 PASS. UC10 functional TESTED; full workflow/VERIFIED remains separate.

- UC10 adds explicit guest-to-account final-quantity review and atomic selected-line transfer with immutable original-key retry; login alone has no merge effect. Backend39/39, focused components12/12 and Chrome6/6 PASS, real API/isolated PostgreSQL. Exact cart decimal display and public image filtering remain intact.

- UC10 cart JSON excludes private reference-image metadata while retaining published fallback and immutable images; responses are private/no-store. Guest/account/API/PG tests7/7 and real Chrome3/3 + post3/3 PASS, without changing stock or response fields.

- UC31/UC40 adds source-bound Accountant confirmation and independent Warehouse financial PO closure, preserving original stock/cash/debt/budget history. Malformed proof is blocked with safe projections. Backend37/37, final component8/8, Chrome6/6 plus post6/6 PASS. Whole-suite589/590 exposed a warranty test OTP parser bug; corrected deterministic warranty3/3 passes, without claiming a clean full regression.

- UC27 adds source-bound rejected-stock supplier return/disposal with independent Owner approval, separate execution evidence, exact-cost physical movements and immutable supersession. Backend25/25, components227/227 and real Chrome4/4 plus post4/4 PASS; no DDL or automatic debt/cash/budget correction. Financial PO closure remains pending.

- UC47 keeps uncertain supplier writes on the original intent/key, refuses stale edit resubmission until source reload and ignores detached/source-replaced callbacks. Actual committed create/edit response-loss and late-navigation tests preserve suppliers/audits. Components216/216, affected backend7/7 and Chrome4/4 PASS; no backend/schema contract change.

- UC04/05 keeps promotion amounts/caps/minimums exact via additive decimal text fields and validates price ranges in integer cents in the browser/controller. Original numeric fields remain compatible; adjacent maximum decimals no longer collapse during range validation. Backend7/7, components208/208 and Chrome5/5 plus post5/5 PASS; no schema change.

- UC31 adds unused-DRAFT cancellation and exact-price supplier/line editing, preserving immutable source evidence with live authority, version, retry, rollback and concurrency gates. No stock/budget/financial effect from retiring or editing a draft.
- Account acceptance adds own-user block expiry, verification/recovery cooldown/send cap, six controlled503 forms and remaining real committed-response-loss cases. Real mailbox delivery and full UC acceptance remain separate.
- UC02 explains uncertain logout/5xx/CSRF failure, permits explicit retry, preserves saved POS drafts and ignores detached/old-session callbacks. Full backend572/572 and frontend components200/200 PASS; production Chrome16/16 PASS. A separate post-integration worker-native failure remains explicitly recorded with its focused recheck.
- UC02/BR30 and POS preserve unsaved new/existing drafts before links/history/reset/switch/account logout with save/discard/stay, stable-key recovery and keyboard-safe native modal. Customer logout returns Storefront home; staff/limited sessions return login. Existing route/layout tree now uses one data-router root. Final component192/192 and production Chrome24/24 checks pass; native Windows Vite-dev exit remains a documented tooling issue.

## Previous implementation checkpoints

- UC60 privileged onboarding adds frozen Admin proposals, independently scoped actual Owner decisions and proof/version/generation-bound Admin activation on the original57 tables. No account or temporary credential is issued before activation; user/profile/encrypted invitation/audits share one transaction. Adds private list/detail, source diagnostics, safe retries and real authority/rollback/concurrency tests, preserving direct ordinary creation. Genuine external email/full WF16 acceptance remains separate.

- UC60 ordinary staff onboarding adds actual Admin/FULL authorization, graph-bound role selection, atomic account/employee/encrypted invitation/audit and intent-bound retries. Temporary sessions are capped at credential expiry and expired temporary credentials cannot change passwords. New Management form preserves retry intent and reports queued email honestly. Independent Owner approval for privileged accounts remains pending implementation; baseline57 is unchanged.

- UC64 adds protected Admin read-only audit metadata, exact filters/Vietnam periods, native bigint paging and consistent count/rows under concurrent append. Strict metadata projection and reviewed public code names keep payload secrets/PII/costs out while preserving explicitly redacted legacy records. Adds real account-decision-to-audit UI flow and private navigation, with no source-history mutation or schema change.

- UC62 adds actual Admin account-status search/detail, revision/reason/confirmation-bound lock/unlock, atomic session revocation/audit, protected self/last Admin rules and concurrency/idempotency handling. Auth revocation uses execution time to preserve original session timestamp constraints after intervening logins, including password recovery. No baseline schema change or automatic employment/credential/role update.

- UC46 adds private employee profile search/detail/create/edit, revision-bound idempotent writes and atomic audits, with same-client session/permission revalidation. Working status stays separate from account/role/session state; Admin offboarding remains explicit. Adds actual PG/concurrency/rollback/revocation-barrier, component and browser coverage over the existing57-table schema.

- UC45 actual permission-protected Excel/PDF export over the shared existing-schema finance snapshot, all source pages within a documented bound, exact text-cell money/IDs, embedded Vietnamese font and explicit current-debt/incomplete-expense markers. No expense migration or fabricated operating profit.

## Unreleased — 4 December 2026

- Partial UC44 existing-schema financial report adds protected COGS/return snapshots, same-client revenue composition, checked baseline view reuse, posted ledger and CURRENT_BALANCE debts. Captures approved DEC-REPORT01..05, exact provisional allocation policy and an unapplied persistence proposal. Expenses/operating profit remain null, full UC44/59/export acceptance pending.
- UC52 adds private read-only revenue reporting by Vietnam period/channel, historical goods snapshots and commercial reductions, separate VAT/shipping/cash/refund/order counts, exact numeric strings, source-quality diagnostics and responsive Management UI. No financial posting or schema change.
- UC53 adds permission-protected, read-only internal inventory reports with consistent snapshots, current physical/held/quarantine/available quantities, Vietnam-period movement aggregates, ledger diagnostics and native-ID serial/movement pagination. Management UI includes exact SKU/date filters, responsive tables and LOST/ALLOCATED exclusion. Adds actual workflow report reconciliation, timezone/HTTP/PG, component and real-browser checks; actual final gates are in handoff.
- UC30 acceptance adds34 backend policy/DTO units,20 isolated React component tests, real multi-module stock-count workflow coverage and Chrome/axe audits. Management contrast/focus fixes preserve behavior; original application tests are retained through a shared guarded fixture. Full backend261/261 and five-width browser gates pass; WF10 inventory-report dependency remains explicit.

- UC30 atomic independent Owner approve/apply, classified all-or-nothing stock adjustment, immutable surplus origin/QC/Accountant cost evidence, per-unit LOST/recovery and separate count-source QC. Real warehouse/Accountant/Owner screens, exact applied valuation, stock-ledger checks and UC14/UC28 lock coordination. Full UC/workflow acceptance remains pending.

- UC30 actual Owner review/approve/reject with full-session, independent actor, original-proof/current-source/version checks, atomic audit rollback and unchanged stock/cost; warehouse final decision visibility. This earlier decision-only segment preserves APPROVED as distinct from APPLIED.

- UC30 audit-backed inventory/serial snapshots, discrepancy drafts and frozen independent Owner submission; original serial evidence, stale-source protection and transactional retry/rollback tests. Owner decision/application remain pending.

- UC55 safe independent rejection/recovery of expired, stale or malformed SUBMITTED proposals, preserving current SKU and immutable evidence; protected-source draft release and bigint pagination/latest-approval fixes.

- UC26/UC55 ACTIVE warranty-only proposals, independent future decisions/application, cross-type overlap protection and old checkout policy preservation; schedule stored in original request/immutable audits without fabricated price history.
- UC26/UC55 activation packages can propose a new immutable warranty version, published only on independent Owner approval with atomic audit/history rollback, version collision protection and publication proof at due application. Existing policies and old orders are preserved.
- UC26/UC55 ACTIVE-SKU price proposals, independent Owner decisions and due-time PRICE_ONLY application without stopping sales or changing warranty/defaults/history of existing orders. Checkout now captures current policy_version on new items and binds it to opaque quotes; historical NULLs are preserved.
- Catalogue home/list/detail prefer additive exact-price strings without breaking legacy numeric fields. Private reference-only image metadata no longer leaks into published-image fields; original metadata/assets are retained.

- UC55 new-SKU proposals: independent Owner approve/reject, warehouse correction/resubmission, immutable scheduled history and due-time atomic price/policy/SKU application. Added opt-in worker, Owner recovery action, source/decision proof validation and PostgreSQL/Chrome/worker coverage. See later repricing/policy continuation entries for added scope.

- UC26: private technical SKU draft authoring, classification-specific specifications, versioned edits and HTTPS image-reference metadata with one primary image.
- UC26 → UC55: frozen proposed technical/image/price/effective-date/warranty package, routed exclusively to Owner under the user's decision. Submission does not activate the SKU or apply price/warranty.
- Added PostgreSQL/HTTP, specification unit and real Chrome coverage; actual gate results and code SHAs are recorded in the handoff. Complete UC26/UC55 acceptance remains pending.

Earlier implementation history remains in [full-stack checkpoints](docs/handoff/fullstack-progress.md) and Git history.

- UC61 read segment: protected Admin configuration snapshot and Management role/source review with exact IDs, local filtering and explicit legacy-cycle diagnostics; no graph mutation or full-UC61 acceptance claim.

- UC61 adds frozen role-change proposals, independent Owner decisions, Admin-only atomic application/affected-session revocation and full-stack request screens; foundational/self-escalation/cycle/proof/version guards and canonical audit proof preserve baseline57.
