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

Remaining original workflow acceptance: genuine credential delivery, composed
onboarding/access gates and UC63 secure reset without unlocking. Ordinary UC60
account/profile/credential creation is implemented below. UC64's metadata-only reader is implemented and tested
against real UC62 decisions; it never exposes raw audit secrets or
financial payloads. See docs/api/audit-reader.md and docs/testing/audit-reader.md.
No schema addition is proposed by
these slices. Whole-workflow acceptance must also compose the implemented UC62
segment. See docs/api/employees.md and docs/testing/employees.md for profile
gates; profile/account-status tests are not acceptance of this whole16th workflow.

UC61 configuration review now adds an actual Admin/FULL/UC61 read-only snapshot
of roles, direct/inherited grant sources and legacy cycle diagnostics. The reader does not mutate the graph; the separate approved write workflow is
documented in docs/api/rbac-workflow.md. See docs/api/rbac-review.md; full WF16
remains IN_PROGRESS even after UC61 graph-management gates pass.

UC61 now implements the proposal -> independently granted actual Owner/UC61 decision -> actual Admin application segment. Only application changes grants/parents and revokes effective-role sessions, atomically with immutable audit proof; source drift, malformed proof, self-gains and cycles block changes. Owner/UC61 bootstrap remains a controlled configuration prerequisite, not an automatic grant. Current gates and remaining full-WF16 acceptance are in docs/testing/rbac-workflow.md. UC63 and composed WF16 acceptance remain separate work.

UC60 now adds ordinary staff creation on one user/employee/encrypted invitation/audit transaction, followed by limited login, mandatory password change, old-session revocation and fresh FULL login. No email verification is fabricated and queueing does not prove SMTP delivery. Owner/Admin creation now uses a frozen Admin proposal, independent actual Owner decision and explicit Admin activation; direct creation refuses protected roles. Original proof/current authority/generation/identity are rechecked, and a superseding package requires fresh independent approval without reviving the old one. See docs/api/staff-account-approvals.md and docs/testing/staff-account-approvals.md. See docs/api/staff-onboarding.md and docs/testing/staff-onboarding.md. Whole WF16 remains IN_PROGRESS, including UC63 protected-target scope and full acceptance.
