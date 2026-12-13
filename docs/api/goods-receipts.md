# UC27 — receipt and QC API

QC-rejected stock now has a separate [Owner-approved disposition workflow](receipt-dispositions.md): Warehouse proposes, independent Owner decides, then Warehouse records evidenced actual execution. It preserves receipt/QC quantities and original cost while reducing physical/quarantine stock together. This is not automatic supplier delivery, accepted-goods credit adjustment, price-variance approval or PO financial closure.

All endpoints require an authenticated session and UC27. Write endpoints also require active employee, CSRF and UUID Idempotency-Key. Positive bigint IDs are strings; strict DTO validation refuses unknown properties. Existing Foundation error envelope is retained (400 invalid input, 401 session, 403 permission/CSRF, 404 missing resource, 409 business conflict).

| Endpoint | Behavior |
| --- | --- |
| GET `/api/purchase-orders/:id/receipts?page=1` | Source PO, its lines with ordered/received/remaining, physical/reserved/quarantine/available and average cost, plus paged receipt summaries. Every source state can be inspected; inspection does not authorize receipt. |
| GET `/api/goods-receipts/:id?page=1` | Receipt and paged item counts/cost/note/vehicle count. |
| GET `/api/goods-receipts/:id/items/:itemId/units?page=1` | Paged internal frame/motor/battery/state data for the scoped receipt item. No public exposure. |
| POST `/api/goods-receipts` | Physically receive and classify a batch, updating stock and PO atomically. Returns receipt ID/code, resulting PO state/version and receipt QC state. |
| POST `/api/goods-receipts/:id/qc` | Resolve some or all currently pending QC, returning accepted/rejected/pending counts and receipt QC state. |

Pagination is 20, stable ID order (receipts descending, items/units ascending). page is 1–999999. Unknown/repeated query fields are refused; out-of-range pages return the true total and empty rows. Reads use a consistent read-only snapshot and do not write/audit domain data.

Receipt body:
```json
{"purchaseOrderId":"123","expectedVersion":4,"lines":[{"purchaseOrderItemId":"456","received":5,"accepted":3,"rejected":1,"pending":1,"note":"Counts and damage checked at receipt","vehicles":[]}]}
```
IDs above are illustrative. Each line belongs to that PO; each product may occur once. Quantities are integers in the baseline int range. For vehicles, supply one `{frameNumber,motorNumber?,batterySerial?,quality}` per received unit; quality is ACCEPTED, REJECTED or PENDING. Vehicle outcome counts must exactly match the aggregate. Frame/motor max 100 characters, battery max 120; blank/control-character serials are refused. Notes are 5–1000 characters after trim, without control characters. Cost is copied from the approved PO line; no client unitCost field is accepted.

QC body:
```json
{"itemId":"789","expectedPending":1,"accepted":1,"rejected":0,"note":"Additional inspection passed","vehicles":[]}
```
accepted + rejected must be positive and <= expectedPending; the stored pending count must still equal expectedPending under lock. For vehicles, vehicles is a distinct list of `{id,quality}` from this item; quality is ACCEPTED or REJECTED and counts must match. No reject-to-accepted shortcut is provided. Same-key replay is safe across lost responses; keep the original payload and key on retry. Changed body/actor under that key conflicts. For a new operation, reload stale PO/QC data first.

See [business rules](../requirements/receipt-qc-business-rules.md) for accepted-only valuation, physical vs sellable accounting and current limits. No receiving-side cash, supplier debt or second budget debit occurs. Full WF03, price variance, rejected returns and financial closure remain pending.
