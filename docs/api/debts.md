# UC40 debt management

`GET /api/debts?page=1&partyType=CUSTOMER&status=OPEN&overdue=true` requires an active employee session with `UC40`. It reads the baseline `debts` table and joins the single customer or supplier party. `outstanding` is `total_amount - paid_amount`; overdue means a due date is before the current time and the outstanding balance is positive. Invalid overpaid rows are excluded from the normal ledger and must be corrected against the source document instead of displaying a negative balance.

This slice is read-only. UC41 owns supplier debt payment and its atomic `debt_payments` plus `cash_transactions` write transaction. No schema or baseline data was changed.

`GET /api/debts/:id?page=1` requires UC40 and returns debt details plus payment history (20 rows per page, paid_at descending then numeric id descending). It includes party/source identifiers, due date, recorded totals and outstanding balance, ledgerPaid, ledgerConsistent, and each payment's amount/time, recording username and linked cash entry/account/status. No secret operation keys or credentials are exposed. Unknown IDs return 404; invalid IDs, pages and unexpected query fields return 400. Totals and history are read in one SQL statement so they share a database snapshot. The frontend route is `/management/debts/:id`.

`ledgerConsistent` compares recorded paid_amount with debt payment totals and checks linked cash source, amount, posted status and direction (OUT for supplier, IN for customer). Inconsistencies are shown as an explicit warning and do not mutate the ledger. This does not replace source lifecycle or external payout evidence verification.
