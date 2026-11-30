# UC13 test evidence

- Local isolated PostgreSQL: `ecobike_test_codex_6d74e745`; browser checks the health database name before writes. Existing `ecobike_db` is untouched.
- Backend tests: generic response for unmatched order/email, no outbox for mismatch, encrypted purpose-bound OTP, wrong code, one-time use, send-cap reset after a day, order-bound 15-minute access cookie, another order denied, account owner allowed and unrelated customer denied. The tracking response excludes internal vehicle serial fields. Full backend regression: **89/89 PASS** after the send-cap follow-up.
- Chrome browser: guest requests a challenge, uses the queued encrypted test notice, verifies, sees only the scoped order and checks page overflow at 390, 768, 1024, 1440 and 1920px. Full Chrome regression: **16/16 PASS** with one worker. Screenshots `frontend/test-results/order-tracking-390.png` and `order-tracking-1440.png` were observed.

Real email delivery, production abuse controls, order cancellation and full workflow acceptance still lack evidence. UC13 remains IN_PROGRESS.
