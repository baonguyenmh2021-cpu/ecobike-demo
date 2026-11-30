# Customer profile test checkpoint

Backend regression: 82/82 PASS on isolated `ecobike_test_codex_6d74e745`.
`backend/test/customer-profile.integration.test.cjs` covers anonymous denial,
staff RBAC denial, CSRF rejection, unknown fields, own name update, unchanged
email before challenge confirmation, bad OTP, one-time verification and login
using the new address.

Chrome Playwright regression: 12/12 PASS with frontend and backend on separate
origins, both connected to the isolated PostgreSQL database. The UC09 browser
test edits the customer name, verifies the new email and checks database state.
It measures 390, 768, 1024, 1440 and 1920px for horizontal overflow. Profile
screenshots at 390 and 1440px were visually inspected. No real SMTP account was
used; the browser test decrypts only its isolated test outbox fixture.
