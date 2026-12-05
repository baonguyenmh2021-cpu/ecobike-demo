# WF16 — employees, staff accounts and permissions (IN_PROGRESS)

Current UC46 slice: existing concrete staff account -> Manager finds unlinked
account -> create working profile -> search/current snapshot -> revision-bound
profile update/reason -> atomic employee/audit -> readonly linked account state.
INACTIVE profile with ACTIVE login surfaces pending Admin coordination. Manager
never creates credentials, changes roles or locks/unlocks user/session records.

Same-client session/permission revalidation follows sorted user/employee locks;
replays cannot reuse stale authorization or overwrite newer profile changes.
Immutable original audit intent and history are preserved.

UC62 now implements actual concrete Admin account search/detail and confirmed
revision-bound lock/unlock, atomic auth-owned session revocation and audit.
UC46 working INACTIVE remains independent of account LOCKED; a real cross-module
browser segment is tested with real API/PostgreSQL at five widths. Unlock requires fresh login, never
restores old sessions or changes employee status/role/password. Self/last-Admin
checks and a global Admin-account invariant lock serialize cross-locks. See
docs/api/account-status.md and docs/testing/account-status.md for current gates;
this does not claim full WF16 acceptance.

Remaining original workflow: UC60 creates actual staff account + employee via
owners in one transaction with expiring temporary credentials/secure delivery;
UC61 independent Owner approval of sensitive permission changes and cycle-safe
graph updates under exclusive ecobike:rbac-graph lock; UC63 secure
reset without unlocking. UC64's metadata-only reader is implemented and tested
against real UC62 decisions; it never exposes raw audit secrets or
financial payloads. See docs/api/audit-reader.md and docs/testing/audit-reader.md.
No schema addition is proposed by
these slices. Whole-workflow acceptance must also compose the implemented UC62
segment. See docs/api/employees.md and docs/testing/employees.md for profile
gates; profile/account-status tests are not acceptance of this whole16th workflow.

UC61 configuration review now adds an actual Admin/FULL/UC61 read-only snapshot
of roles, direct/inherited grant sources and legacy cycle diagnostics. It does
not implement request/Owner decision/application or revoke sessions. The UI
states that write limitation. See docs/api/rbac-review.md; full UC61 and WF16
remain IN_PROGRESS even after the review segment's tests pass.
