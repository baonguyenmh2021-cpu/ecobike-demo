# UC28 test evidence

- Backend and frontend production builds passed. Isolated PostgreSQL backend regression after the serial-display and multi-line follow-up: **98/98 passed**.
- Isolated PostgreSQL integration tests use `ecobike_test_codex_6d74e745`, verify `current_database()` before mutations, and cover anonymous/customer denial, permission, CSRF, concurrent accessory issue, retry idempotency, quantity changes, movement and COGS, vehicle serial assignment and actual cost.
- All three UC28 integration tests passed in the final backend regression. The third verifies that a two-line order stays `CONFIRMED` after the first issue and becomes `PICKED` after the second. The vehicle case verifies the API returns the real frame number.
- Live Chrome E2E used a Vite proxy to the real backend and the isolated PostgreSQL database. The warehouse user issued a confirmed accessory through the management UI; order reached `PICKED`. Five widths (390, 768, 1024, 1440, 1920) had no horizontal overflow. List and detail screenshots at 390 and 1440 were captured; 390 list and detail and 1440 detail were visually inspected after the Vietnamese status labels. Full cross-origin Chrome regression: **20/20 passed**. An earlier run timed out while taking ten catalog screenshots; that visual test now has a 90-second limit with all assertions intact. The orphan hold from the earlier interrupted UC28 browser run was removed from the isolated test database after checking its state; no development data was touched.
- UC28 remains `IN_PROGRESS`: repair parts, multi-vehicle line design, UC32 handoff and full workflow acceptance are outstanding. Expiry and pre-issue cancellation release are covered by UC11/14 tests; warehouse release of a confirmed order requires the cancellation workflow. No development database or baseline schema was changed.

## Follow-up — 2 December 2026

- Vehicle browser E2E now selects a real serial, issues it, verifies the frame number on screen and the `ALLOCATED` link in PostgreSQL. The targeted UC28 browser suite passed **2/2**. The 390px and 1440px screenshots were inspected, and five widths had no horizontal overflow.
- Full cross-origin Chrome regression after the follow-up: **21/21 passed**. The time-dependent temporary-account browser fixture now creates its own fresh test user on the verified isolated database; assertions were not reduced.
