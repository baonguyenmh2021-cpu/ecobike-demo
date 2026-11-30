# UC24 staff customer API

All routes require an active full session with the `UC24` permission. Write requests also require the session CSRF token in `X-CSRF-Token`. Customer records linked to a login account are read only here; the account holder changes verified contact details through UC09.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/staff/customers?page=1&limit=20&q=` | Paginated minimal customer search by name, phone, or email. `limit` is at most 100. |
| GET | `/api/staff/customers/:id` | Minimal customer detail. |
| POST | `/api/staff/customers` | Create a guest profile without creating a user account. |
| PATCH | `/api/staff/customers/:id` | Update a guest profile. Linked accounts return 403. |

Write body: `fullName` (required), `phone` and/or `email` (at least one required), and `reason` (10–500 characters). `reason` records the staff member's basis for the change in `audit_logs`; it is not returned in customer responses. The response exposes `id`, `kind` (`GUEST` or `ACCOUNT`), `fullName`, `phone`, `email`, `phoneVerified`, and `emailVerified`. Search does not infer identity or merge records from an unverified phone number.

Guest creation requires a UUID `Idempotency-Key` header. Repeating the same key and body for the same staff user returns the original profile; reusing a key with different data returns 409. Concurrent retries serialize within the transaction. The frontend retains the key after an uncertain network failure and replaces it if the form changes. The key is scoped to the staff user and stored in the creation audit record. Manual creation with a new key remains a distinct request.
