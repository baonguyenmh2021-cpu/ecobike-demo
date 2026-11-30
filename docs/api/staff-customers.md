# UC24 staff customer API

All routes require an active full session with the `UC24` permission. Write requests also require the session CSRF token in `X-CSRF-Token`. Customer records linked to a login account are read only here; the account holder changes verified contact details through UC09.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/staff/customers?page=1&limit=20&q=` | Paginated minimal customer search by name, phone, or email. `limit` is at most 100. |
| GET | `/api/staff/customers/:id` | Minimal customer detail. |
| POST | `/api/staff/customers` | Create a guest profile without creating a user account. |
| PATCH | `/api/staff/customers/:id` | Update a guest profile. Linked accounts return 403. |

Write body: `fullName` (required), `phone` and/or `email` (at least one required), and `reason` (10–500 characters). `reason` records the staff member's basis for the change in `audit_logs`; it is not returned in customer responses. The response exposes `id`, `kind` (`GUEST` or `ACCOUNT`), `fullName`, `phone`, `email`, `phoneVerified`, and `emailVerified`. Search does not infer identity or merge records from an unverified phone number.

This slice does not yet provide a client supplied idempotency key for guest creation. A repeated successful POST can create another guest profile; complete the UC24 retry acceptance case before marking it VERIFIED.
