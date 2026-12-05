# UC64 — immutable audit metadata reader

GET `/api/admin/audit-logs` requires actual concrete ADMIN, effective UC64 and
FULL live session. Controller guards and same-PoolClient service revalidation
both apply. UsersModule exports an owner read method for actual Admin proof;
AuditModule does not mutate users, roles, source business records or audit logs.
Responses are private/no-store. No POST/PATCH/DELETE or raw-payload/detail/export
endpoint is introduced. This matches the original UC64 metadata-list contract.

## Filters

`actor`: optional exact positive bigint user ID, transported as decimal text.
`action` and `entity`: optional exact reviewed public operation/entity names.
`entityId`: optional exact positive bigint; requires entity. Actor names/PII are
not searched or returned. Unknown/repeated parameters, authorized flags,
non-string values, noncanonical/out-of-range IDs and unknown code names return400.

`from` and `to`: paired real YYYY-MM-DD calendar dates, or both empty/absent for
the current Vietnam month. Range is [from,to), Asia/Ho_Chi_Minh. SQL converts
date::timestamp AT TIME ZONE explicitly; server/client host timezone cannot alter
the bounds. Page1..999999, limit20/50/100 (default20). No numeric ID coercion.

## Projection and redaction

Rows contain id, actorId, safe action/entity (nullable), entityId, occurredAt,
metadataRedacted and payloadHidden. IDs are SQL-cast to text; sorting is by
native a.occurred_at DESC,a.id DESC before LIMIT/OFFSET. Null actor is presented
as unrecorded, not invented system/user identity. Timestamp remains source data.

Only reviewed source-defined operation/entity names in audit-metadata.ts can be
published or used as exact filters. Unknown legacy names are null/redacted;
their original row/ID/time/actor/target and metadataRedacted flag remain visible.
No source history is overwritten or deleted to fit this catalogue. Future domain
actions must add reviewed public names when extending it. Exact unknown filters
are refused, preventing a lookup oracle over accidentally secret metadata.

before_json/after_json contents, usernames, email, passwords/hashes, session/OTP/
CSRF material, operation keys, costs and financial amounts are NEVER selected or
returned. Only boolean payload-presence is projected. This remains safe for
nested/scalar/large/unrecognized JSON without recursive sanitizer omissions and
does not grant financial UC44 access through UC64. The API returns
redaction=METADATA_ONLY and the safe filter catalogue explicitly.

## Snapshot and UI

One REPEATABLE READ READ ONLY transaction establishes asOf, verifies the live
session/FULL/effective UC64 and actual Admin, then obtains count and rows using
the same client/snapshot. Concurrent appends cannot make one response's total
and rows disagree. A fresh page/read has its own timestamp; the API does not
claim a frozen multi-request historical export. UI pagination retains applied
filters and the resolved period, even over a month rollover or unsaved edits.

`/management/audit-logs` is lazy, with FULL/UC64 entry links on AccountPage and
Management navigation. All actor/action/entity/ID/date/limit filters, clear,
refresh and pagination work against the real API. Dates are shown in Vietnam
time with four-digit years; action codes break only at underscore boundaries.
Unknown metadata/payload protection, loading/error/empty and denial are explicit.
No mutation or credential/financial-payload controls are hidden behind styling.

This is a UC64 read segment. Whole WF16 also requires account creation, sensitive
role approval and reset acceptance (UC60/61/63), not just a readable audit table.
