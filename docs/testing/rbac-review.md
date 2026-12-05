# UC61 review verification (IN_PROGRESS)

Tests use the existing guarded local ecobike_test_codex_* database only. Assert
local host, database-name pattern and actual current_database before fixture
writes. No development mutations, reseed, migration or history deletion.
Graph fixture appends use one dedicated writer transaction and the exclusive
ecobike:rbac-graph advisory transaction lock. Never use session advisory locks
through pooled independent queries. Ordinary workers remain disabled.

Pure graph cases cover direct/transitive/diamond source attribution, no duplicate
effective permissions, input immutability, self/cross cycles and affected versus
unrelated roles, exact differently-sized IDs above2^53 and empty graphs.
Actual HTTP/PostgreSQL cases compare every returned role against the existing
recursive effective-permission SQL, native ordering/private projection, stable
revision and unchanged graph/audit counts; concurrent append after the role read
proves real read-only/repeatable-read isolation and a new revision on next read.
Other roles, inherited Admin grants without actual Admin, limited/revoked
sessions, client authority flags and unsupported mutation methods fail closed.

Component and real Chrome suites exercise exact roles/source labels, local
filtering/no writes, keyboard, reload, empty/no-match/missing/invalid role states,
controlled transport failure/recovery and real Manager denial. Five viewport
screenshots and full-page axe audits are required; do not claim visual QA until
actually observing the generated screenshots. Actual outcomes, durations and
implementation SHA must be recorded after the gates complete.

Current actual gates: root build PASS (uc61-review-label-build.log), main500.40kB;
the standard Vite chunk warning remains visible, threshold not raised. Final
components62/62 PASS (149.79s), strict test types PASS. Initial affected run
77/78 (245629.7569ms) failed because the fixture's user object shadowed its user
factory. Renamed only the fixture field; corrected new6/6 PASS (28484.471ms),
unchanged assertions. Original log uc61-review-focused-fixture-failure.log is
preserved; the72 existing affected cases passed in that original run.

Initial Chrome3/4 failed to locate the select by its exact label; the page
snapshot contained the control. Added an explicit stable aria-label to the
production select, retained the exact locator/timeouts and reran all4 cases.
Original log/trace archived in uc61-review-browser-label-failure.log and
test-results/uc61-review-initial-browser-failure. All4 final cases have reported
PASS; final runner exit0 confirms4/4 PASS (2.3m),0retry, uc61-review-browser.log.
Actually observed all5 final390/768/1024/1440/1920 screenshots: aligned table/
mobile rows, readable direct/source labels and four-digit dates, no page
overflow.7 full-page axe reports0violations/0incomplete archived in
test-results/uc61-review-final-reports. No nodes/rules or successful-flow console/
network errors excluded, no formal screen-reader certification. Owned app
servers10340/35948 stopped. Final compiled sequential combined post-integration
78/78 PASS (175059.4026ms),0fail/skip/cancel/todo,
uc61-review-post-integration.log, on unchanged application source. Guarded local
test DB/current_database and57 baseline tables reconfirmed, ordinary workers
disabled; no backend rebuild/browser mutation suite overlapped the test run.
Implementation: dfcae29d6a6c87084d973127090c5a230536af9d. Delivery links/status are
in the handoff/tracker. No fresh full424-case backend acceptance is claimed for
this read segment; the earlier full418 run belongs to UC64.

This is read-segment coverage, not acceptance of UC61 writes or full WF16. Do not
mark UC61 VERIFIED or infer cycle-safe mutation/Owner approval from a GET test.
