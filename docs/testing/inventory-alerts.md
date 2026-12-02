# UC29 monitoring verification — 2 December 2026

Scope: live monitoring, internal notification episodes and existing stock-writer integration; not complete WF03 acceptance.

- Backend/frontend production build: PASS.
- Earlier monitoring-only regression: **108/108 PASS**, zero failures/skips (182506ms). See the notification follow-up below for the later gate.
- `backend/test/inventory-alerts.integration.test.cjs`: PostgreSQL + HTTP 1/1 PASS. Covers unauthenticated/unauthorized access, invalid/duplicate filters, literal search, pagination without duplicates, SKU-specific arithmetic (10−4−3=3 against minimum 5), equality/zero-threshold exclusions, missing inventory separation, empty pages and no GET writes to inventory/notifications/PO/audit. Negative-stock writes are rejected by the existing check constraint; no constraint is disabled. Defensive classification of corrupt negative rows is not exercised against PostgreSQL because baseline constraints forbid creating them.
- `frontend/test/e2e/inventory-alerts.spec.ts`: installed Chrome 1/1 PASS with actual API/PostgreSQL stock fixtures. Exercises search, state filter, empty result, explicit retry, error recovery and keyboard focus. Only the 503 error-state check intercepts a request; stock assertions use the real backend.
- Widths 390, 768, 1024, 1440, 1920: document overflow checks PASS. Screenshots `test-results/inventory-alerts-390.png` and `test-results/inventory-alerts-1440.png` were actually viewed. Mobile rows preserve each quantity label. No page JavaScript errors observed. This is not a comprehensive accessibility certification.

Fixtures guard local host/database naming, verify `current_database()` before writes, and clean only their own product IDs. Database: `ecobike_test_codex_nguyen_finance_20261202`; `ecobike_db` is untouched. No schema/seed changes.

## Notification follow-up

- Final backend/frontend builds PASS. After fixing numeric pagination, full sequential backend/PostgreSQL regression **112/112 PASS**, zero failures/skips (336951ms). The earlier targeted group passed 11/11 before the final pagination correction; the final full run includes all of those tests and the strengthened expiry/pagination assertions.

- Added `backend/test/inventory-alert-worker.test.cjs`: bounded paging, failed-SKU retry without skipping, cursor reset, opt-in scheduling and awaited shutdown. These scheduler tests use controlled dependencies rather than claiming timed PostgreSQL delivery.
- Added `backend/test/stock-notifications.integration.test.cjs`: actual PostgreSQL/HTTP checks for eight concurrent scans producing one OPEN notification, immutable opening snapshots, recovery, a new episode after recovery, missing-stock invalidation, atomic rollback of both stock and notification, and permission/filter/read-only behavior. The real worker's transaction path is exercised against PostgreSQL with candidate selection scoped to the test SKU. UC28's actual HTTP issue/replay creates exactly one notification.
- Checkout regression adds a below-minimum fixture: replacing an expired hold without a committed stock recovery retains the original episode; the expiry sweeper then resolves it. Existing cancellation tests remain enabled. Audit rows remain immutable; an initial fixture-cleanup failure was corrected by retaining audit records, without modifying triggers.
- Initial full follow-up regression was 111/112: the retained UC32 listing assertion exposed lexical ID ordering at the 99/100 boundary. Source IDs are now qualified before casting in shipment, live-stock and notification pagination. The same alias issue in cash/invoice timestamp tie-breaking was corrected. Pagination assertions were strengthened; no assertion was removed or weakened.
- Chrome checkout now verifies a real checkout hold produces one persisted alert, then warehouse login, navigation to history and OPEN filtering. Both `checkout.spec.ts` and `inventory-alerts.spec.ts` passed (2/2). Stock history screenshots at 390px and 1440px were actually viewed; overflow checks passed at all five widths. No page JavaScript errors observed. This does not claim a full procurement workflow or comprehensive accessibility audit.
- After the numeric-order fix, Chrome checkout + stock monitoring + shipping passed **4/4** against the rebuilt backend (23.8s). Existing handoff/failure/retry, inbound partial delivery and cash/stock invariants remain covered.

UC31 proposal integration, deployed worker activation and full WF03 acceptance remain pending. No VERIFIED claim. Test worker activation is opt-in; no writes to the development database occurred.
