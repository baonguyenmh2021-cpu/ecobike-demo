# Order hold guidance and recovery

Source: [bf06f95](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/bf06f95c43245452b884534aed34340cbfd79a7e).

## Behavior

- Pending orders show the retained deadline, approximate remaining time, near-expiry warning and an explicit expired state. The warning appears before the main order fields on both staff and customer detail pages.
- Staff confirmation is disabled during loading/submission, when the displayed deadline is invalid/expired, or when an error requires a fresh read. No automatic confirmation, extension, cancellation, release, refund or retry is introduced.
- The display clock uses HTTP Date plus monotonic elapsed time when available; otherwise it uses the device clock. HTTP Date is second-resolution and not always exposed cross-origin, so the countdown is guidance only. Backend checks remain authoritative.
- A 409 triggers one read, not another mutation. Only retained deadline data determines the expiry banner; unrelated 409s keep their original error. A successful confirmation response is retained if the subsequent detail read fails. A lost response requires a read before another action.
- Read failures have retry controls; failed list reads no longer display a misleading zero count. Order/payment/reservation labels and next-step copy are readable without internal UC names. Money keeps exact decimal strings.
- Superseded reads/cancellation callbacks cannot update a different order or invalidate a newer session. Global logout behavior and backend ownership/CSRF checks remain intact.
- No API response/body/error-code contract or database schema changed. The backend's existing generic 409 remains for other business conflicts; a more specific server error catalogue requires separate review.

## Evidence

- Root build PASS before the final visual placement; full component suite **27 files, 141/141 PASS**, 133.58s. After adding response-loss coverage and final placement, targeted order suite **14/14 PASS** plus strict types. Do not count this as a fresh full 142-test run.
- First Chrome sweep: **14/17 PASS**; the new fixture initially violated `expires_at > created_at`, and two confirmation tests found duplicate live-status messages. Fixed the fixture's creation time and the UI's live announcement, preserving schema constraints and assertions. Evidence retained in `logs/order-hold-20261213-run1-failures.log` and `test-results/order-hold-run1/`.
- Complete corrected sweep: **17/17 PASS**, 2.0m (`logs/order-hold-20261213-browser.log`): auth, cart, checkout, customer session, inventory issue, history, expired holds, guest tracking, payments, shipping and staff confirmation.
- After visually moving the expiry warning above the details and correcting expired-order next-step copy: focused Chrome regression **5/5 PASS**, 1.1m (`logs/order-hold-final-20261213-browser.log`); customer session, expired staff/customer order, tracking and valid confirmation.
- New expiry E2E audits both pages at **390/768/1024/1440/1920**, with zero Axe violations/overflow and no unexpected page/console/HTTP/network errors. Directly observed final staff/customer 390 and customer 1440 screenshots; earlier staff 1440 also observed. Evidence: `test-results/order-hold-{staff,customer}-*.png`.
- PostgreSQL snapshot verifies that opening/reloading the expired order and the rejected direct confirmation leave its status, payment status, reservations, inventory counters/version and order-audit count unchanged. A UI request counter verifies no browser confirmation was submitted; the explicit API bypass attempt is separately asserted to return 409.
- Fixtures are created on one guarded transaction in the isolated local test DB; all workers disabled. Existing stock is reserved with a corresponding fixture reservation, with physical stock/ledger unchanged. No development mutation, DDL, history deletion or SMTP delivery.

- Post-integration root build PASS; Chrome expiry/payment/staff-confirmation **3/3 PASS**, 22.6s (`logs/order-hold-post-integration-20261213-browser.log`). Owned temporary servers stopped.

## Manual script

1. In the customer browser, open the detail of an owned pending order. Check deadline, payment/fulfillment information and next-step guidance.
2. In a separate browser profile, sign in as authorized sales staff and open that exact order. A current eligible order can be confirmed according to the existing payment/hold rules.
3. For an already expired order, confirm the prominent warning and disabled confirmation button. Reloading must not cancel the order, release stock or create payment/refund records. Do not alter development timestamps to simulate expiry.
4. Confirmed orders must not later be called expired solely because their historical pre-confirmation deadline has passed.
5. During a network failure, retain the visible last-known state and read it again after recovery. Do not repeatedly click business actions to infer whether a previous request committed.

Remaining: actual bank/email verification, the complete per-UC acceptance matrix, further accounting/warehouse/POS screen polish and missing account-network scenarios. This slice does not promote any UC to VERIFIED.
