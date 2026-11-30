# UC10 cart API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/carts` | Read the active cart and issue an HttpOnly guest token cookie when needed. Returns the CSRF token for later writes. |
| POST | `/api/carts/items` | Create or set one SKU to an absolute quantity. Body: `{ "sku": "XD001", "quantity": 2 }`. |
| PATCH | `/api/carts/items/:sku` | Set an existing SKU to an absolute quantity. Body: `{ "quantity": 2 }`. |
| DELETE | `/api/carts/items/:sku` | Remove one SKU. |

Writes require `X-CSRF-Token` from the current GET response and a session or guest cookie. Quantity is an integer from 1 to 100; zero must use DELETE. An active product with insufficient available stock returns 409; an absent or inactive SKU returns 404. Repeated POST or PATCH with the same absolute quantity leaves one cart line. A customer session uses the account's `customers` row; a guest uses an opaque token, stored as a hash in `carts`. A customer account and an earlier guest cart stay separate in this slice.

Every read calculates line totals from current `products.list_price` and shows current available quantity (`on hand − reserved − quarantine`). The cart does **not** create an inventory reservation. Items that later become unavailable remain visible with `canCheckout: false`; checkout must revalidate price and stock under its own transaction.

The cart endpoint reports a provisional subtotal before VAT and delivery fees. UC11 checkout, guest-to-account cart transfer, production rate controls and complete workflow acceptance remain separate work.
