# UC62 verification (TESTED; full WF16 acceptance remains separate)

Only guarded local ecobike_test_codex_nguyen_finance_20261202 is used, with
current_database checked before fixture writes. Append new users/roles/profiles;
never reseed, mutate development, delete audit/session history or execute DDL.
Ordinary workers remain disabled; backend and browser writes are serialized.

Tests cover strict DTO/query/private projections, actual Admin versus inherited
UC62, self/last-Admin policy, pending verification protection, CSRF/stale/ABA,
exact replay/changed intent, late replay after unlock, multiple real sessions,
lock/login concurrency, cross-admin locks, audit rollback and post-guard logout.
The explicit last-Admin pure policy case does not fabricate an impossible valid
independent-Admin actor when no other active Admin exists. Real concurrent
cross-lock tests prove both actors cannot become LOCKED.

Initial root build PASS, main498.96kB. Component49/49 PASS (61.13s) and strict
test types PASS. Initial HTTP test helper omitted /status and returned404;
uc62-focused.log retained. Corrected helper uses the specified route; race
barriers now fail immediately if either individual request ends before reaching
its barrier, preventing a fixture hang. No assertion/timeout/security reduction.

Corrected focused initially44/45 PASS (112751.4947ms); login/lock race returned500.
Independent-fixture diagnostic reproduced the failure on run6:23514 from the
original ck_auth_sessions_3. BEGIN-time now() could predate a concurrent login's
session.created_at. Two new deterministic barriers pause after BEGIN, commit a
fresh real login, then resume account lock/password reset. Both failed on old
compiled code with the exact constraint (uc62-revocation-before-fix.log and
uc62-reset-before-fix.log), with no timing sleeps or relaxed assertions. Auth
revocation now uses clock_timestamp() in the shared repository and reset path;
no constraint/schema change, historical timestamp rewrite or request retry.

Corrected compiled affected49/49 PASS (102384.0784ms),0fail/skip/cancel/todo,
uc62-focused-clock-fixed.log: current UC62 units/HTTP/PG/deterministic clock fixes,
existing UC08 password recovery, UC46, login, permissions and transactions.
Root revocation build PASS (uc62-revocation-build.log), main499.00kB.
Initial real installed Chrome6/6 PASS (46.5s),0retry, uc62-browser.log.20 full-page
axe reports0violations/0incomplete archived test-results/uc62-browser-reports.
All15 generated screenshots actually observed: ACTIVE/LOCKED/list at
390/768/1024/1440/1920. Review caught awkward mid-word role wrapping in the
tablet/desktop table; scoped nowrap at621+ and consistent reload spacing polish
are added, with a discoverable FULL/UC62 link on the actual account landing page.
Final polished browser recheck remains pending; no old images used to claim the
new styling passed. No backend rebuild while the full regression is running.

Fresh complete compiled sequential backend393/393 PASS (909109.5964ms),
0fail/skip/cancel/todo, uc62-regression-full.log. Includes all original tests and
the current17 UC62/related revocation cases. No backend rebuild during this run;
ordinary workers disabled and shared DB mutation suites serialized.
Final root build PASS (uc62-final-build.log), main499.20kB. All197 compiled
backend JS files have the identical aggregate digest before/after that build;
no backend application change invalidates the complete393 gate. Final
components49/49 PASS (47.62s), strict test types PASS (uc62-components-final.log /
uc62-component-types-final.log).

Fresh polished installed Chrome6/6 PASS (46.9s),0retry (uc62-browser-final.log),
now entering administration through the real FULL/UC62 /account link. All15
final ACTIVE/LOCKED/list screenshots actually observed at390/768/1024/1440/1920:
role labels remain readable, checkbox/controls align, long IDs wrap and no page
overflow.20 final full-page axe reports0violations/0incomplete archived in ignored
test-results/uc62-final-reports. No rules/nodes excluded or successful-flow
console/network errors hidden. Formal screen-reader certification is not claimed.
Both owned test servers30708/6108 stopped. Baseline57 tables confirmed, no DDL,
development mutation, reseed, immutable-history cleanup or dependency changes.

The
browser suite includes real UC46
employment end -> UC62 lock/revoke -> unlock/new login, separate account/profile
digest proof, five widths, keyboard and stale/error/empty/denied states. Do not
infer visual acceptance before observing screenshots. Full UC62/WF16/project
acceptance is not inferred from code compilation or a successful HTTP response.
UC62's defined function is TESTED with the above evidence; full WF16 and formal
VERIFIED/project acceptance still require UC60/61/63/64 and remaining workflows.

Sourceb2634143db7a682be096486508475974e3177f87 and feature evidencea3a748b were
pushed and safely fast-forward integrated into codex/fullstack-integration.
Canonical compiled post-integration49/49 PASS (80539.8241ms),0fail/skip/cancel/
todo (uc62-post-integration.log), unchanged application source. Draft PR creation
returned GitHub connector403 Resource not accessible by integration; gh CLI is
not installed. Normal Git push succeeds; no PR URL or main merge is fabricated.
