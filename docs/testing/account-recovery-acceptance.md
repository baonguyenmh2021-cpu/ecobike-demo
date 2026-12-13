# Recovery and login boundary acceptance

This continuation uses real Chrome/API and disposable users in guarded local test PostgreSQL. No shared OTP/login settings are changed, no development database is used, and no mail is sent by background workers.

`account-recovery-acceptance.spec.ts` covers expired, exhausted and consumed RESET_PASSWORD challenges. Expiry prepares only its own challenge timestamps after confirming current_database on the fixture client. Exhaustion submits wrong codes through the UI for the configured allowance, then confirms even the correct code is rejected without consuming it. Both cases preserve an existing session and the original working password, with no PASSWORD_RESET audit. A successful reset revokes the old session, works with the new password and cannot be replayed; used_at and the single reset audit remain intact.

A separate disposable user exercises LOGIN_MAX_ATTEMPTS actual UI failures. The boundary records the configured count and future block deadline; a subsequent correct password returns 429, creates no auth session and keeps the login screen usable. It does not test lockout expiry by changing a real/shared account.

Generic reset HTTP 400 now includes context-specific email/code/password guidance without asserting its exact hidden cause or claiming success. Informative backend errors and transport-uncertainty guidance remain unchanged. No mutation retry or resend happens automatically; inputs remain intact. Component coverage explicitly checks these conditions.

The expired-reset error screen checks full-page Axe/overflow at 390/768/1024/1440/1920 and retains masked-code screenshots. Common helper extraction preserves the original seed transaction, environment guards and network suite assertions. Browser OTPs are test-outbox evidence, not proof of SMTP delivery. No credentials/hashes are selected into assertions or documentation.

Follow-up account-boundaries.md adds own-user block expiry, verification/recovery UI send cap and all six controlled503 actions plus remaining committed response-loss actions. Real mailbox delivery and complete original UC/workflow acceptance remain. Existing UC60/61/62/63/64 IAM evidence remains separate; protected UC63 reset authority is still refused until its policy is settled. No VERIFIED promotion by this slice alone.

Validation: combined real Chrome account network/verification/recovery suite 12/12 PASS in 1.2m (`logs/account-recovery-acceptance-20261213-browser.log`), including four new cases. Targeted component regression 20/20 PASS in 34.73s, strict component types and root workspace build PASS (`logs/account-recovery-components.log`, `logs/account-recovery-types.log`, `logs/account-recovery-build.log`; existing bundle warning). Five-width Axe/overflow passed; actual masked recovery-error 390/1440 screenshots observed. Owned test servers stopped.

Source https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/5a2130317c5cdd5c9cb3459e71c5368e389b50ff, pushed on `codex/nguyen/account-recovery-acceptance` and fast-forward integrated. Post-integration root build and four new Chrome cases PASS, 4/4 in 32.9s (`logs/account-recovery-post-build.log`, `logs/account-recovery-post-20261213-browser.log`); owned servers stopped.
