# UC24 test evidence

- Isolated database: `ecobike_test_codex_6d74e745`, confirmed by `/api/health/database` before browser writes. Existing `ecobike_db` was not migrated or used by the test runner.
- Backend integration: anonymous access, CSRF, reason validation, creation without account or phone based merge, concurrent same-key retry, conflicting key reuse, search and pagination, detail, guest edit, linked account edit rejection, and audit reason. Full backend suite: **83/83 PASS**.
- Chrome Playwright: staff login, live management table, five widths (390, 768, 1024, 1440, 1920px) without page overflow, guest creation and edit verified in PostgreSQL, audit row, and linked account read only state. Full browser suite: **13/13 PASS**.
- Production build: **PASS**. Screenshots `frontend/test-results/management-customers-390.png` and `management-customers-1440.png` were observed. Table, pagination, form, sidebar, spacing and text hierarchy were legible at both widths. The mobile table scrolls within its own region.

UC24 remains **IN_PROGRESS**: the complete workflow and acceptance cases have not been verified.
