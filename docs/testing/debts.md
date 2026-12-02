# UC40 verification checkpoint

Backend and frontend builds pass. Tests used `ecobike_test_codex_nguyen_finance_20261202`, created from the baseline schema and seed after confirming `current_database()`. Credentials were loaded locally without printing them; `ecobike_db` was not changed.

`backend/test/debts.integration.test.cjs` passes 1/1 with real PostgreSQL: list SQL, UC41 permission metadata, simultaneous identical-key requests, conflicting payload, overpayment rollback, decimal amounts, linked cash rows and audit events. It creates a new supplier and purchase source on each run.

Latest sequential backend regression (`node --test --test-concurrency=1`, with the isolated DB environment): **103/103 PASS**, zero failures/skips, 146216ms. Earlier fixture reuse and concurrent rebuild failures were resolved before this clean run. Output is retained locally in ignored `finance-regression.log`.

Follow-up: the PostgreSQL test now also exercises HTTP anonymous/customer denial, CSRF, invalid keys, invalid amounts, invalid filters and a successful payment through the controller. Targeted HTTP/PostgreSQL run: 1/1 PASS.

Chrome E2E (`debts.spec.ts --workers=1`) passed 1/1, then passed 1/1 again after correcting mobile menu wrapping. The test follows accountant login, the real debt list, payment submission and SQL verification of exactly one linked cash entry. Overflow checks passed at 390/768/1024/1440/1920px. Screenshots at 390px and 1440px were viewed; the corrected 390px screenshot was viewed again. No browser page errors were recorded.

UC40/41 remain IN_PROGRESS pending source-document validation, evidence handling, complete exception-flow coverage and WF13 acceptance.

Source/ledger follow-up: new PostgreSQL assertions reject missing purchase sources, sources owned by another supplier, a paid_amount mismatch and a cash amount mismatch, then accept a goods receipt linked to the same supplier. Targeted test passes 1/1. Partial payments now use the documented PARTIALLY_PAID status. The Chrome test waits for POST 201 and rendered PAID before checking SQL; after correcting the earlier premature read, retest passes 1/1. Final sequential backend regression after these source/ledger changes: **103/103 PASS**, zero failures/skips, 281318ms. External payment evidence and complete WF13 acceptance remain pending.

Debt detail/history follow-up: backend/frontend builds pass. HTTP/PostgreSQL coverage checks customer denial, unknown ID, invalid page/query, empty history, newest payment first, recording username/cash status, ledger warning and later empty page. Targeted test passes 1/1. Chrome E2E passes 1/1 for list → payment → detail history and verifies SQL cash posting; history overflow checks pass at five widths and its 390/1440px screenshots were viewed. No screenshot claim is made for untested exception states.

Final sequential backend regression with detail/history included: **103/103 PASS**, zero failures/skips, 207569ms, on `ecobike_test_codex_nguyen_finance_20261202`. Frontend/backend builds pass. Development servers used by the Chrome check were stopped afterward.
