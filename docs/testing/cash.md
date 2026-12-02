# UC43 verification

Local isolated PostgreSQL: `ecobike_test_codex_nguyen_finance_20261202`; current_database is confirmed before fixture writes. The schema remains unchanged. The temporary UC43 cash fixtures use a unique operation prefix and are removed only from the confirmed test database after testing.

`backend/test/cash.integration.test.cjs`: HTTP/PostgreSQL 1/1 PASS. Covers anonymous/customer denial, invalid filters, invalid and reversed dates, Vietnam midnight boundaries, exclusion of drafts from posted totals, account/direction filters, negative net, more than 20 entries with non-overlapping pages, empty later page and unchanged transaction count after GETs.

`frontend/test/e2e/debts.spec.ts`: Chrome 1/1 PASS for supplier debt payment → exactly one cash entry → cash ledger UI → debt history. Five-width overflow checks pass (390/768/1024/1440/1920px). Sổ thu chi screenshots at 390px and 1440px were viewed. Backend/frontend builds pass. Full UC43 acceptance is pending manual posting, closed periods and linked reversals.

Sequential backend regression including UC43: **104/104 PASS**, zero failures/skips, 203968ms. After adding the year-zero date validation, backend rebuild and targeted UC43 test passed 1/1 again; the full regression preceded that small validation change. Local output is in ignored `finance-regression.log`. Test servers were stopped after the Chrome check.
