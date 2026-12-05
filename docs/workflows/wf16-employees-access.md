# WF16 — employees, staff accounts and permissions (IN_PROGRESS)

Current UC46 slice: existing concrete staff account -> Manager finds unlinked
account -> create working profile -> search/current snapshot -> revision-bound
profile update/reason -> atomic employee/audit -> readonly linked account state.
INACTIVE profile with ACTIVE login surfaces pending Admin coordination. Manager
never creates credentials, changes roles or locks/unlocks user/session records.

Same-client session/permission revalidation follows sorted user/employee locks;
replays cannot reuse stale authorization or overwrite newer profile changes.
Immutable original audit intent and history are preserved.

Remaining original workflow: UC60 creates actual staff account + employee via
owners in one transaction with expiring temporary credentials/secure delivery;
UC61 independent Owner approval of sensitive permission changes and cycle-safe
graph updates under exclusive ecobike:rbac-graph lock; UC62 Admin protected
account lock/revoke and explicit unlock without session resurrection; UC63 secure
reset without unlocking; UC64 safe audit read. No schema addition is proposed by
the UC46 slice. See docs/api/employees.md and docs/testing/employees.md for actual
gates; profile-only tests are not acceptance of this whole16th workflow.
