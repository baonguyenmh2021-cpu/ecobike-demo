# UC62 — protected account status

Actual concrete ADMIN + effective UC62 + FULL live session is required, including
on replay. Employment is separate: this does not change employee working status,
password, role, pending verification, temporary credential flags or login failure
limits. An INACTIVE employee profile is not an account lock. No schema changes.

## HTTP contract

- GET `/api/admin/users?q=&status=&page=1`: literal username/employee-code search,
  optional ACTIVE/LOCKED/PENDING_VERIFICATION,20 rows, exact total, native bigint
  descending order. Reject unknown/repeated/malformed parameters.
- GET `/api/admin/users/:id`: safe current account + profile, opaque revision,
  server-derived canLock/canUnlock. These are presentation hints, rechecked on
  write. IDs remain decimal text. No email, password, token or session projection.
- PATCH `/api/admin/users/:id/status`: status ACTIVE or LOCKED, expectedRevision
  (64 lower-case hex), reason (trimmed5..500, no control characters), CSRF and
  UUID Idempotency-Key. Unknown fields, especially selfTarget/lastAdmin/role/
  password, are rejected. No client assertion of authority is accepted.

Reads and write responses are private/no-store.200 success or exact replay;
400 validation;401 expired/revoked identity;403 role/scope/permission/CSRF;
404 missing account;409 stale revision, same state, changed replay intent,
self-lock, last Admin or disallowed pending-state activation. No automatic retry
of business conflicts. The UI offers explicit reload and preserves same-payload
operation UUID after a network error.

Revision hashes only safe current identity/role/status + latest native-ID-ordered
UC62 audit marker. Lock->unlock cannot restore an old revision. Password/login
activity is not disclosed through revision inputs. An old successful operation
key returns its frozen result without undoing later unlocks or revoking newly
created sessions; clients reload current detail after success.

## Atomicity and locks

One READ COMMITTED caller PoolClient:

1. UC62 operation advisory lock.
2. Shared `ecobike:rbac-graph` lock.
3. Exclusive `ecobike:active-admin-accounts` advisory lock.
4. Actor/target users FOR UPDATE, sorted by native bigint.
5. Same-client live-clock session, FULL, effective UC62 and actual concrete Admin
   recheck; replay/version/current-state/independent-target validation.
6. Count other ACTIVE concrete ADMIN accounts under the shared invariant lock;
   refuse self-lock and removal of the last active Admin.
7. UsersRepository writes only users.status. Auth-owned SessionService revokes
   all existing target sessions on the same client for LOCKED. Immutable
   ACCOUNT_STATUS_CHANGED audit includes safe before/after, actor, normalized
   reason, operation intent and frozen result. Commit all or roll back all.

Unlock never clears revoked_at or creates sessions; the account must log in
again. Login/change-password/logout user locks serialize against this transition.
Auth-owned revocation uses clock_timestamp(), including the existing password
recovery path: BEGIN time can precede a session created by an intervening login.
The baseline revoked_at>=created_at constraint remains intact, with deterministic
post-BEGIN session tests for account locking and password reset.
Future UC60/61 changes to Admin membership must use the same graph/invariant
lock order before user locks. UC61 graph mutations require the exclusive graph
lock. No future module is claimed implemented by this contract.

Active Admin means users.status ACTIVE with concrete ADMIN role, independent of
employment. Requiring a distinct active Admin actor already ensures another
active Admin exists in any valid isolated request; the count check and global
lock protect the invariant explicitly, including concurrent cross-locks.

## UI and scope

`/management/users` and `/:id` are lazy Management routes. The FULL/UC62 account
landing page provides a direct administration link. Account and employment
status appear separately; reason and explicit confirmation are required. Lock,
unlock, protected/pending state, stale reload, loading/error/empty and permission
denial are explicit. No credential reset/creation or permission editor is added.
UC46 -> UC62 offboarding can now be exercised as a real vertical slice, while
UC60/61/63/64 and the full original WF16 remain separate acceptance work.
