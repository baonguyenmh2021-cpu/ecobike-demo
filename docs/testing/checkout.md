# UC11 test evidence

- All database writes run against local `ecobike_test_codex_6d74e745`, never `ecobike_db`. Browser tests verify the backend and proxy health database names before writing.
- Backend integration covers two concurrent checkouts for the final unit (only one succeeds), `PLACED`/`UNPAID` and `HELD`, reservation quantity, UUID key replay, required online receiver email, invalid address, stale price quote rollback, lazy expired hold release, periodic sweep release once, missing production policy rejection, and unchanged stock on quote conflict. Full backend regression: **87/87 PASS**.
- Browser Chrome follows product detail → cart → quote → checkout → PostgreSQL order/reservation and checks 390, 768, 1024, 1440 and 1920px for overflow. Full Chrome regression: **15/15 PASS** with one worker; the targeted checkout browser test passed again after per-line tax allocation. Screenshots `frontend/test-results/checkout-390.png` and `checkout-1440.png` were observed.

The production tax/shipping policy is not approved, and UC12/UC13/UC23 plus full workflow acceptance are still missing. UC11 is IN_PROGRESS, not VERIFIED.
