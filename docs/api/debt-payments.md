# UC41 supplier debt payments

`POST /api/debts/:id/payments` requires an active employee session with `UC40`, CSRF and a UUID `Idempotency-Key`. The debt must belong to a supplier and the positive payment must not exceed its outstanding amount. The transaction locks the debt, inserts one `debt_payments` row, posts one `OUT` `cash_transactions` row with source `DEBT_PAYMENT`, links the two rows, and updates the debt to `PARTIAL` or `PAID`. Retries with the same key return the original payment; a failed validation writes no cash or debt payment.
