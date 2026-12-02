# Finance review — 2 December 2026

Work continues in `codex/fullstack-integration` under Nguyên following the user's decision to use one coding session. Prior parallel assignments are historical.

Local backend credentials were found in ignored `backend/.env`. Created and seeded `ecobike_test_codex_nguyen_finance_20261202`; verified the connection before fixture writes. Never wrote to `ecobike_db`.

Fixed the UC40 list alias, UC41 permission, cash/debt retry join, concurrent idempotency and changed-payload rejection. Added atomic audit events. The payment UI retains the same operation key after a network failure and rejects overlapping submissions.

Backend/frontend builds pass. Latest sequential backend regression: **103/103 PASS**, zero failures/skips, including UC39 and HTTP/PostgreSQL UC40/41. Chrome debt payment E2E passed 1/1 and again 1/1 after correcting mobile menu wrapping. Five viewport overflow checks pass; 390px/1440px screenshots were viewed, and the corrected 390px screenshot was viewed again. See `docs/testing/debts.md`. The previous missing-credential blocker is resolved on this machine.

Debt list pagination and UC41-only payment button are implemented. Next: source-document and ledger consistency checks, payment evidence handling, broader exception-flow coverage and full WF13 acceptance. UC39/40/41 remain IN_PROGRESS. Preserve unrelated local context and `.gitkeep` changes when staging.
