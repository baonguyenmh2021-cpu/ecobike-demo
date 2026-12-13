# UC31 purchase order drafts and submission

All endpoints require a full authenticated session with effective UC31 permission. Writes also require an active employee, `X-CSRF-Token` and UUID `Idempotency-Key`. No public purchase prices or supplier data are exposed. No schema changes.

| Method / path | Input / behavior |
| --- | --- |
| GET `/api/purchase-orders/options` | Optional `productQuery`, `supplierQuery`, each at most 100 characters. Literal case-insensitive substring search; supplierQuery matches supplier code or name. Returns up to 20 ACTIVE products (ID/SKU/name), 20 ACTIVE suppliers (ID/name), and the configured manager limit. Search again to reach more results. |
| GET `/api/purchase-orders` | `page` positive integer up to 999999, optional `status`. Page size 20, numeric ID descending, total and rows from one SQL snapshot. |
| GET `/api/purchase-orders/:id` | Order, supplier, exact stored totals/prices, ordered/received quantities, latest approval summary. Returns 404 when absent. |
| POST `/api/purchase-orders` | `{supplierId,lines:[{productId,quantity,unitCost}]}` creates DRAFT version 1 only. |
| POST `/api/purchase-orders/:id/submit` | `{expectedVersion}` transitions a valid DRAFT to SUBMITTED and creates one approval request atomically. |
| POST `/api/purchase-orders/:id/cancel-draft` | `{expectedVersion,reason}` retires an unused DRAFT, preserving lines/history; live permission/version/idempotency/CSRF gates apply. See purchase-draft-cancellation.md. |

IDs are positive decimal bigint strings. Unknown or repeated query parameters and unknown body properties are rejected. List states are empty/all, DRAFT, SUBMITTED, APPROVED, SENT, PARTIALLY_RECEIVED, RECEIVED, REJECTED and CANCELED. Read-only endpoints do not audit/write domain data.

Create accepts 1–50 distinct product lines. Quantities are integer 1–2147483647; unit costs are nonnegative decimal strings with at most 16 integer digits and two fractional digits, matching the baseline `numeric(18,2)` domain. Zero cost is allowed by the baseline. Totals are calculated with bigint cents; overflow is rejected before writing. Supplier/products must remain ACTIVE under locks. Unit costs are saved on order lines and do not track subsequent product reference-price changes. SKU/name currently displayed on drafts come from the catalog; the approval request stores their submission snapshot.

Creation allocates `PO<id>` codes, safely skipping occupied imported IDs/codes (up to 100 attempts). It never changes supplier records, stock, shipment, goods receipt, debt or cash. The same key and normalized payload/actor replay the original result; changed data/actor returns 409. Concurrent matching operations serialize using a transaction advisory lock. Failed transactions leave no completed operation record and can be retried with the same key. The frontend retains keys across failed requests and prevents overlapping writes.

Submission locks the PO, checks DRAFT/expected version, revalidates supplier/products, requires no received quantities, verifies line uniqueness and recalculates the stored total. It refuses an existing pending request. The approvals module owns request creation; procurement owns the PO transition. A positive valid `MANAGER_PO_LIMIT` is locked/read from `system_settings`: total **<= limit** routes to UC50, **> limit** to UC58. Missing/invalid configuration returns 503 and leaves the draft unchanged. The request stores the new PO version (2 on first submit), exact amount, supplier and line snapshot, configured limit and intended approval use case. requested_by is the submitting actor; PO created_by is retained. A later decision must check both the requester and creator when enforcing independent approval, as well as current authority/version/budget requirements.

Successful writes return 201. Invalid input/key returns 400, missing session 401, missing permission/CSRF 403, missing order 404, stale/state/idempotency conflicts 409. Unexpected failures roll back both request and PO. Decisions now have separate UC50/UC58 endpoints documented in purchase-approvals.md; no caller can set status/approved_at through create/submit. The manual-evidence SENT transition is now documented in supplier-send.md; it does not perform external delivery. UC32 rejects inbound shipment creation for a SUBMITTED/unapproved PO. CLOSED is also accepted by the list status filter for the committed-budget lifecycle.

The Foundation error envelope is preserved: ordinary HTTP exceptions expose the existing generic public messages, rather than service exception text. The detail UI adds a local checklist for a 409 (supplier/product status and PO version) without claiming it can distinguish the hidden reason. No Foundation filter or API error code was changed.

## Frontend and remaining scope

Routes: `/management/purchase-orders`, `/new`, `/:id` under that prefix. UC29's low-stock action opens the form with a SKU search hint; no order, quantity or supplier is selected automatically. Users select quantities and agreed prices, save draft, inspect details and submit. Exact decimal previews/display preserve fractional values. Shared warehouse permission permits staff to view/submit drafts; no per-creator ownership rule is invented.

The 3 December follow-up implements UC50/UC58 decisions with the user-approved monthly budget rules and `POST /api/purchase-orders/:id/cancel-approved` under UC31. This conservative release requires APPROVED (not SENT), matching expectedVersion, reason, CSRF/key, no received quantities and no linked receipts/debt/cash/stock/active shipment; it locks the original approved_at month's setting before setting CANCELED. Final approvals/audits and approved_at stay unchanged, and the source total stops counting once. See purchase-approvals.md for the shared lock/ledger contract.

Unused DRAFT cancellation with source-backed history is implemented; see purchase-draft-cancellation.md. Partial receipt/QC is implemented separately under UC27; see goods-receipts.md. Still pending: draft editing, automated supplier delivery and sent-order cancellation, supplier return/variance/financial closure and complete WF03/UC acceptance. Manual transmission evidence with frozen approved content and inbound tracking form hints is implemented; see supplier-send.md. UC31/UC50/UC58 remain IN_PROGRESS, not VERIFIED.
