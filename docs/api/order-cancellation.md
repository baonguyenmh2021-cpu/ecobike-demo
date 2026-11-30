# UC14 — Order cancellation request

`POST /api/orders/:code/cancel` accepts `{ "reason": "..." }` (5–500 characters) and `X-CSRF-Token` obtained from the authorized UC13 order detail response. Account ownership or an order-bound verified guest cookie is required. Unauthorized callers receive 403; a missing/invalid token receives 403.

- Before handoff and without captured payment: releases each `HELD` reservation once, decreases reserved inventory, unassigns `RESERVED` vehicle units, audits, then marks the order `CANCELED`.
- With successful captured payment: performs the same release, creates one `PENDING` refund per successful payment, audits, and marks `CANCEL_REQUESTED`. UC42 must execute and reconcile the refund before cancellation can be finalized.
- Issued stock, handed-off shipments, delivered vehicles, incompatible order status, existing active refund, and inconsistent payment/inventory records return 409 without partial changes. Recovery or return workflows remain separate.
- Retrying an already canceled/requested order returns `changed:false` and does not release or create refunds again.

The `cancellationToken` is bound to the order code and authenticated cookie. It is generated only after UC13 authorization; do not log or persist it. The full refund and post-handoff workflow remains outside this slice.
