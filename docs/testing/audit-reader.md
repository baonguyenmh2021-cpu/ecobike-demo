# UC64 defined-function verification (TESTED; full WF16 IN_PROGRESS)

Guarded local ecobike_test_codex_nguyen_finance_20261202 only. Assert local host,
name and current_database before fixture writes. No development mutation,
reseed, DDL, audit/history deletion or disabled security/constraints. Ordinary
workers disabled; shared-DB backend and browser mutation suites serialized.

Affected compiled sequential72/72 PASS (191840.9571ms),0fail/skip/cancel/todo,
uc64-focused.log:25 UC64 cases (21 query/date/bigint units +4 actual PG/HTTP),
plus47 existing account/employee/auth/permission/transaction cases. Tests cover
Vietnam midnight/exclusive-end/leap dates, native differently-sized >2^53 IDs,
exact totals/pages/limits/filters, unknown metadata, nested/scalar/large private
payloads, immutable source hashes/counts, actual versus inherited Admin, limited/
revoked/other roles, unsupported mutation routes and a concurrent append after
count. Real SHOW checks prove one repeatable-read/read-only transaction; the
first response excludes the append and the next sees it. No JSON secrets/costs
or arbitrary actor usernames are projected.

Component55/55 PASS (108.55s), uc64-components-fixed.log. Initial exact-ID test
exposed a table cell combining ID/time; ID now has its own span and timestamp
uses semantic time/dateTime, preserving the exact assertion. Strict test types
initially rejected an unsupported ByRole exact option; removed that option while
retaining its exact string-name matcher. Original logs are preserved; actual
final type and polished frontend results are recorded below.

Initial installed Chrome5/5 PASS (35.2s),0retry, uc64-browser.log. Real existing-
account fixtures ->25 actual UC62 decisions ->UC64 metadata read, exact actor/
action/entity/ID filtering, paging/limit, >2^53 ID and unknown-name masking,
payload canary absent from API/DOM, source digest unchanged, keyboard and five
widths. Empty/invalid/recovery/Manager denial are real states. Initial screenshot
observation found mid-word action wrapping; frontend now uses underscore break
opportunities, four-digit years and clearer note spacing.

Final root build PASS (uc64-final-build.log), main499.79kB. Final component55/55
PASS (146.65s), strict types PASS (uc64-components-final.log /
uc64-component-types-release.log). Final actual installed Chrome5/5 PASS (1.5m),
0retry (uc64-browser-final.log), same original assertions. All5 polished
390/768/1024/1440/1920 screenshots actually observed: readable action boundaries,
four-digit years, aligned controls, no page overflow.8 full-page axe reports
0violations/0incomplete archived test-results/uc64-final-reports; no excluded
nodes/rules or ignored successful-flow console/network errors. Formal
screen-reader certification is not claimed. Owned servers30904/2716 stopped.
Fresh complete compiled sequential backend418/418 PASS (1701278.2807ms),
0fail/skip/cancel/todo (uc64-regression-full.log). All normal workers were off;
no backend rebuild or shared-DB browser mutation suite overlapped this run.
Preflight confirmed the guarded existing test database and57 baseline tables.
Source delivery and post-integration evidence are recorded in the handoff and
tracker using the actual implementation SHA.

No VERIFIED/full WF16 claim from compilation/HTTP200 or these isolated read
tests. UC60/61/63 and the original complete staff/security workflow remain
separate work. Test fixtures are not acceptance of unimplemented account creation.
