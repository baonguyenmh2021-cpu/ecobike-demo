# UC60 staff onboarding

User decision, 5 December 2026: Admin may directly create ordinary operational staff. Creating Owner/Admin accounts requires independent approval by an actual Owner before activation. No self-approval or client-supplied authorization flag. This decision is settled; do not ask it again.

The current slice implements ordinary staff only. Owner/Admin and roles inheriting their authority, carrying UC54–64, or carrying unclassified permissions are refused by the direct-create endpoint. The separate frozen proposal / independent Owner decision / activation flow is still to implement. This refusal is a temporary implementation boundary, not a replacement for the approved business rule.

Direct creation requires a live FULL session, effective UC60 and an actual active concrete ADMIN role. A concrete staff role must inherit ACCOUNT_USER, support UC02/UC03 and have no cyclic foundation or customer ancestry. The graph revision includes applied generation and is rechecked under the shared RBAC graph lock.

Server creates a high-entropy temporary password, scrypt hash and encrypted EMAIL outbox entry on the same PoolClient as users, employees and immutable audits. No password/hash/ciphertext is returned or written to audit payloads. TEMP_PASSWORD_HOURS must be valid configuration; there is no service default. The credential is delivered via the existing encrypted outbox. QUEUED at creation does not prove SMTP delivery; genuine mail delivery remains a separate acceptance requirement.

New staff is ACTIVE, must_change_password=true, with an expiry. This does not certify their email: verified_at/email_verified_at stay NULL. Temporary login grants PASSWORD_CHANGE_ONLY and cannot outlive the credential deadline. Password change rechecks live session/credential expiry under the user lock, revokes old sessions, and requires fresh login before business access. There is no invented staff email-verification/reset workflow.

One UUID operation key binds normalized actor and intent. Replays require current authority and return the original safe receipt without issuing another credential. Changed intent conflicts. Username/email case-insensitive uniqueness and employee-code uniqueness protect competing creation. Any profile/outbox/audit failure rolls the entire operation back. No schema changes or development database writes.
