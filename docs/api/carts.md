# UC10 cart API

Cart JSON responses are `Cache-Control: private, no-store`, including reads and writes. The compatible `imageUrl` field selects only published image rows: `storage_key` beginning `reference:` is private proposal metadata and is excluded before selecting the primary/sort-order fallback. No published image yields null; a private primary does not hide a valid published secondary. No image or immutable proposal history is deleted to obtain this projection. This is not an upload/content-verification feature.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/carts` | Read the active cart and issue an HttpOnly guest token cookie when needed. Returns the CSRF token for later writes. |
| POST | `/api/carts/items` | Create or set one SKU to an absolute quantity. Body: `{ "sku": "XD001", "quantity": 2 }`. |
| PATCH | `/api/carts/items/:sku` | Set an existing SKU to an absolute quantity. Body: `{ "quantity": 2 }`. |
| DELETE | `/api/carts/items/:sku` | Remove one SKU. |

Writes require `X-CSRF-Token` from the current GET response and a session or guest cookie. Quantity is an integer from 1 to 100; zero must use DELETE. An active product with insufficient available stock returns 409; an absent or inactive SKU returns 404. Repeated POST or PATCH with the same absolute quantity leaves one cart line. A customer session uses the account's `customers` row; a guest uses an opaque token, stored as a hash in `carts`. A customer account and an earlier guest cart stay separate until the customer explicitly selects and confirms final quantities through [guest cart transfer](guest-cart-transfer.md). Login alone never merges them.

Every read calculates line totals from current `products.list_price` and shows current available quantity (`on hand − reserved − quarantine`). The cart does **not** create an inventory reservation. Items that later become unavailable remain visible with `canCheckout: false`; checkout must revalidate price and stock under its own transaction.

The cart endpoint reports a provisional subtotal before VAT and delivery fees. UC11 checkout revalidates independently. Explicit guest-to-account transfer has its own source-bound API; production rate controls and complete original workflow acceptance remain separate gates.

Ordinary cart writes revalidate actual FULL account/customer ownership or guest capability/clock_timestamp expiry on the caller transaction after cart locks and after writes. Account lock order is shared RBAC graph -> user -> customer -> cart -> product. A revoked session or expired guest during a lock wait returns401 with no cart/stock/order effect. The UI blocks checkout for unsaved quantities and requires server reload after an uncertain write or409; it never silently repeats an absolute quantity against another tab's edit. See [live authorization evidence](../testing/cart-session-boundaries.md).
