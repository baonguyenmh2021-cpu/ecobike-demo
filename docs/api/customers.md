# Customer self profile — UC09 checkpoint

All routes require an active FULL session with effective `UC09` permission.
Writes also require the `X-CSRF-Token` returned by `/api/auth/me`. The user ID
comes from the session; callers cannot select another customer's record.

| Route | Request | Success |
|---|---|---|
| `GET /api/customers/me` | none | 200 `{id,username,fullName,email,phone,emailVerified}` |
| `PATCH /api/customers/me` | `{fullName}` | 200 updated profile |
| `POST /api/customers/me/email-change` | `{newEmail}` | 201 `{status:"VERIFICATION_REQUIRED",newEmail}` |
| `POST /api/customers/me/email-change/verify` | `{code}` | 201 updated profile |

The name update writes only the owning customer row and audit entry in one
transaction. An email-change request leaves `users.email` and `customers.email`
untouched, creates a purpose-bound `VERIFY_CONTACT` challenge, and queues an
encrypted OTP notice to the new address. Confirmation locks the user, customer
and challenge; it checks TTL/attempts/HMAC and rechecks uniqueness, then updates
both email records and verification timestamps with audit in one transaction.
Outstanding reset/contact challenges are invalidated. A failed code leaves the
old address intact and increments the challenge attempt count.

UC09 remains IN_PROGRESS. Real SMTP delivery, phone contact verification,
complete workflow evidence and production abuse controls remain outstanding.
