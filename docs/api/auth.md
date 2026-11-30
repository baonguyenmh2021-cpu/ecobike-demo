# Authentication API — current implementation

All routes are under `/api/auth` and use JSON unless noted. This describes the current batch 01 implementation, not a completed UC contract. Errors use the shared `{statusCode,code,message,timestamp,requestId}` shape.

| Route | Request | Success | Authentication |
|---|---|---|---|
| `POST /login` | `{identifier,password}` | 200 `{user:{id,username,roleId},sessionScope,expiresAt}` and `ecobike_session` cookie | Public |
| `GET /me` | No body | 200 `{user,sessionScope,permissions,csrfToken,expiresAt}` | Valid session cookie |
| `POST /logout` | No body, `X-CSRF-Token` when cookie exists | 204 and cleared cookie | Idempotent; valid CSRF for an existing cookie |
| `POST /change-password` | `{currentPassword,newPassword,confirmPassword}`, `X-CSRF-Token` | 200 `{status:"PASSWORD_CHANGED",reauthenticationRequired:true}` and cleared cookie | Valid session with `UC03` permission |

The session cookie is opaque and HttpOnly, with `/api` path and `SameSite=Lax`; `Secure` is enabled when `NODE_ENV=production`. The database stores only its SHA-256 hash. The CSRF token returned by `/me` must be sent in `X-CSRF-Token` for mutations. Never store the session token in localStorage or include it in JSON. Permissions are resolved through role inheritance for each session read; limited sessions expose only `UC02` and `UC03`.

Current gaps: a correct password for a pending account does not yet issue the UC07 verification challenge; broad request rate limiting and production email delivery are not implemented. Password-change notices are queued in `notifications` with status `PENDING`; no external email is claimed sent. Saved draft handling on logout is pending. Do not mark UC01–UC03 VERIFIED.
