# Customer and sales demo checkpoint — 13 December 2026

Integration source: [5428559](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/5428559), including the account-response race fix [1cbe08c](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/1cbe08ca6ac294e609f31496c44ea630e496a0fd).

## Environment and safety

- Real installed Chrome, Vite proxy and compiled Nest API; isolated local PostgreSQL `ecobike_test_codex_nguyen_expenses_20261208`.
- Runner asserts local host, test database naming and `SELECT current_database()` before launching tests; checks API health database identity before browser fixtures. All four background workers disabled.
- No migration, reseed or development database writes. The isolated expense database has 60 tables; approval to apply expense persistence to development/production remains separate.
- Test servers use explicit ports 31044/25244 and are stopped after the run. The sales follow-up used ports 31045/25245. These are temporary test ports, not the user's normal development configuration.

## Fresh evidence

| Gate | Result |
| --- | --- |
| Chrome auth/account/cart/checkout/tracking and multi-role journeys | 15/15 PASS, 5.7 minutes |
| Backend auth, cookie/CORS, registration, temporary credentials and identity workflows after integration | 11/11 PASS, 50.92 seconds |
| Sales fulfillment Chrome follow-up | 6/6 PASS, 28.9 seconds (payments, staff orders, accessory/vehicle issue, outbound/inbound shipping) |
| Payment/staff-order recheck after final integration | 2/2 PASS, 11.6 seconds (`logs/sales-post-integration-20261213-browser.log`) |
| Root build after integration | PASS, 239 Vite modules; existing bundle-size advisory |
| Component regression on identical integrated source | 25 files, 119/119 PASS, 142.29 seconds; strict component types PASS |

Browser suites: `auth`, `customer-experience`, `customer-profile`, `order-history`, `order-tracking`, `password-recovery`, `registration`, `cart`, `checkout`, `wf-acceptance-journeys`. Component regressions include delayed old-account profile success and profile/order 401 after switching accounts.

Customer portal Axe/overflow checks cover 390/768/1024/1440/1920 widths. Directly observed fresh account screenshots at 390/1440 and checkout at 390. Automated Axe checks do not constitute manual screen-reader certification. Local evidence: `logs/customer-acceptance-20261213-browser.log`, `logs/customer-integration-auth-regression.log`, `test-results/cx-*`, `frontend/test-results/`.

## Demo sequence

1. Show storefront/catalogue, product detail and cart quantity edits.
2. Complete checkout with an explicitly identified test customer; show the resulting unpaid/held order.
3. Sign in as the authorized sales actor and find/confirm the order under the applicable payment rules.
4. Sign in as the customer: account overview, profile, order history/detail. Reload and open a second tab; demonstrate session recovery and global logout.
5. Registration/recovery examples use isolated test fixtures. Never use test outbox extraction against development or real customers.

## Limits

- OTP E2E decrypts the isolated outbox with a test-only key; it does not prove real SMTP delivery.
- Browser bank reconciliation uses test evidence, not a live bank statement/provider settlement.
- A multi-role page sweep checks routes/layout/accessibility, not complete acceptance of all 64 UC or 16 workflows.
- Keep full-UC tracker statuses unchanged until each UC's business-rule, exception, security and workflow acceptance is complete. External integration, schema approval and production deployment remain separate gates.
- The first acceptance attempt was interrupted after six successful tests; retained as `logs/customer-acceptance-20261213-interrupted-run1.log`. The complete run above passed without retries. Its test-server cleanup needed explicit termination of that runner's own process tree after tests passed.

## Sales fixture regressions

Source: [eec08c6](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/eec08c6cd142813dba7e93808016322466b017b7). Staff-order E2E now filters PLACED and navigates pages rather than assuming its current-date order precedes future-dated reporting fixtures. Payment E2E selects the exact created order ID rather than a reused receiver name. Both verify current_database before fixture writes; original business assertions remain intact. No production business logic changed.

Preserved failed evidence: `logs/sales-fulfillment-20261213-run1-failure.log` (5/6; staff pagination assumption), `logs/sales-fulfillment-20261213-run2-server-stop.log` (2/6; server connection lost), `logs/sales-fulfillment-20261213-run3-selector-failure.log` (5/6; duplicate payment receiver selector), and `test-results/sales-demo-failure/` traces. Final complete run: `logs/sales-fulfillment-20261213-browser.log`, 6/6 PASS without retries. Server-exit diagnostics were added to the local runner; final run stopped its own servers successfully.
