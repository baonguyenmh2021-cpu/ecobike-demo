# UC20 — Online order confirmation slice

`GET /api/staff/orders?page=1&status=PLACED` and `GET /api/staff/orders/:id` require a full SALES_STAFF session with `UC20`. Results include online orders only, 20 per page, and show separate order/payment statuses and hold state.

`PATCH /api/staff/orders/:id/confirm` requires the session CSRF token. It locks the order and order item reservations, validates `PLACED`, unexpired hold, all quantities held exactly once, receiver and delivery address, and payment. Unpaid delivery requires a checkout audit snapshot with `COD`; paid orders require successful captured payments covering the total. An active employee record is required. It records `CONFIRMED` and an audit event without increasing reserved inventory. Repeating the request returns `changed:false`; stale/invalid state returns 409.

The expiry worker now releases only expired `PLACED`/`UNPAID` holds. A confirmed order's reservation stays held for UC28 picking and UC32 handoff, even if its original checkout TTL passes. Serial assignment, picking, rejection, shipment and invoice remain separate dependent workflows; this slice is not UC20 acceptance.
