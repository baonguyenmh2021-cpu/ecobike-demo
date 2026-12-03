# Receipt-based supplier debt

UC40 + authenticated active employee for all routes below. Writes also require CSRF and UUID Idempotency-Key. This extends the debt API with explicit source reconciliation; existing debt payment path remains UC41.

| Route | Result |
| --- | --- |
| GET `/api/goods-receipts/:id/supplier-debt` | Receipt/PO/supplier, QC item basis, accepted value, snapshot, current debt/payment consistency, latest confirmed document proof and blockers. |
| POST `/api/goods-receipts/:id/supplier-debt` | Create or increase the single receipt obligation after accountant confirmation. Returns debtId, receiptId, totalAmount, paidAmount, status and changed. No cash or stock mutation. |
| GET `/api/debts/:id/source` | Read-only source inspection for supplier PO/receipt debts. Explicit missing/unlinked/party-mismatch/unsupported states, exact PO-line totals, QC totals/value, physical ledger and overlapping debt warnings. A party mismatch never exposes the other supplier's document details. |

Positive bigint IDs are strings. These read routes accept no query parameters. Unknown fields, invalid IDs/body/URL return 400, unauthenticated 401, permission/active employee/CSRF 403, missing read resource 404, stale/ineligible source or repeated conflicting action 409. The existing Foundation error envelope is unchanged.

POST example (IDs, hash and reference are illustrative; obtain actual values from GET):
```json
{"expectedSnapshot":"0000000000000000000000000000000000000000000000000000000000000000","expectedDebtTotal":null,"reference":"SUPPLIER-INVOICE-123","evidenceUrl":"https://evidence.example.test/invoice-123","dueAt":null,"reason":"Accountant matches accepted goods and supplier document"}
```

expectedSnapshot is the 64-character source hash returned by GET. expectedDebtTotal is explicitly null for an absent debt, otherwise the observed nonnegative decimal string (max 16 integer digits + 2 fractional digits). Neither amount nor party/source ownership is trusted from the frontend. Reference: trimmed 5–160 characters; reason: trimmed 5–1000; control characters refused. URL: HTTPS, max 1000, without URL username/password; no server fetch. dueAt is explicitly null when unspecified, otherwise strict ISO datetime with timezone. No default payment term is invented; a documented past due date may be recorded as overdue.

Keep key/body unchanged after a lost response. Replay returns the frozen result even if later QC/payment changed. Changed actor/body under that key conflicts. A new confirmation uses a refreshed source snapshot and expected current debt total, and requires additional accepted value. Already-recorded value is a visible blocker, not a new payable. No decrease or due-date-only edit endpoint is provided.

Read response excludes operation keys, request fingerprints and credentials. snapshot identifies the QC basis, not an authentication token. Proof is the latest immutable accountant confirmation, distinct from the live source. `MATCHED` on debt/source means source party association matches; warnings must still be reviewed and it does not certify supplier delivery or payout.

Frontend: `/management/receipt-debts?receiptId=...`; existing debt detail links to the corresponding receipt reconciliation and displays source warnings. See [business policy](../requirements/supplier-receipt-debt-policy.md).
