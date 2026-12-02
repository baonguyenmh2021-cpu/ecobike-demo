# Finance review — 2 December 2026

Work continues in `codex/fullstack-integration` under Nguyên following the user's decision to use one coding session. Prior parallel assignments are historical.

Local backend credentials were found in ignored `backend/.env`. Created and seeded `ecobike_test_codex_nguyen_finance_20261202`; verified the connection before fixture writes. Never wrote to `ecobike_db`.

Fixed the UC40 list alias, UC41 permission, cash/debt retry join, concurrent idempotency and changed-payload rejection. Added atomic audit events. The payment UI retains the same operation key after a network failure and rejects overlapping submissions.

Backend/frontend builds pass. Latest sequential backend regression: **103/103 PASS**, zero failures/skips, including UC39 and HTTP/PostgreSQL UC40/41. Chrome debt payment E2E passed 1/1 and again 1/1 after correcting mobile menu wrapping. Five viewport overflow checks pass; 390px/1440px screenshots were viewed, and the corrected 390px screenshot was viewed again. See `docs/testing/debts.md`. The previous missing-credential blocker is resolved on this machine.

Debt list pagination and UC41-only payment button are implemented. Next: source-document and ledger consistency checks, payment evidence handling, broader exception-flow coverage and full WF13 acceptance. UC39/40/41 remain IN_PROGRESS. Preserve unrelated local context and `.gitkeep` changes when staging.

Follow-up: supplier payments now verify source existence and supplier ownership for purchase orders/goods receipts, require an active employee, and reject paid-amount or linked-cash discrepancies before writing. Partial payment status is PARTIALLY_PAID. PostgreSQL coverage includes missing/wrong-party sources, ledger/cash mismatch and the goods-receipt path. Targeted test passes 1/1. Chrome retest passes 1/1 after fixing its premature SQL read: it now waits for POST 201 and rendered PAID. External proof of actual payout, complete source lifecycle validation and WF13 acceptance are still pending.

Final backend regression on this follow-up: 103/103 PASS, zero failures/skips (281318ms). Backend build and Chrome 1/1 retest pass. Development servers started for this verification have been stopped.

Debt detail/history is now available at GET `/api/debts/:id?page=1` (UC40) and `/management/debts/:id`. It provides party/source, amounts, due date, paginated payments, recording user and linked cash entry, plus a ledger consistency warning. One SQL snapshot covers history and totals. Latest backend regression including this change: 103/103 PASS (207569ms); targeted HTTP/PostgreSQL 1/1, Chrome 1/1, backend/frontend builds PASS. History screenshots at 390/1440px were viewed, and five-width overflow checks pass. External payout evidence and full WF13 acceptance remain pending.

UC43 read slice: GET `/api/cash` and `/management/cash` show source-linked cash entries, account/direction/[from,to) date filters, pagination and posted inflow/outflow/net. This slice never posts cash. Backend/frontend builds pass; sequential backend 104/104 PASS (203968ms), followed by targeted UC43 1/1 PASS after year-zero date validation. Chrome 1/1 PASS verifies debt payment → one cash entry → ledger UI → debt history. Cash screenshots at 390/1440px were viewed and all five overflow checks pass. UC43 remains IN_PROGRESS pending manual source-backed posting, period closure, linked reversals and WF13 acceptance. Tracker now has 26 IN_PROGRESS and 38 NOT_STARTED UCs.
