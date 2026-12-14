# User acceptance journeys for groups 1–4

Working checklist, not a declaration of completion. Use together with the64-row [closure inventory](../handoff/group-closure-worklist.csv), original [workflow checklist](../handoff/workflow-closure-checklist.md) and actual UC tracker. Record date, source SHA, environment, actor, business record codes, expected/actual outcome and evidence for each execution. A successful journey does not replace its negative branches.

## Preparation

Use the configured frontend and API from the same checked-out integration build. Confirm the API database identity before writing test data. Automated fixtures belong only in the existing guarded local test DB; never migrate/reseed development to prepare a demonstration. The60-table expense test environment and57-table development environment have different capabilities; do not present the former as approved development/production DDL.

Use a dedicated customer account whose credentials you retain, plus authorized test identities matching actual Sales, Warehouse, Accountant, Technician, Manager, Owner and Admin roles. Open separate browser profiles for different users; tabs within one profile share cookies and therefore the logged-in account. Use actual role grants, never grant Owner/Admin permissions just to make a test pass. Do not send credentials/OTP to chat or commit them to this checklist.

Use synthetic documents only for explicitly isolated automated fixtures. Real email arrival, supplier transmission/disposal, bank transfer/refund and supporting-document checks require actual evidence before manual acceptance. Never perform a real payment or externally contact a supplier solely to complete this checklist without the relevant authorization.

## Group1 — account and authority

| Journey | Steps / expected result |
|---|---|
| Register and verify | Customer registers with an accessible mailbox, observes real OTP arrival, verifies once and signs in. Duplicate email/account, wrong/expired/consumed code and resend cooldown must be refused without creating another active account or reviving an old code. |
| Session continuity | F5, new tab and direct protected URL keep a valid user session without flashing another account's data. Logout revokes access in all sessions; browser Back does not restore protected data. Switching users removes the prior user's profile/orders. |
| Recovery | Request password recovery, receive real email, replace password and verify old password/sessions fail. Simulated network failure must explain uncertainty without duplicate writes. |
| Administration | Admin creates ordinary staff; Owner/Admin creation requires independent actual Owner approval followed by actual Admin activation. Verify temporary credential expiry/change and real delivery separately. Check role-change approval/application, account lock/unlock and metadata-only audit restrictions. Protected reset remains blocked until its separate authority policy is resolved. |

## Group2 — customer sale to fulfilment

| Journey | Steps / expected result |
|---|---|
| Catalogue/cart | Open home, filter/search and product detail. Price and policy match current approved SKU; quantity changes do not reserve stock. Unknown/unavailable stock prevents purchase. Real photographs must match SKU/model/color; private reference metadata must not be displayed as a published image. |
| Online order | Customer checks out, sees exact stored totals and its order. Sales finds the same code and confirms according to payment/hold rules. Another customer cannot read it. Competing orders cannot oversell; quote/source drift requires a new review. |
| Warehouse and delivery | Warehouse picks/issues original SKU quantities and exact eligible frames. Record real handover/receipt through the selected delivery method. Customer order status, physical stock, serial state and stock ledger agree; repeat actions do not issue twice. |
| Payment/invoice/warranty | Authorized Accountant reconciles a supported payment against the original bank/source record; Sales/authorized actor issues the correct immutable invoice. Verify print/export and warranty activation from the actual handover/policy snapshot. Cash receipt or invoice alone must not invent delivered revenue. |
| Exceptions | Test expired hold, cancellation before handover, paid cancellation/refund and delivery recovery using isolated records. Verify reservations/stock, customer visibility and a single financial effect. A real bank payout requires separate external confirmation. |

## Group3 — procurement to financial closure

