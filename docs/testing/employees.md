# UC46 verification scope

Isolated existing ecobike_test_codex_nguyen_finance_20261202 only, guarded local
host/name/current_database before fixture writes; no reseed/schema/dev mutation.
Ordinary pricing/inventory/hold workers disabled. Fixtures append independent
staff users/profiles; no audit/history deletion. User/account comparisons use
digests so a failing assertion cannot dump password hashes/session material.

Backend units cover DTO privilege-field injection, search/ID/filter validation,
caller-client permission composition, revoked/limited/wrong-identity rejection.
Real PG/HTTP covers private role scope/candidates, literal filtering/native page
rules, exact retry and changed intent, unique profiles/codes, working-status
change with unchanged user/role/password/sessions, CSRF/stale/conflicting fields,
concurrent revision and same-key saves, inactive actor denial, audit rollback and
retry. A real advisory barrier pauses a write after request guard; actual logout
revokes its fresh fixture actor session before it resumes. Write401, unchanged
revision, no fabricated logout/forced request retry.

Initial focused compiled backend28/28 PASS (42070.7023ms),0fail/skip/cancel/todo
(uc46-focused.log), including prior login/password/permission/transaction cases.
Initial components42/42 PASS (38.26s), strict types PASS. Another UI-permission
component case is added for final43-case gate. Initial build type-union error was
fixed by explicit typed caller-client/database branches, not a cast/bypass;
failed uc46-build.log retained. Root release build PASS, main498.38kB; both new
pages are lazy loaded to preserve bundle budget.

Final components44/44 PASS (81.65s), strict test types PASS. The extra case
ensures a new draft clears a previous success notice before a later failed save.
Full backend374/374 passed before live-clock hardening. The subsequent release
run passed369 and had one file-level UC40 process failure before its cases;
original uc46-regression-release.log is retained. Isolated UC40 diagnostic7/7
PASS (40703.332ms). Its fixture now sets abortOnError:false so Nest startup
errors propagate to node:test instead of terminating the worker silently with
logger:false; no startup/request retry, assertion removal or security bypass.
The first process exit's underlying cause remains unknown. A fresh complete TAP
run (uc46-regression-delivery.log) independently passed376/376
(1297855.5133ms),0fail/skip/cancel/todo, including all7 UC40 cases. This final
regression result is not inferred from the isolated retry.

Both real advisory-barrier expiry cases pass: session valid at transaction BEGIN
but expired at resume must401 for absolute and idle deadlines, leaving revision
unchanged. No sleeps or relaxed timeout. Fresh root delivery build PASS,
main498.38kB. Prior Chrome2/2 PASS (38.4s),15 full-page axe reports with zero
violations/incomplete archived in ignored test-results/uc46-pre-delivery-reports.
Fresh current-code Chrome4/4 PASS (1.4m),0retry (uc46-browser-hardened.log),
real API/guarded PG. All12 final screenshots actually observed: detail/list at
390/768/1024/1440/1920 and create at390/1440; no page overflow, readable wrapped
IDs, consistent navigation/forms and explicit working/account states. Real
Tab/Enter save, unchanged account digest and empty/invalid/recovery/denied states
pass.15 full-page axe reports0violations/0incomplete archived in ignored
test-results/uc46-delivery-reports. No rules/nodes excluded; no console/network
errors ignored in the real write flow. This is not formal screen-reader certification.

An earlier current-code run failed the Tab focus assertion and timed out during
the final axe call in a combined multi-state case; trace/context retained under
test-results/uc46-delivery-failed-artifacts. A direct installed-Chrome focus probe
showed SELECT -> TEXTAREA. The final suite adds a focused-select assertion before
Tab plus target diagnostics and keeps the textarea/button/keyboard assertions.
Independent error/denied cases now isolate the original state checks within the
unchanged30s per-case budget; no timeout increase or assertion removal. Final
focus diagnostics prove TEXTAREA/documentFocused:true. The earlier intermittent
focus cause was not independently established; retain evidence for recurrence.
Both owned test servers stopped. Read-only schema check:57 baseline tables,
zero proposed expense tables; no development mutation or DDL/reseed.

Canonical post-integration compiled sequential employee/auth/permission/
transaction/receipt-debt37/37 PASS (78368.1347ms),0fail/skip/cancel/todo
(uc46-post-integration.log), unchanged application source, no rebuild during
tests. Source2aa30f5dd7c824a3bc58822c1742c28f262f4e4d; feature pushed and safely
fast-forward integrated. Draft PR creation returned GitHub connector403
Resource not accessible by integration; normal Git delivery remains available.

UC46/WF16 overall remains IN_PROGRESS: Admin UC60/62..64 and sensitive-role UC61
approval workflow are not implemented by this employee-profile slice. Employee
INACTIVE is not account LOCKED. No VERIFIED or full offboarding acceptance.
