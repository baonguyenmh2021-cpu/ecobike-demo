# UC19 — Submit feedback or complaint

`POST /api/feedback` accepts `orderCode`, `type` (`FEEDBACK` or `COMPLAINT`) and `content` (10–4000 characters), plus `X-CSRF-Token` from the authorized UC13 order detail `feedbackToken`. The caller must own the order through an account session or an order-bound verified guest cookie. The action token is purpose and order bound.

Successful submission creates `feedbacks` (`OPEN`, `NORMAL`, `due_at` from `FEEDBACK_SLA_HOURS`), the first `feedback_messages` row, an audit entry and an encrypted email confirmation in the notification outbox in one transaction. The response returns `FB{id}`, `OPEN` and `dueAt`. A missing/invalid order right or action token returns 403; invalid content returns 400; invalid SLA configuration returns 503 without a partial write.

UC49 will provide assignment, response history and resolution. SMTP delivery and retry policy are handled by the notification infrastructure and must be configured for production.
