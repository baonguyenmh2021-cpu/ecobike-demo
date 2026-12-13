# UC47 suppliers

All routes require session, UC47 (baseline MANAGER permission) and an active employee. POST/PATCH also require CSRF and a UUID Idempotency-Key. The baseline suppliers table remains id/code/name/status only; no invented contact fields, version column or schema change.

| Route | Contract |
| --- | --- |
| GET `/api/suppliers?q=&status=&page=1` | Literal case-insensitive substring of code/name; q <=100 characters. status empty/all, ACTIVE, INACTIVE or UNSPECIFIED (legacy NULL). Returns total and suppliers, ID descending, 20 rows per page. |
| GET `/api/suppliers/:id` | Code/name/status plus revision for optimistic editing. |
| GET `/api/suppliers/:id/history?kind=orders&page=1` | Supplier-scoped orders, debts or inbound shipments; independent 20-row pages and true total on empty later pages. |
| POST `/api/suppliers` | `{code,name,status}`; create ACTIVE or INACTIVE. |
| PATCH `/api/suppliers/:id` | `{code,name,status,expectedRevision,reason}`; explicit complete-field edit/state change under lock. |

IDs are positive bigint strings. Pages are 1–999999. Unexpected/repeated queries, unknown body fields, malformed IDs/UUIDs and invalid fields return 400. Missing session 401, permission/active employee/CSRF 403, missing supplier 404, duplicate code/stale revision/unchanged edit/key-payload conflict 409. No DELETE endpoint; use INACTIVE even for referenced suppliers. Foundation's error envelope is unchanged.

Code/name are trimmed nonempty strings, max 60/200, without control characters. Code identity preserves baseline case-sensitive uniqueness; search is case-insensitive and treats `%`/`_` literally. Reason is trimmed 5–1000 without control characters. Write status is ACTIVE or INACTIVE; legacy NULL/other read values remain visible and require an explicit valid selection before correction.

revision hashes current fields plus the latest committed UC47 operation marker. No schema version is added. It detects app-controlled A→B→A edits, not just differences in final fields. Supplier lock + revision check refuses overwrites; same-key/body/actor replay returns the saved result even after later edits. Changed successful-operation payload/actor conflicts. A failed transaction does not consume the key. Audit and supplier mutation commit/roll back together. Raw operation keys/fingerprints are never projected by read endpoints.

Writes touch only suppliers and their immutable audit. They never cascade-edit purchase orders, approvals, debts, cash, stock or shipments and never release budget. Deactivation excludes the supplier from existing UC31 active options and new PO creation; existing approval/send checks also require an active supplier. Existing obligations/history remain, and receiving/payment rules are owned by their existing modules.

UC47 may inspect supplier PO, debt balances and inbound delivery history as required by its business scope. History is read-only and does not grant UC31/UC40/UC41 write permission. Financial rows show an explicit invalid-balance/source flag; overpaid data is not rendered as a healthy negative outstanding amount. PO totals, recorded debt and transport status remain distinct. Actual document links/content are not fetched by this module.

Frontend `/management/suppliers`, `/management/suppliers/:id?kind=...&page=...`; named controls, source-scoped history and retry guidance. Exhaustive acceptance remains tracked separately.

The editor is keyed by supplier ID and read revision. Leaving/changing source cancels its UI callbacks; a late session read cannot start a detached write, and late write completion cannot navigate or replace the current profile. One immediate lock covers session lookup and save. After an unknown write result (transport/timeout/5xx), inputs remain frozen with the original operation key and explicit same-intent retry; no automatic retry or altered-key duplicate creation. A stale edit409 preserves typed fields and disables further saves until the user explicitly reloads the profile. A definitive duplicate-create409 still permits correcting the code. Server permission, revision, transaction and idempotency checks remain authoritative. See [recovery evidence](../testing/supplier-recovery.md).
