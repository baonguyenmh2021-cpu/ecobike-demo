# UC53 inventory reporting

`GET /api/reports/inventory` and `GET /api/reports/inventory/:productId` require a current session with effective UC53 permission. The baseline grants UC53 to MANAGER; inherited RBAC remains authoritative, not a client role or `authorized` flag. Password-change-only sessions have no UC53 permission. Anonymous requests receive 401, unauthorized sessions 403. Successful responses use `Cache-Control: private, no-store`. No export endpoint or public exact-stock projection is added.

## Filters and period

- `sku`: optional exact, case-sensitive literal SKU, trimmed, maximum 100 characters, no control characters. No SQL pattern interpretation. List only; detail identifies its SKU by product ID.
- `from`, `to`: valid ISO calendar dates, year 2000–9999, `from < to`. Each omitted boundary defaults to the current calendar month's respective boundary in Asia/Ho_Chi_Minh. Period is **[from, to)**, midnight Vietnam time, independent of connection/server timezone. Invalid calendar dates, timestamps, repeated scalar parameters and unsupported query fields return 400.
- `page`: list page 1–999999, fixed 20 rows, descending native numeric product ID. Detail requires page 1.
- `movementPage`, `unitPage`: independent detail pages 1–999999, fixed 20 rows. Movements sort by event time then native numeric movement ID descending; serials by native numeric unit ID descending.

Example: `/api/reports/inventory?sku=SKU-001&from=2026-11-01&to=2026-12-01`. Nonexistent filters/pages return an empty list; unknown product detail returns 404; invalid bigint IDs return 400. Detail rejects SKU filters. Changing the movement period never claims to reconstruct past inventory.

## Response semantics

Common fields: `at` (database transaction snapshot timestamp), `timezone`, `from`, `to`, `sku`, `page`, `pageSize`, `total`, `entries`.

Every entry includes product ID/SKU/name/kind/status; current `onHand`, `reserved`, `quarantine`, `minimum`, inventory `version`; `available = onHand - reserved - quarantine`; `state` LOW/OK/INCONSISTENT. LOW means strictly below minimum. Missing inventories remain null/INCONSISTENT, never invented zero stock. Inactive/draft products remain visible internally.

`incoming`, `outgoing` (positive magnitude) and `net` are signed-movement sums within the selected period. All-time `ledgerBalance` and `ledgerMatches` compare stock movements with **current** physical inventory. A mismatch is diagnostic, potentially reflecting a missing legitimate opening balance; GET never inserts opening movements or changes stock. Aggregate quantities are exact decimal integer strings, avoiding JSON numeric overflow. Counts stored as PostgreSQL integers remain numbers.

Detail also includes `movementTotal`, `movements`, `unitTotal`, `units`, `unitStates`, `physicalUnits`, `serialMatches`, `movementPage`, `unitPage`. Movements expose IDs, event time, type, signed quantity, source type/ID and optional serial ID. Units expose internal frame number, ID, current status and `physical` membership. Unit status totals cover all serial pages. `serialMatches` compares physical unit count with current quantity for vehicles; accessories return null. It is a quantity diagnostic, not certification of reservation/QC provenance.

Physical vehicle statuses: AVAILABLE, RESERVED, QC_PENDING, RETURN_QC, UNSELLABLE. **ALLOCATED has already left physical inventory in UC28**, while LOST/DELIVERED are also excluded. LOST frame/history remains reportable. A recovered unit remains physical and quarantined as QC_PENDING until actual QC acceptance. Period filters apply to movements, not current serial state (baseline has no unit-status event timestamp suitable for a historical serial report).

UC53 does not disclose actual/average/supplier cost, actor IDs, operation/idempotency keys, private approval evidence or customer information. Cost/valuation/profit reporting belongs to its respective permission and UC; this quantity report never prices quarantined stock or recomputes historical sale COGS.

## Consistency and ownership

Each report uses one PoolClient and `REPEATABLE READ READ ONLY`, count/page/stock/movement/serial reads on one snapshot, commit or rollback and release. All filter values are bound parameters. No schema/migration, seed, inventory/ledger/audit/debt/cash write or worker is introduced. Existing authentication may update its session last-seen metadata; the reporting domain itself is read-only. Pagination across separate requests gets fresh snapshots, shown by `at`.

Frontend: `/management/inventory-report` and `/:productId`, permission-gated Management navigation; exact SKU/date form, retry/loading/error/empty states, URL-backed filters and pages, native links, keyboard controls and responsive tables. Detail links retain the applied date period. Data clears when a new request starts; superseded/unmounted request results cannot replace current state.
