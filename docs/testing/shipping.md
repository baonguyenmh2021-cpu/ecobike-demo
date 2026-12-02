# UC32 verification checkpoint

Database: `ecobike_test_codex_nguyen_finance_20261202`; current_database is asserted before fixtures. No schema changes or writes to ecobike_db.

Backend/frontend builds pass. Targeted HTTP/PostgreSQL test (`node --test test/shipping.integration.test.cjs` in backend with the isolated DB environment): 1/1 PASS after fixing ambiguous SQL parameter casts. It exercises anonymous/customer denial, CSRF, invalid keys, unknown extra source fields, refusal before picking, actual UC28 stock issue, concurrent create retries, conflicting keys, duplicate source refusal, invalid/stale transitions, failure reason, retry and delivery. Order payment remains UNPAID, no cash entry is added, cod_collected remains null and inventory stays unchanged after issue. Inbound rejects an unapproved PO, then accepts approved PO handoff/delivery without receipt, debt or stock mutation.

Chrome shipping.spec.ts --workers=1: 1/1 PASS after separating the status label from failure text in the UI. Flow: warehouse login → actual UC28 issue via API → UI shipment creation → handoff → failure with proof/reason → retry → delivery. SQL verifies DELIVERED/UNPAID and unchanged stock, with no payment for the order. Five-width overflow checks pass (390/768/1024/1440/1920px); 390/1440px screenshots were viewed. The earlier UI assertion failure is not counted as PASS.

Pending: broader state/pagination/accessibility/rollback coverage, inbound quantity/QC integration, recovery workflows, vehicle/warranty activation and full WF01/WF03 acceptance. UC32 remains IN_PROGRESS.

Final sequential backend regression including UC32: **106/106 PASS**, zero failures/skips, 116905ms. Final frontend build passes after the UI status-label fix. Browser verification servers were stopped. Raw regression output is retained locally in ignored finance-regression.log.

Inbound partial-arrival follow-up: targeted HTTP/PostgreSQL shipping tests pass 2/2. Added coverage for repeated partial arrivals, concurrent identical-key replay, changed proof with reused key, blocking duplicate active inbound shipments, partial list filtering, immutable proof history, null delivered_at until final delivery, stale partial event after final delivery, and no receipt/PO/inventory/cash mutation. Outbound partial delivery is rejected. Chrome shipping tests pass 2/2 after correcting the filter label/select association; the initial selector timeout is not counted as PASS. Both outbound and inbound partial → complete flows run against real APIs/PostgreSQL. Partial-arrival screenshots at 390/1440px were viewed and five-width overflow checks pass. Final backend/frontend builds pass. Test servers were stopped after the browser check.

Final sequential backend regression after this follow-up: **107/107 PASS**, zero failures/skips, 200033ms, on the same isolated test database. Regression output is retained in ignored finance-regression.log.
