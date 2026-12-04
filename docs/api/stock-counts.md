# UC30 snapshot, draft and submission

Approved application, surplus QC/source proof, Accountant confirmation and found-unit QC are additive in [stock-count-application.md](stock-count-application.md). Approval-only remains distinct from APPLIED. Historical segment details below do not bypass application proof/classification gates.

All routes require active employee, authenticated session and UC30. Writes require CSRF, UUID Idempotency-Key and strictly validated bodies; all unknown/repeated query fields refuse. IDs are positive bounded bigint strings. Errors follow the existing envelope:400 invalid input,401 missing session,403 permission/CSRF/creator scope,404 missing count,409 stale/unproven/inconsistent source or changed key reuse.

| Method/path | Contract |
| --- | --- |
| GET /api/stock-counts/options?q=&page=1 | Search literal SKU/name, max100 chars,20 rows, numeric descending IDs, true total. Only products with inventory records. |
| POST /api/stock-counts/snapshots | {productIds:string[1..50]}, unique. Result snapshotId UUID, capturedAt server time, stocks[] with productId/sku/name/kind/systemQty/reservedQty/quarantineQty/inventoryVersion/units. Units include id/frameNumber/status/reservedOrderId. No cost or approval supplied by client. |
| POST /api/stock-counts | {snapshotId,items:[{productId,expectedInventoryVersion,countedQty,frameNumbers:string[],reason}]}. Exactly the snapshot SKU set, actual integers0..2147483647, no duplicate/foreign frames. Must still match current source. Creates DRAFT/version1 and immutable proof; result includes identity/status/version/snapshot/items. |
| GET /api/stock-counts?status=&page=1 | Empty/all or DRAFT/SUBMITTED/APPROVED/REJECTED/APPLIED,20 rows, true total, native bigint descending before pagination. |
| GET /api/stock-counts/:id | Header identity/status/countedAt/createdBy/approvedBy/version, aggregate and serial items, original-proof availability, latest approval summary. Aggregate items have vehicleUnitId null; serial observations have systemQty1, countedQty0/1. Do not sum both kinds. Historical frame display comes from original audit; absent proof yields null rather than a current-frame substitution. |
| POST /api/stock-counts/:id/submit | {expectedVersion,reason}. Creator only, DRAFT only; reason5..1000 without controls. Verifies exact immutable original/current source and stored observations, then creates one STOCK_COUNT/OWNER request and SUBMITTED/version+1. Returns id/status/version/approvalId/authority and audited before context. |

Snapshot and line IDs are evidence references, not authorization. Same-key replay is actor/payload bound; it never restores stock or resets a newer state. Reads are repeatable-read/read-only; mutations use one READ COMMITTED/client with operation advisory key and domain locks. No changes to baseline schema/seed/history.

The initial warehouse segment did not implement Owner decision or apply endpoints; the additive Owner continuation is documented below, while apply remains pending. SUBMITTED means waiting for independent approval and has zero inventory/cost/financial effect. The user's Owner authority decision is recorded in docs/requirements/stock-counts-business-rules.md; do not grant unrelated UC55 pricing permission to simulate stock-count authority.

## Independent Owner review and decision (additive)

These routes require authenticated FULL session, actual active OWNER role and active employee, independently of warehouse UC30 or pricing UC55. Service revalidates role on the same read/write client; writes lock actor records before replay/decision. No baseline permissions/grants/auth-me fields change.

| Method/path | Contract |
| --- | --- |
| GET /api/stock-count-approvals/access | Authenticated self-capability only {canDecide:boolean}; other/inactive roles or limited sessions return false. No query fields. |
| GET /api/stock-count-approvals?status=SUBMITTED&page=1 | SUBMITTED/APPROVED/REJECTED or empty/all;20 rows/true total, native bigint approval-ID descending before paging. Each row contains count id/code/countStatus/version/countedAt and approvalId/status. |
| GET /api/stock-count-approvals/:id | :id is stock_counts ID, not approval ID. Header/actor/status/versions and safe approval summary; originalProofValid, sourceCurrent (null after final), issues, canApprove/canReject; package is original snapshot/items only when complete proof is valid, otherwise null. Issues ORIGINAL_PROOF_INVALID/SOURCE_CHANGED/EXPIRED. Duplicate/missing request409; missing count404. |
| POST /api/stock-count-approvals/:id/decision | Exactly {expectedVersion,expectedRequestVersion,decision:'APPROVED'|'REJECTED',reason}. Positive integer versions up to2147483646; trimmed5..1000 reason without controls. CSRF and UUID Idempotency-Key. Strict body/no query fields. Independent actor and matching original proof/status/versions; approval revalidates live inventory/expiry. Reject may close original-proven stale/expired source. Result id/status/version/approvalId/approvedBy/decidedAt/audited before context. |

Other/limited/inactive roles, self-decision or invalid CSRF403; bad fields/IDs/key/query400; stale/expired-approval/final/unproven/mismatched data409. Foundation envelope unchanged. Domain writes: key advisory -> actual actor/role/employee SHARE locks -> count header UPDATE lock -> request UPDATE lock -> current inventory SHARE validation for approval -> request/header writes -> immutable audit. No inventory/vehicle row UPDATE, movement or financial effects.

Warehouse detail adds reason/approverId/decidedAt to existing approval summary. Warehouse UI shows actual final decision/reason and distinguishes APPROVED-not-applied from REJECTED. Existing warehouse routes/bodies remain supported. Approved application endpoint is still not implemented.
