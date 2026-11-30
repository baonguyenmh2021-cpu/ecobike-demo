# UC16 — Order history

`GET /api/customers/me/orders?page=1&month=YYYY-MM&status=PLACED` requires an active CUSTOMER session with `UC16` permission. Page size is 20. The response includes `page`, `pageSize`, `total`, and owned orders with code, separate order/payment status, total, date, item count and latest issued invoice code. Filters are optional. Guests use UC13 per-order verification; no guest history endpoint exists.

Ownership is resolved from the session user through `customers.user_id`. The client cannot supply a customer ID. Invalid page, month or status syntax returns 400; missing session returns 401; missing permission returns 403. Empty pages return an empty array with the matching total.
