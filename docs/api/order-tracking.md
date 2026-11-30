# UC13 scoped order tracking

`GET /api/orders/:code/tracking` returns separate order, payment and shipment states plus safe line snapshots. An active FULL account session can read only orders whose `customer_id` belongs to that user. Other account orders and unverified guest orders return the same 403 response. Internal serial, vehicle unit and payment transaction details are excluded.

Guest online self-service uses the order-bound email from checkout:

1. `POST /api/orders/tracking/request` with `{ "code": "ORD...", "email": "buyer@example.com" }` returns the same generic result for matched and unmatched pairs. For a match it creates a purpose-bound, one-time six-digit challenge and encrypted email outbox event. OTP TTL, retry attempts, resend cooldown and send cap come from `system_settings`.
2. `POST /api/orders/tracking/verify` with the same pair and `otp` consumes the matching challenge and sets an HttpOnly, Secure-in-production `ecobike_order_access` cookie valid for 15 minutes. The cookie is signed and limited to that single order. Verification also records the order's contact verification time.
3. `GET /api/orders/:code/tracking` checks the signed cookie and stored verified challenge against the order's current receiver email before returning data. Another order remains inaccessible even if it uses the same email.

Real SMTP delivery and production abuse controls are outstanding. Orders without a bound email require in-store document verification as specified by BR31. UC16 account purchase history, UC14 cancellation and complete workflow acceptance remain separate work. UC13 is IN_PROGRESS.
