# UC62 account lock/unlock policy

Source: original UC62/FR62 and WF16. This implements settled requirements, not a
schema proposal or a replacement for UC60/61/63.

- Actual concrete ADMIN with effective UC62, FULL non-revoked/unexpired session.
- Only ACTIVE -> LOCKED or LOCKED -> ACTIVE. Pending verification must complete
  its original verification flow. Never create credentials or change roles here.
- No self-lock and no locking the last ACTIVE concrete ADMIN account. Count is
  server-derived under the global Admin-account lock. Employment status is
  independent; UC46 ending employment does not itself lock a login.
- Lock account + revoke all existing sessions + immutable actor/reason audit in
  one transaction. Unlock does not revive sessions, clear reset/temporary flags,
  unlock login throttling or alter working profiles. Fresh login is required.
- Recheck actual actor, FULL/effective permission, target state and opaque revision
  after lock waits. Exact actor/payload/key replay returns the original result
  without reversing subsequent decisions. Different intent/key reuse conflicts.
- Preserve original57 tables, constraints and histories. All tests use guarded
  separate PostgreSQL; no development seed/migration/mutation.

See docs/api/account-status.md for lock ordering and future Admin membership
integration obligations; docs/testing/account-status.md for evidence and pending
full acceptance. Full WF16 still includes UC60/61/63/64.
