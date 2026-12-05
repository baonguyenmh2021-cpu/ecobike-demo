# UC46 — employee working profiles

Effective UC46, FULL session and active employee actor are required. Private,
no-store GETs expose only employee ID/user ID/code/department/working status,
username/account status and readonly role code on detail/candidates. Never expose
email, password/hash, reset/session data or private audit operation keys.

- GET `/api/employees?q=&status=ACTIVE|INACTIVE&page=1`: literal substring over
  code/username/department;20 rows, native bigint descending, same read snapshot
  for total/rows. Omitted/empty status includes legacy states without rewriting.
- GET `/api/employees/candidates?q=&page=1`: existing ACTIVE/LOCKED concrete staff
  accounts without employee profile; excludes CUSTOMER/ACCOUNT_USER/abstract.
- GET `/api/employees/:id`: profile/revision plus current account information.
- POST `/api/employees`: `{userId,employeeCode,department,status}` attaches an
  existing staff account, never creates/activates/unlocks a user or grants a role.
- PATCH `/api/employees/:id`: `{employeeCode,department,status,expectedRevision,
  reason}`; no userId reassignment, role, email, password or account status fields.

Writes require CSRF and UUID Idempotency-Key. Code1..50, department0..80,
ACTIVE/INACTIVE working status, update reason5..500 characters. Trimmed empty
codes/control characters rejected. IDs are positive PostgreSQL bigint text.
Unknown/repeated filters, malformed IDs/DTOs400; unauthorized401/403; missing404;
duplicate code/profile, stale revision/no change or changed retry intent409.

No schema change: baseline employees has only user_id, employee_code, department,
status and id. No invented name/contact/date/version fields. Empty department is
NULL. Revision is a hash of current employee fields plus latest native-ordered
EMPLOYEE_OPERATION audit marker. ABA edits invalidate old revision. No DELETE.

Transaction lock contract: operation advisory key -> shared
`ecobike:rbac-graph` advisory lock -> actor/target users SHARE sorted native IDs ->
actor/target employees UPDATE sorted native IDs -> full session/current effective
UC46 permission/active employee recheck on the SAME caller PoolClient -> revision/
idempotency -> employee write/audit. All-or-nothing READ COMMITTED. UC61 graph
writes must take the matching exclusive graph lock; users/auth changes lock users
before employees. Cross-employee writes use sorted locks, not actor-first cycles.
No profile service writes users/auth_sessions/roles/permissions.

SessionService.requirePermissionOnClient and optional caller client on
RbacService.effectivePermissions compose existing auth-owned reads without an
extra pool query or session touch inside the transaction. Ordinary session/auth
behavior remains unchanged. Revoked sessions are rechecked after advisory waits.
The caller recheck explicitly selects the live-clock session predicate for both
absolute expiry and idle deadline. PostgreSQL now() retains BEGIN time; it cannot
authorize a request that waited past its deadline. Default repository callers
keep their existing query semantics. See [PostgreSQL current-time functions](https://www.postgresql.org/docs/18/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT).

Idempotency rechecks current authority before replay. Same normalized actor/
payload/key returns frozen original profile result, never overwrites later edits.
UI reloads current detail after success. Account information is readonly and
independent of profile revision; no claim of current account state from an old
operation result. Audit holds necessary before/after profile evidence, not secrets.

Offboarding: INACTIVE employee + ACTIVE account yields accountLockPending=true.
This is a coordination warning, **not** a completed account lock. UC62 Admin
locking/session revocation is now implemented separately in UsersModule; see
docs/api/account-status.md. UC60 account creation remains pending in its owning
module. Manager cannot invoke those powers
through UC46. Re-activating an employee never unlocks an account.

UI: `/management/employees` and `/:id`, Management UC46 nav, URL search/status/
pagination, legacy-account chooser and accessible profile/reason form. Hidden
create/private-read actions without UC46. Same-payload network retry retains its
operation UUID; changed payload gets a fresh key. Stale conflicts require reload,
not automatic overwrite. Candidate errors can retry unchanged criteria.
