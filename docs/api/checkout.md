# UC11 checkout API

`GET /api/orders/quote?fulfillmentMethod=PICKUP|DELIVERY` reads the current guest or customer cart and returns current SKU prices, subtotal, configured shipping fee and tax, total, and `quoteHash`. It rejects an empty cart or unavailable item. Checkout requires a prior GET `/api/carts` to issue the guest cookie and CSRF token.

`POST /api/orders` requires the cart/session cookie, `X-CSRF-Token`, a UUID `Idempotency-Key`, and a JSON body with `receiverName`, `receiverPhone`, `receiverEmail`, `fulfillmentMethod`, optional `shippingAddress`, `paymentPreference`, and the confirmed `quoteHash`. Online checkout requires an email snapshot for the later order-specific verification challenge under BR31. Pickup requires `PAY_AT_PICKUP` and no address; delivery requires an address and `COD`. These are preferences recorded in checkout audit; the order remains `UNPAID` until UC12 payment processing.

The server locks the cart and product/inventory rows in product ID order, recalculates the quote, checks available stock, then creates a `PLACED`/`UNPAID` order with price, fee and per-line tax snapshots, a `HELD` reservation per line, and `hold_expires_at` from `HOLD_TTL_MINUTES` in one transaction. It increments `reserved_quantity`, leaves `quantity_on_hand` unchanged, and clears the purchased cart lines. A changed quote or insufficient stock returns 409 without an order. Repeating the same key and body returns the existing order; reusing the key with different data returns 409.

Expired holds release once, decrement `reserved_quantity`, and cancel an unpaid placed order once no held lines remain. Checkout lazily releases expired holds on the touched SKU. Set `HOLD_SWEEP_ENABLED=true` to run the periodic one-minute release worker.

Production quote/checkout requires approved integer `CHECKOUT_TAX_RATE_PERCENT` and `CHECKOUT_DELIVERY_FEE_VND` environment values; missing settings return 503. Local development defaults to zero strictly for testing. Promotion application (UC23), payment collection (UC12), order tracking (UC13), customer/guest order access, and production policy approval remain outstanding. UC11 is therefore IN_PROGRESS.
