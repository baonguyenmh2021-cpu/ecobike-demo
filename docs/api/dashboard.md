# UC54 — Owner Overview Dashboard API

`GET /api/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&channel=ALL|ONLINE|POS&kpis=revenue,cash,inventory,approvals`

## Access Control & Snapshot Discipline
- Requires `FULL` session scope, effective `UC54` permission, and active concrete `OWNER` role (`r.code = 'OWNER' AND NOT r.is_abstract AND NOT u.must_change_password AND e.status = 'ACTIVE'`) via `requireActiveOwnerOnClient`. Delegated non-Owner roles granted `UC54` receive `403`.
- Unknown query parameters, invalid calendar dates, `from >= to`, unsupported `channel`, duplicate/unknown `kpis`, or repeated parameter arrays return `400`.
- Runs inside ONE `REPEATABLE READ READ ONLY` transaction on `TransactionService`; responses set `Cache-Control: private, no-store` and never repair or write data.

## KPI Projections & Partial Failure Isolation
- **`revenue`** (`PERIOD`, Vietnam `[from, to)` + `channel`): composes `RevenueReportService.readOnClient`, returning net revenue (`SALE` minus `RETURN`, before VAT), delivered order count, timing/view diagnostics, and exact source tables (`orders`, `order_items`, `return_requests`).
- **`cash`** (`PERIOD`, Vietnam `[from, to)` + `channel`, `scope: ORDER_PAYMENTS_AND_REFUNDS`): composes posted `PAYMENT` inflows and `REFUND` outflows from `cash_transactions`, `payments`, and `refunds`, plus unposted/orphan reconciliation counters.
- **`inventory`** (`CURRENT`, `periodFiltered: false`, `channelFiltered: false`): sums sellable `ACTIVE` SKU quantities (`onHand`, `reserved`, `quarantine`, `available`, `lowSkus`, `missingInventorySkus`) from `inventories` and `products` without disclosing unit costs or stock valuation.
- **`approvals`** (`CURRENT`, `periodFiltered: false`, `channelFiltered: false`): groups `SUBMITTED`/`PENDING` counts, expired count at `asOf`, and oldest timestamp from `approval_requests` without exposing raw payloads or PII.
- Each KPI executes inside a PostgreSQL `SAVEPOINT`: a failing KPI rolls back to its savepoint and returns `{ status: 'ERROR', message }` without replacing values with `0`, allowing the client to render the other KPIs and retry only `?kpis=<failed>`.
