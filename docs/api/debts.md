# UC40 debt management

`GET /api/debts?page=1&partyType=CUSTOMER&status=OPEN&overdue=true` requires an active employee session with `UC40`. It reads the baseline `debts` table and joins the single customer or supplier party. `outstanding` is `total_amount - paid_amount`; overdue means a due date is before the current time and the outstanding balance is positive. Invalid overpaid rows are excluded from the normal ledger and must be corrected against the source document instead of displaying a negative balance.

This slice is read-only. UC41 owns supplier debt payment and its atomic `debt_payments` plus `cash_transactions` write transaction. No schema or baseline data was changed.
