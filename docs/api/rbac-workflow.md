# UC61 graph change workflow

The original API reference requires all graph-write entry points to share
independent approval. No endpoint accepts client approved/authorized/cycle flags.
One user retains one direct role; this workflow replaces one role's direct
permission and parent-inheritance sets, not users.role_id or credentials.

All endpoints require a live FULL session and effective UC61. Actual active,
concrete ADMIN proposes/applies; actual active, concrete OWNER independently
decides. Grant inheritance alone does not make an actor Admin/Owner.

- GET /api/admin/rbac/requests?page=1: private20-row native-ID-ordered list.
- GET /api/admin/rbac/requests/:id: private selected request with original
  targeted before/after labels, proof/current-source/expiry diagnostics and
  action capability hints. Backend rechecks every action; hints are not authority.
- POST /api/admin/rbac/requests: roleId, expectedRevision (from graph review),
  permissionIds[], parentRoleIds[], reason. Arrays are bounded, unique and
  normalized in native bigint order. SUBMITTED does not change any grant/session.
- POST /api/approvals/:id/decision: expectedVersion, expectedRevision (frozen
  source revision), decision APPROVED/REJECTED, reason. Owner approval requires
  unchanged source and an unexpired request. Original-proven stale/expired
  submissions remain rejectable. APPROVED is not APPLIED.
- POST /api/admin/rbac/apply: requestId, expectedVersion, expectedRevision,
  reason. POST /api/admin/role-permissions is the same approved-application path,
  with identical authorization and checks, not a direct grant shortcut.

Writes require CSRF and UUID Idempotency-Key. Reasons are trimmed5..500 chars,
control characters rejected; IDs remain exact bigint strings. Same-key, same
normalized intent returns its frozen result after live actor authorization;
changed actor/operation/intent conflicts. New-key repeat application conflicts.

Proposals freeze version1, source content-plus-applied-generation revision, target, exact before/after
sets and permission/parent labels in existing approval_requests (RBAC_CHANGE /
roles). RBAC_REQUESTED audit binds actor, original package hash, source/version
and Admin/UC61 authority. Canonical package hashing survives JSONB key ordering.
RBAC_DECIDED separately binds original package/version/source, independent
Owner/UC61, decision/reason and UTC timestamp including all six fractional
digits. APPLIED is derived from immutable RBAC_APPLIED evidence; original Owner
decision/header/payload are preserved. No fake status, applied marker or history
cleanup is used. Four reviewed RBAC event names are public UC64 metadata only;
audit payloads and operation keys remain private.

Transactions use one caller PoolClient, READ COMMITTED. Lock order:
operation key -> exclusive ecobike:rbac-graph -> common active-Admin invariant
key -> all existing user rows in native sorted order -> selected approval row.
Revalidate actual actor, original proof, both source/version, independent
decision proof and current proposer/approver authority under locks. Apply exact
approved sets through rbac, verify resulting graph digest, revoke sessions via
auth owner and append applied/operation audits atomically. Audit/revocation
failure rolls back the entire graph/session/ledger-free operation.

Policy rejects cycles (including unresolved legacy cycles), no-op proposals,
unknown/duplicate IDs, self-escalation of proposer/Owner/executor including
indirect gains, removal of ACCOUNT_USER logout/password-change foundations,
loss of the technical parent for affected concrete roles, disabling foundational
Admin rights, abstract direct accounts among affected users and absence of an
active usable concrete Admin. Role metadata, credentials and account/employee
statuses are not changed. Affected means changed effective permission sets,
including descendants; unchanged effective sets do not revoke unrelated users.
Revocation uses clock_timestamp, preserving concurrent-session constraints.
reauthenticationRequired tells an affected executor to log in afresh.

No expiry period is invented: baseline nullable expires_at is preserved and
enforced when present. Every application advances the native immutable applied-audit generation, even
when configuration returns to earlier values. Historical approvals cannot
resurrect through an ABA content restoration. A new package may explicitly
supersede proven approved-but-stale/expired packages: prior IDs are frozen for
the new independent Owner decision; original headers/decisions remain intact.
Current-source approved/pending and malformed-proof packages still block
overlapping proposals. Any source graph change requires a fresh proposal for
approval/application; rejection never silently replaces old proof/source.

Deployment prerequisite: baseline OWNER is not automatically granted UC61.
An authorized Technical Lead must explicitly review/bootstrap that grant before
Owner can use this workflow. The application does not grant it on startup/read
or mutate ecobike_db. Test fixtures grant only the required OWNER/UC61 pair on
the isolated test DB under the same graph lock and restore its prior presence.
This prerequisite is not a claim of completed production configuration.

/management/rbac-changes provides proposal, frozen detail, independent decision,
application, pagination, retry, denial/invalid/empty/proof/stale states and fresh
login guidance. /management/rbac retains configuration review and links to this
workflow. Full WF16 still includes UC60/63 and formal acceptance; no schema change
or production deployment is implied. Baseline57 and deferred expense57->60 stand.
