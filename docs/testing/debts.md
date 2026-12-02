# UC40 verification checkpoint

The UC40 API and management list use real `debts`, `customers` and `suppliers` data and have local validation for page, party, status and overdue filters. UC41 adds the supplier payment transaction and UI action with idempotency and an atomic cash link. Backend and frontend production builds pass in the review worktree. PostgreSQL integration, browser E2E and WF13 acceptance remain pending an isolated `ecobike_test_codex_nguyen_*` database and must be run before `TESTED` or `VERIFIED`.
