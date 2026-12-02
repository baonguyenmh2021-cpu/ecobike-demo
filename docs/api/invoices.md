# UC22 internal sales documents

These are EcoBike internal sales documents, not legally issued electronic invoices. Staff endpoints require an authenticated active employee with `UC22`. POST also requires `X-CSRF-Token` and a UUID `Idempotency-Key`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/staff/invoices` | Issue an original or return adjustment |
| GET | `/api/staff/invoices/:invoiceId` | Read an issued internal document |

Original request: `{ "orderId": "123", "invoiceType": "ORIGINAL" }`. The order must be `HANDED_OVER`, `DELIVERED`, or `COMPLETED`, marked `PAID`, have successful payments covering its total, and contain at least one item. The service locks the order, refuses a second issued original, then snapshots the order and order items into an `ISSUED` invoice. The existing partial unique index also enforces one issued original per order.

Return adjustment request: `{ "orderId": "123", "invoiceType": "ADJUSTMENT", "returnRequestId": "45" }`. It requires an issued original and a return for the same order with `COMPLETED`, QC `PASSED`, approved quantity and positive net plus tax return amount. One return request can produce one adjustment. The negative adjustment amount cannot make cumulative adjusted value exceed the original. The adjustment links `parent_invoice_id` to the original and leaves the original row and snapshot unchanged.

The idempotency key and request fingerprint are recorded in the stored snapshot. An identical retry returns the same invoice with `changed: false`; a changed request with the same key or a duplicate original/return adjustment returns 409. The API omits the internal idempotency metadata from its response. The service records an immutable audit event in the same transaction.

UC38 invoice search/management and legally compliant electronic invoice integration remain separate work.

The staff detail page provides a browser print action with a simplified print layout. It prints this internal document only.
