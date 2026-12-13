# Staff workspace takeover — Phase 1

Source: [d57077c](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/d57077c0486e810ca3c9303698b696f63203da1c).

## Delivered

- One permission-driven navigation catalogue for account shortcuts, management sidebar, breadcrumbs and post-login destinations. No username/role-ID dispatch or automatic Owner/Admin privileges.
- `/management` workspace groups the permitted tasks. Staff-only accounts have an employee account view; hybrid customer/staff accounts keep both areas; limited credentials still require password change.
- Independent Owner/count-accountant capabilities come from existing access endpoints. Missing API role names use neutral account wording rather than invented role labels or technical IDs.
- Shared responsive header/sidebar and mobile modal drawer, Tab/Shift+Tab containment, inert background, Escape and focus return.
- Explicit forbidden page for known management routes outside current permissions; protected child content does not mount or display a false zero count. Backend guards remain the security boundary.
- Storefront and management 404 pages, retryable session/access errors, existing stale-response/account-switch protection and honest global-logout scope retained.

## Evidence

- Root build and component types passed on the incoming implementation. Full component regression: **26 files, 128/128 PASS**, 234.03s after the focus/route guards. Following final copy cleanup, targeted customer/staff suites **22/22 PASS** plus strict types; final frontend build passed (244 modules, existing bundle advisory).
- Chrome run 1: **8/14 PASS**. Original failures retained in `logs/staff-experience-takeover-20261213-run1-failures.log` and `test-results/staff-takeover-run1/`. Expected login probes needed step-scoped monitoring; forbidden UI assertions needed the new route guard message; one test timed out during fixture creation.
- Chrome run 2: **13/14 PASS** in 4.4m. All seven role workspaces passed Axe/overflow at **390/768/1024/1440/1920**. Hybrid account, safe redirects, F5, cross-tab logout, 404, denied access and 503 retry passed. One privileged-onboarding case never executed because its Windows worker exited with code **3221226505**; retained in `logs/staff-experience-takeover-20261213-run2-worker-crash.log` and `test-results/staff-takeover-run2/`.
- Exact unexecuted privileged-account test rerun without assertion changes: **1/1 PASS**, 45.6s (`logs/staff-experience-privileged-recheck-20261213-browser.log`). This is separate evidence, not a claim that run 2 was 14/14 clean.
- Directly observed fresh Sales workspace at 390/768/1024/1920, Owner at 1440, and mobile drawer at 390. Automated reports/screenshots cover all seven roles at all five widths. Axe is not formal screen-reader certification.
- Every test run uses the isolated local expense test database with all workers disabled. No development mutation, migration, reseed or SMTP send.

- Post-integration root build PASS (244 modules). Clean sales regression **8/8 PASS**, 48.7s: cart, checkout, payments, staff confirmation, accessory/vehicle issue and both shipment flows (`logs/staff-workspace-post-integration-sales-20261213-browser.log`). No backend rebuild occurred during browser suites.

## Manual checks

Use a separate browser profile from the customer account. Staff demo credentials refer to the existing seed, not newly issued real credentials.

| Account | Check after login |
| --- | --- |
| `demo_sales` | Workspace, online orders/POS/customer/payment tasks according to current grants; no Admin/Owner menu. |
| `demo_warehouse` | Inventory issue, receipts, shipments and count preparation; no independent Owner decisions. |
| `demo_accountant` | Payments, reconciliation, debts/cash and permitted count-cost confirmation; no sales-order confirmation unless granted. |
| `demo_tech` | Warranty and repairs; no unrelated privileged menus. |
| `demo_manager` | Granted operational/report tasks; direct `/management/orders` is denied when UC20 is absent. |
| `demo_owner` | Granted approvals and independently proven Owner workflows; no automatic UC60/61/Admin authority. |
| `demo_admin` | Granted account/RBAC/audit tasks; no automatic store-finance privileges. |

For each role, check `/account`, `/management`, one permitted tool, an unknown URL, a denied known route, reload and mobile menu keyboard behavior. Do not infer privileges merely from the seed account name: APIs and current grants decide.

## Remaining work

Phase 1 is the shared shell and account/navigation foundation. Phase 2 sales/accounting/warehouse screen polish and Phase 3 remaining business screens are not declared complete by these tests.

- Expired-hold confirmation still needs an explicit reviewed business error contract and customer/staff guidance; do not interpret all 409s as expiry or mutate orders from a frontend timer.
- Dedicated employee self-profile and full role names are unavailable in the current session projection. Existing employee administration remains permission-bound; no substitute/fake personal profile was added.
- Complete the missing account acceptance cases in [account-acceptance-matrix.md](account-acceptance-matrix.md), including actual email delivery and response-loss/double-submit scenarios.
- Per-UC/16-workflow acceptance, external bank verification, expense DDL approval and production deployment remain separate gates. No UC is promoted to VERIFIED here.
