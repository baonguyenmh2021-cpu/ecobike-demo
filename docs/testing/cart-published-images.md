# Public cart image projection

UC10 extends the catalogue's existing private-reference boundary to guest and account cart JSON. `reference:` image rows stay intact and do not become published assets through the cart. Valid published secondary images remain eligible. All cart responses are private/no-store because they carry customer/guest cart state and CSRF tokens. Response field names, exact money, quantity semantics and stock behavior stay compatible.

`backend/test/carts.integration.test.cjs` retains both original guest/account suites and adds isolated private-only, private-primary/public-secondary and image-free SKUs for both identities. It asserts null/fallback images, absence of private URLs, no-store and exact image/stock preservation. Existing fixtures now check current_database before writes as well as guarded host/name. First new fixture failed unchanged baseline `sort_order > 0`; corrected to1/2, without changing constraints or weakening assertions. The initial failure log is retained at logs/cart-published-images-red.log; it is a fixture failure, not claimed as a successful reproduction of the API leak.

Affected real HTTP/PostgreSQL cart/catalogue/checkout suites7/7 PASS27718.5868ms (logs/cart-published-images-backend.log). Root build PASS, strict affected browser types PASS after adding an explicit fixture-array type; no type checking disabled.

`frontend/test/e2e/cart-published-images.spec.ts` uses an isolated customer, real cart API and original UI; it inspects actual browser GET/PATCH JSON and headers, preserves images/stock and exercises quantity edits. Fixture published URL points at an existing local studio asset; this does not represent a real photograph or verified uploaded product image. Full-page Axe/overflow at390/768/1024/1440/1920, screenshots and console/network checks are enabled. Browser and post-integration results must be recorded after execution and actual screenshot observation.

No development database writes, DDL, reseed, image/history deletion or external messages. Guest/account transfer, media upload/storage/content verification, real SKU photographs and full UC10/WF01 acceptance remain open.
