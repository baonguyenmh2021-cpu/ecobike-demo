# Authentication API — implementation checkpoint

All routes are under `/api/auth` and use JSON. Errors follow the shared `{statusCode,code,message,timestamp,requestId}` response shape.

| Route | Request | Success | Authentication |
|---|---|---|---|
| `POST /login` | `{identifier,password}` | 200 `{user,sessionScope,expiresAt}` and HttpOnly cookie | Public |
| `GET /me` | No body | 200 `{user,sessionScope,permissions,csrfToken,expiresAt}` | Session cookie |
| `POST /logout` | No body, CSRF header when cookie exists | 204 and cleared cookie | Session and CSRF for existing cookie |
| `POST /change-password` | `{currentPassword,newPassword,confirmPassword}` plus CSRF | 200 `{status:"PASSWORD_CHANGED",reauthenticationRequired:true}` | Session with UC03 |
| `POST /register` | `{username,email,fullName,password,confirmPassword}` | 201 `{status:"VERIFICATION_REQUIRED"}` | Public |
| `POST /verify` | `{email,code}` | 200 `{status:"VERIFIED"}` | Public |
| `POST /resend-verification` | `{email}` | 200 `{status:"VERIFICATION_REQUIRED"}` | Public |
| `POST /request-password-reset` | `{email}` | 200 `{status:"IF_ELIGIBLE_EMAIL_SENT"}` | Public |
| `POST /reset-password` | `{email,code,newPassword,confirmPassword}` | 200 `{status:"PASSWORD_RESET"}` | Public |

Registration creates a CUSTOMER user in `PENDING_VERIFICATION`, a customer profile, an OTP challenge and an encrypted email outbox entry in one database transaction. Duplicate identifiers receive the same 201 response. Pending users cannot log in. Verification checks a one-time HMAC-SHA256 code under user and challenge row locks, increments bad attempts, and activates the user without logging them in. TTL, retry count, resend cooldown and send cap come from `system_settings`. An OTP is encrypted in the notification body until the SMTP worker decrypts it for delivery. `OTP_SECRET` must be a server-only high-entropy value of at least 32 characters, retained across deployments while challenges or encrypted mail are outstanding. Configure SMTP and `NOTIFICATION_WORKER_ENABLED=true` to send mail.

Password recovery gives the same request response for existing, missing, locked and unverified accounts. Only an ACTIVE account with verified email gets a `RESET_PASSWORD` challenge and encrypted notice. Its HMAC includes the purpose, so a verification code cannot be used for reset. A valid reset changes the scrypt hash, revokes sessions and outstanding challenges, writes audit and queues a password-change notice in one transaction. It never unlocks a LOCKED account or signs the user in. Repeated requests are subject to the same OTP cooldown and send cap.

The session cookie is opaque and HttpOnly, with `/api` path and `SameSite=Lax`; `Secure` is enabled when `NODE_ENV=production`. The database stores only its SHA-256 hash. `/me` returns the CSRF token needed for session mutations. Permissions resolve through role inheritance; limited sessions expose only UC02 and UC03.

UC01–03 and UC06–08 remain IN_PROGRESS. Real SMTP delivery, production rate limiting, saved-draft logout behavior, and broader workflow acceptance still need evidence. No production email delivery is claimed.
