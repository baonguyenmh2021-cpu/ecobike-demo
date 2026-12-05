# UC60 ordinary staff account creation

`GET /api/admin/staff-account-options` returns the exact role graph revision,
staff eligibility/reasons and temporary-credential configuration readiness.
Requires actual active concrete ADMIN, FULL session and effective UC60.
One REPEATABLE READ READ ONLY snapshot; private/no-store. This GET neither
creates credentials nor changes configuration.

`POST /api/admin/users` requires the same live authority, CSRF and a UUID
`Idempotency-Key`. Body fields only:

```json
{
  "username": "sales_employee",
  "email": "employee@example.test",
  "roleId": "3",
  "expectedRoleRevision": "<64 lowercase hexadecimal characters>",
  "employeeCode": "NV-NEW",
  "department": "Sales",
  "reason": "Create an operational staff account"
}
```

Username: 3–40 ASCII letters/digits/underscore, beginning with a letter.
Email is normalized lowercase; employee code and department are trimmed.
Role IDs remain exact bigint strings. Code is 1–50 characters, department
at most80, normalized reason5–500, without control characters. Unknown fields
including password/status/approval flags are rejected by the global DTO pipe.

Response201 is a safe original creation receipt: account ID/username/role/status,
mustChangePassword, employee ID/code, invitation ID, temporaryPasswordExpiresAt
and `deliveryAtCreation: QUEUED`. It contains no password/hash/ciphertext.
Replays with the same key and normalized actor/intent return that same receipt,
after current authorization. QUEUED describes creation time, not current SMTP
status or proof of delivery. Existing GET users/list/detail routes remain UC62.

Write lock order: operation key → shared RBAC graph → active-Admin invariant →
sorted registration identity keys → actor user → TEMP_PASSWORD_HOURS setting.
Recheck role generation and authority under locks. User insertion is users-owned;
employee insertion/revision audit is employees-owned; encrypted invitation is
notifications-owned. All use the same READ COMMITTED caller PoolClient and
transaction, including STAFF_ACCOUNT_CREATED. No customer row, synthetic email
verification or external send occurs during creation.

Errors:400 malformed/ineligible staff data,401 expired/revoked session,
403 authority/CSRF/privileged direct creation,409 stale graph/duplicate identity/
changed idempotent intent/invalid expiry configuration,503 unavailable credential
encryption. Any downstream failure rolls back all creation effects.

Owner/Admin creation uses the separate frozen request, independent actual Owner
decision and Admin activation flow in staff-account-approvals.md. Restricted aliases and
unclassified effective permission codes also fail closed. Direct creation alone is not full
UC60 or WF16 acceptance. See ../requirements/staff-onboarding-policy.md.
