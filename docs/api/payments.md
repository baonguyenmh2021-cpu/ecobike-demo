# UC12 manual bank transfer reconciliation

At checkout, pickup and delivery may select `BANK_TRANSFER`. The preference is recorded in the immutable `CHECKOUT_PLACED` audit entry. The order remains `PLACED` and `UNPAID`; no bank receipt is implied. The buyer is told to contact the store for payment instructions. No account number or gateway transaction is invented.

Staff endpoints require an authenticated active employee with `UC12` permission. The POST also requires the session's `X-CSRF-Token`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/staff/payments?page=1` | Open bank transfer orders, 20 per page |
| GET | `/api/staff/payments/:orderId` | Order balance and recorded transfers |
| POST | `/api/staff/payments/:orderId/bank-transfer` | Record one verified transfer |

The POST requires a UUID `Idempotency-Key` header and JSON `{ "amount": "750000", "bankReference": "BANK123456", "evidenceNote": "Matched the actual bank statement" }`. `amount` is a positive integer VND string and cannot exceed the remaining order total. The bank reference is unique across recorded payments. The note documents the evidence used by the employee; it is not a substitute for checking the real bank statement. An identical retry returns `changed: false`; a changed payload or reused reference returns 409.

Successful capture inserts a `SUCCESS` and reconciled `BANK_TRANSFER` payment, a `POSTED` `IN` cash transaction in the `BANK` account, an audit record, and the order's `PARTIALLY_PAID` or `PAID` status in one transaction. A placed order must still have a valid, matching stock hold. UC20 confirmation subsequently requires `PAID` for a bank transfer order, for both PICKUP and DELIVERY. An unpaid bank-transfer order returns409 before confirmation/stock/audit effects; the immutable checkout preference is read while holding the order lock. PAY_AT_PICKUP can still be confirmed unpaid for preparation; confirmation does not record receipt of money or handover to the buyer.

If a paid placed order's hold expires, the hold sweeper releases the stock, creates `PENDING` refund records for captured payments, and sets the order to `CANCEL_REQUESTED`. These records require the refund workflow to complete; this endpoint never claims money was returned. The worker only runs when `HOLD_SWEEP_ENABLED=true`, and checkout lazily releases expired holds for the touched product.

This slice does not include an automated gateway, bank webhook, payment instructions, payout settlement, or completed refund processing.
