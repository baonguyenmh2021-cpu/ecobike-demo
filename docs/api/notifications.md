# Email notification delivery

Password changes enqueue a row in the baseline `notifications` table. Set
`NOTIFICATION_WORKER_ENABLED=true` and `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASSWORD`, `SMTP_FROM` in the backend environment to deliver queued email.
Account verification email also requires a stable, high-entropy `OTP_SECRET` of
at least 32 characters. The outbox stores its OTP message as AES-GCM ciphertext;
the worker decrypts it only while sending. Do not rotate this secret while
verification challenges or encrypted messages remain outstanding.
Port 465 uses implicit TLS; other ports require STARTTLS. The worker refuses to
start when enabled without the required SMTP settings.

The worker checks the outbox every 10 seconds, claims at most 10 ready rows per
cycle using PostgreSQL `FOR UPDATE SKIP LOCKED`, and marks SMTP-accepted mail as
`SENT`. A failed attempt is marked `RETRY` with exponential backoff. After five
attempts it is marked `FAILED` for operator review. `last_error` contains only
`DELIVERY_FAILED`; SMTP errors and credentials are not stored in the database or
logged. Disabled workers leave queued rows untouched.

The row lock is held until the SMTP response and database update complete. If
SMTP accepts an email but the database commit fails, a later worker may send it
again. Consumers should treat delivery as at least once. Production SMTP delivery
has not been exercised without an account; the integration tests use a fake sender
against the isolated PostgreSQL test database.
