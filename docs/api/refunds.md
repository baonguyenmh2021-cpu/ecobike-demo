# UC42 manual refund workflow

Endpoints require a FULL staff session with `UC42`; POST requests also require `X-CSRF-Token` and a UUID `Idempotency-Key`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/staff/refunds?page=1` | Refund ledger, 20 per page |
| GET | `/api/staff/refunds/:refundId` | Refund detail |
| POST | `/api/staff/refunds` | Create a `PENDING` refund |
| POST | `/api/staff/refunds/:refundId/settle` | Record verified bank payout success or failure |

Create body: `{ "paymentId": "123", "amount": "100000", "reason": "Approved cancellation evidence" }`. A completed return may instead include `returnRequestId`. The backend locks the order and captured payment. Cancellation requires `CANCEL_REQUESTED`; a return requires `COMPLETED` and `PASSED` quality control. It checks the return's approved monetary value and ensures all `PENDING` plus `SUCCESS` refunds for the payment never exceed its captured amount. Duplicate keys are idempotent; a changed payload returns 409. Creation does not write a cash expense.

Settle body for a successful outgoing bank transfer: `{ "status": "SUCCESS", "bankReference": "OUT123456", "evidenceNote": "Matched actual outgoing statement" }`. `FAILED` omits `bankReference` and records the reason. The employee must check actual bank evidence. On `SUCCESS`, the service atomically marks the refund complete, records a unique `POSTED` `OUT` cash transaction in `BANK`, audits the operation, and sets the order payment status to `PARTIALLY_REFUNDED` or `REFUNDED` according to completed refunds. A fully refunded cancellation with no held or issued stock becomes `CANCELED`. `FAILED` records no cash transaction and permits a new refund request. Repeated settlement keys cannot duplicate an expense.

UC14 cancellation and UC11 paid hold expiry can create pending refunds directly. A pending refund is not proof money has been returned. Automated bank payout, webhook settlement and complete return/approval workflows are outside this slice.
