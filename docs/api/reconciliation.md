# UC39 payment and refund reconciliation

Endpoints require an active FULL employee session with the `UC39` permission. POST also requires the session `X-CSRF-Token` and a UUID `Idempotency-Key`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/reconciliations?page=1&periodDate=YYYY-MM-DD&status=MATCHED` | Paginated reconciliation ledger; period and status are optional |
| POST | `/api/reconciliations` | Compare one statement row with one successful payment or refund |

POST body:

```json
{
  "sourceType": "PAYMENT",
  "sourceId": "123",
  "gateway": "BANK_TRANSFER",
  "periodDate": "2026-12-02",
  "externalReference": "BANK123456",
  "gatewayAmount": "750000",
  "gatewayFee": "0"
}
```

`sourceType` selects exactly one source table, so each result has one `payment_id` XOR one `refund_id`. The backend locks the source and requires `SUCCESS`, a completion time and a source reference. The expected amount, expected reference, gateway and source date come from the source record; callers cannot supply them. Dates are compared in `Asia/Bangkok`. Because the baseline source documents do not store an expected gateway fee, the expected fee is zero; a non-zero statement fee is preserved and classified as `MISMATCH` for review.

A row is `MATCHED` only when gateway, reference, amount, fee and period all match. Otherwise it is `MISMATCH`, and the differing dimensions are stored in the audit event. The payment or refund is never updated. Reconciliation is unique by gateway, period and source; a later statement check updates that result while retaining an audit trail. An identical idempotency retry returns the prior result with `changed: false`; reuse with another payload returns 409.

UC39 remains `IN_PROGRESS` until the isolated PostgreSQL, browser and complete WF12 acceptance evidence is run and reviewed.
