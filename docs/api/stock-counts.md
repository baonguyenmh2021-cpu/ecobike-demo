# UC30 snapshot, draft and submission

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

This segment does not implement Owner decision or apply endpoints. SUBMITTED means waiting for independent approval and has zero inventory/cost/financial effect. The user's Owner authority decision is recorded in docs/requirements/stock-counts-business-rules.md; do not grant unrelated UC55 pricing permission to simulate stock-count authority.
