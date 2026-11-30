# UC49 — Feedback management and customer history

Manager endpoints under `/api/staff/feedback` require an active session with `UC49`; writes require the session CSRF token. `GET /?page=1&status=OPEN` returns 20 records per page, `GET /assignees` lists active employees whose role has `UC49`, and `GET /:id` returns a ticket and append-only messages.

- `POST /:id/assign` accepts `employeeId`, validates an active employee with `UC49`, and moves the ticket to `IN_PROGRESS`.
- `POST /:id/messages` accepts a 10–4000 character `message`, requires an assignee, appends a message, audits, and queues an encrypted email to the order/customer address.
- `POST /:id/resolve` accepts a 10–4000 character `outcome`, requires an assignee and a prior staff reply, appends the outcome and sets `RESOLVED` with `resolved_at`. Repeating a resolved request returns `changed:false`.

`GET /api/feedback/:id` exposes only the ticket's customer-facing status and message history after UC13 verifies ownership of its linked order. A guest may see only tickets for an individually verified order. No staff assignment data is returned on this route.
