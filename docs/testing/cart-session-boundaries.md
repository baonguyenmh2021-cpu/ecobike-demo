# Cart and checkout live authorization

Active branch codex/nguyen/cart-session-boundaries, based on integrated29ecfca. Not yet delivered or full UC10/UC11 acceptance.

## Defect and change

The controller resolved identity before the transaction. A guest cart expiring after BEGIN while a real HTTP PATCH/DELETE/checkout waited for a native cart lock could still mutate because now() retained BEGIN time. The original compiled source reproduced all three guest failures (success instead of401); logs/cart-session-boundaries-red-backend.log is retained. Its first three account cases did not reach their barrier: fixture mistakenly read CSRF from login rather than /auth/me and correctly received403 at setup. Do not describe those as reproduced authorization failures. Fix the fixture, never bypass CSRF.

CartsService now captures actual actor identity internally, revalidates FULL live session, active user/customer ownership on the caller client, and uses shared graph -> user -> customer -> cart locking for account writes. Each cart write rechecks after cart waits and after writes. Guest revalidation uses actual clock_timestamp expiry. Checkout reuses the same checks before replay, after cart lock and before commit; quote validates on its existing read-only snapshot. No public API authority flags, new schema, reservation-from-cart, or altered absolute quantities.

Frontend keys main-cart lifecycle to the actual session owner. Detached previous-account reads/writes cannot replace current state. A synchronous guard permits one write, disables inputs/reload/checkout while saving, and requires authoritative reload after an uncertain result or409. A401/403 clears private cart data. Unsaved quantity edits block checkout until explicitly saved or reloaded; no silent save/retry can overwrite another tab.

## Evidence

- Guarded local ecobike_test_codex_nguyen_expenses_20261208 only; identity confirmed before fixtures; existing60tables, no DDL/reseed. Real HTTP/PG barriers prove each request waits for cart row lock before revocation/natural expiry. State assertions compare cart items, inventories, order items and stock ledger. Account fixtures now use actual session CSRF.
- Focused three component files21/21 PASS25.00s, strict component and E2E types PASS. Initial component failures used unsupported jest-dom matchers in this native Vitest setup; replaced with equivalent native disabled/value/existence assertions, not removed checks. Original failure logs retained.
- Backend final affected/regression, browser, root build, screenshots and pushed SHA are recorded after execution. Do not claim those yet. Whole64UC/16workflow acceptance remains separate.

Additional ownership review reproduced checkout201 when its original guest cart changed capability during the native row wait and another live cart reused that old capability. Retain logs/cart-session-boundaries-reused-capability-red.log. Existence of any matching token row was insufficient: after locking, validation now binds the exact cart ID as well as capability/customer owner. Final regression includes this original failing case; no ownership flag is accepted from HTTP.

Initial eight-case Chrome candidate7/8 completed every business assertion; the logout/login test's strict monitor correctly captured the expected anonymous /auth/me401. The revised test scopes exactly one request and its matching console event during login navigation. All unrelated network/console errors still fail. Keep logs/cart-session-boundaries-anonymous-probe-failure.log/traces, and record final rerun separately.

Reviewed backend eight files50/50 PASS156575.7075ms, zero skipped/failed (logs/cart-session-boundaries-backend.log), including original cart/checkout/transfer/audit/promotion/cancellation assertions plus all seven new barriers. Latest focused components21/21 PASS22.10s after copy improvement, strict types pass. Reviewed root build PASS, latest frontend copy/button build PASS5.99s. Screenshot observation of the initial uncertain state390/1440 found raw browser error text and an unstyled reload control; replaced with clear Vietnamese recovery guidance, a44px outlined button and accurate saved-subtotal/checkout messages. Final browser screenshots must be observed after the rerun.

## Original UC10 functional gate mapping

Original source docs/context/01_NGHIEP_VU_64UC_16WF.md section3 / UC10: valid provisional cart, no inventory hold, ownership and exceptions checked before writing. Production abuse controls and whole WF01 delivery/payment acceptance are separate project gates, not invented additional UC10 cart functions.

| Original behavior | Evidence |
|---|---|
| Account or opaque guest ownership; session/CSRF checks | carts.integration.test.cjs, seven cart-session-boundaries native HTTP/PG barriers, guest transfer ownership/revocation cases |
| Active SKU, valid1..100 quantities, POST/PATCH absolute upsert, separate DELETE for zero | Original carts integration plus strict DTO cases; cart.spec.ts and main-cart components |
| Insufficient stock/inactive SKU does not update; later unavailable cart remains reviewable | Original404/409 and unchanged-state assertions; frontend availability/canCheckout rendering; original checkout stock race tests |
| Current price and exact provisional subtotal | Original PostgreSQL cart projection/calculation, exact decimal component case, no Number coercion in cart display |
| Cart never reserves stock; checkout remains separate | Before/after inventory and ledger assertions in cart/transfer/native-wait suites; real cart/checkout browser checks |
| Safe account changes, unsaved edits and unknown-write recovery | Nine main-cart component scenarios plus two live API/PG Chrome journeys; browser failures/rerun scope retained above |

Functional TESTED status requires the final reviewed browser rerun and actual screenshot observation. VERIFIED and the full composed original WF01 remain separate acceptance decisions; do not leave already implemented functions listed as missing.

Final unchanged sequential production Chrome8/8 PASS2.3m (logs/cart-session-boundaries-browser.log), preserving all original timeouts/assertions. The earlier6/8 request-timeout run remains failed with unresolved transient cause; no source bypass, skipped case or fake response made this run pass. Latest uncertain390/1440 screenshots were actually observed after Vietnamese copy/button correction. Five-width full-page Axe/overflow passes; original transfer keyboard focus journey remains green. Main-cart component21/21 and native HTTP/PG50/50 results above belong to the delivered code; full project regression/16-workflow and formal screen-reader/manual acceptance are not inferred.

Source [1ed40effdb495feb2faf47c5f05a9d3f0c7bbcc2](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/1ed40effdb495feb2faf47c5f05a9d3f0c7bbcc2) is feature-pushed and fast-forward integrated. Post-integration production Chrome8/8 PASS2.4m, including added focus/Enter activation of the authoritative reload button; strict E2E types pass. Corrected post-run uncertain390 screenshot observed. UC10 functional Backend/Frontend/Database and component-unit status TESTED is supported by the mapping above; zero formal VERIFIED and full WF01 remain separate. UC11 commercial tax/shipping policy remains pending; UC23 application is no longer a missing-function blocker.