| Journey | Steps / expected result |
|---|---|
| PO and budget | Warehouse creates/edits/submits a draft. Manager/Owner independently decides under the actual authority limit and monthly budget. Concurrent approvals cannot exceed the remaining commitment; rejection/cancellation preserves original decisions and budget history. |
| Sending/receiving/QC | Record actual manual supplier transmission evidence, receive partial quantities/frames and perform QC. Pending/rejected goods remain quarantined; only accepted accessories change sellable moving-average cost. No second budget debit occurs. |
| Rejected goods | Warehouse proposes unbilled rejected return/disposal; independent Owner approves; Warehouse records actual execution evidence. Negative original-cost movements and terminal frame state agree. Unexecuted authorization withdrawal keeps original approval immutable and has no stock/financial effect. Accepted/paid supplier return credits are a separate unfinished path. |
| Liability/payment/close | Accountant confirms accepted-only receipt liability with evidence and records supported payments separately. At `/management/purchase-closures`, Accountant selects the PO and confirms reconciliation/full payment. Warehouse selects the same PO, checks that confirmation is current, supplies a reason and closes. Status/version change once; approved_at, budget, receipt/QC, stock, debt and cash remain unchanged. Missing QC/disposition/debt/payment proof or stale source must block closing. |

## Group4 — POS, aftersales, reports and administration

| Journey | Steps / expected result |
|---|---|
| POS | Sales prepares a draft, selects customer/eligible frame, applies only permitted promotions/exceptions, completes supported payment/sale and issues documents. Save/discard/stay protects unsaved work; retry does not create a second order or payment. |
| Count | Warehouse snapshots/counts, records verified surplus/recovery QC and Accountant cost evidence where required. Independent Owner applies only an unchanged, reconciled count. All SKUs apply atomically; unresolved reserved/quarantined stock blocks the entire adjustment. Missing eligible frames become LOST without deleting identity/history. |
| Warranty/repair | Customer requests service from a real eligible transaction/frame; authorized staff receives/assesses, Technician quotes/records consent/progress/parts, and authorized actor completes handover. Out-of-policy exceptions require independent Owner decision. Policy snapshots, parts stock and immutable history must agree. |
| Return/refund | Customer submits eligible return, authorized staff decides/receives/QCs and Accountant executes supported refund. Returned stock, negative revenue/COGS and the distinct refund cash transaction must not be counted twice. |
| Reports/cash | Compare source transactions, authorized reports and XLSX/PDF across period boundaries, returns, missing COGS, expense allocations and current debts. Manager cannot extract forbidden costs/profit. Manual cash posting/reversal/period closure remains pending its separate policy; incomplete data must remain clearly incomplete. |

## Evidence and failures

### Explicit guest-to-account cart review (Group2 / UC10)

Cart editing/recovery: change a quantity without saving and verify checkout is unavailable. Save explicitly and verify stored totals. During a save, other quantity/remove/reload/checkout controls are unavailable. After a lost response, do not blindly resend the old final quantity: use “Tải lại giỏ để đối chiếu”, verify actual saved quantities, then choose any new edit. Sign out and sign in with a different customer; old cart rows/success notices must not appear in that account. Existing carts do not reserve stock; only validated checkout creates holds. Automated native-lock tests additionally cover revocation and expiry while waiting.

Use one browser with a guest cart and a separate account cart. Before login add two distinct available SKUs. Sign in using the cart's login link; expect `/cart/guest-transfer`, no preselected rows and no automatic account quantity changes. Select one SKU, enter the final account quantity (not an added quantity), confirm, then check `/cart`. Only selected guest rows leave the guest cart; other rows stay. Neither cart reserves stock. Changing the account cart in another tab after review must require fresh review rather than silently overwrite it. If the write response is lost, retry the retained operation before choosing a new transfer; the saved result must not repeat the write or overwrite later cart edits. Use isolated test data; do not expose personal credentials or use fabricated external documents.

For each failure retain the business code, time, viewport, visible error and sanitized request/response status; exclude cookies, credentials and OTP. Do not fix records with direct SQL to force a demo through a blocked business gate. Log the defect, repair the implementation and rerun the original steps on safe isolated data. Only mark a UC VERIFIED after all of its original acceptance criteria and applicable workflow evidence are satisfied; production deployment and main approval are separate gates.
