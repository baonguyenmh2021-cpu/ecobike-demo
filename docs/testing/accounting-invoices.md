# UC38 verification checkpoint

Isolated local PostgreSQL: `ecobike_test_codex_nguyen_finance_20261202`, current_database confirmed before fixtures. Baseline schema unchanged; development ecobike_db was not written.

Backend/frontend production builds pass. Targeted PostgreSQL/HTTP tests UC22+UC38 pass 2/2. UC38 covers anonymous/customer denial, invalid filters/pages, missing IDs, 22 documents across non-overlapping pages, adjustment filtering, snapshot order-code search after live-order mutation, VAT/discount values, hidden internal operation fields, parent linkage, empty later pages, forbidden issuance for the accountant and unchanged invoice rows after reads.

The browser test exposed an existing UC22 code collision: imported/seeded invoice codes can differ from their row IDs. Issuance now reserves another sequence value when INV<id> already exists, preserving the existing document. UC22 regression deliberately reserves a conflicting imported code, then confirms concurrent identical-key issuance succeeds once without modifying that document.

Chrome `invoices.spec.ts --workers=1`: 1/1 PASS after the fix. Covers UC22 original and adjustment issuance, accountant UC38 search, adjustment detail and parent navigation. Five-width overflow checks pass (390/768/1024/1440/1920px); accounting-list screenshots at 390 and 1440px were viewed. The print button is visible; actual printed/PDF output is not certified by this test. Complete invoice workflow acceptance remains pending.

Sequential backend regression including UC38 and code-collision regression: **105/105 PASS**, zero failures/skips, 270444ms. After rejecting repeated query parameters, final backend/frontend builds and UC22+UC38 targeted tests pass 2/2 again. The full regression preceded that small query-validation change. Test servers were stopped after browser verification. No baseline schema or development data changed.
