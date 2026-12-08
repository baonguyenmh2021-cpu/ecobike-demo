# UC59 — Owner Profit Report & UC45 Profit Export API

## Endpoints
- `GET /api/reports/profit?from=YYYY-MM-DD&to=YYYY-MM-DD&channel=ALL|ONLINE|POS&page=1&costPage=1&expensePage=1`
  - Requires `FULL` session, effective `UC59` permission, and active concrete `OWNER` role (`r.code = 'OWNER' AND NOT r.is_abstract AND NOT u.must_change_password AND e.status = 'ACTIVE'`). Non-Owner roles or delegated custom roles holding `UC59` receive `403`.
  - Unknown filters, `cashPage`/`format`, invalid dates, `from >= to`, bad channels, or invalid pagination return `400`.
  - Executes inside ONE `REPEATABLE READ READ ONLY` transaction composing `RevenueReportService.readOnClient` and shared `readCostReportOnClient`, sets `Cache-Control: private, no-store`, and performs zero mutations.
- `GET /api/reports/profit/export?format=xlsx|pdf&from=YYYY-MM-DD&to=YYYY-MM-DD&channel=ALL|ONLINE|POS`
  - Requires `FULL` session, effective `UC59` AND `UC45` permissions, and active concrete `OWNER` role. Returns `403` for Owner lacking `UC45` as well as Accountant (`UC44`+`UC45` without `UC59`/Owner) and Manager.
  - Enforces max `5000` rows per source (`revenueTotal` / `costTotal`), returning `400` instead of truncated attachments. Renders exact text XLSX cells (`@`) and landscape Vietnamese PDFs using `renderWorkbook` / `renderPdf`.

## Recognition & Completeness (`DEC-REPORT-01..05`)
- **Gross Profit:** `netRevenue - netCogs` (`SALE` after stored discount minus completed `PASSED` `RETURN` snapshots, and stored line-total `cogs_amount` / `cogs_reversal_amount`). Never conflates `cash_transactions` inflows/outflows with revenue or profit (`no cash property`).
- **Gross Margin (%):** exact `bigint` half-up rounding to `2` decimals; `status: 'NOT_APPLICABLE', percentage: null` when `netRevenue <= 0` (e.g., return-only periods).
- **Incomplete COGS/Revenue:** missing `cogs_amount`, missing earlier `cogs_reversal_amount`, missing sale/return dates, or `v_revenue_events` mismatch sets `grossComplete = false`, `grossProfit = { status: 'INCOMPLETE', amount: null }`, and `grossMargin.status = 'INCOMPLETE'` (never hidden as zero).
- **Operating Expenses & Operating Profit:** on a 57-table database without `002_expenses.sql`, returns `operatingExpenses = { status: 'STORAGE_REVIEW_REQUIRED', amount: null }`, `operatingProfit = { status: 'INCOMPLETE_EXPENSES', amount: null }`, `complete = false`, and exports `"Chưa khả dụng"`. On the 60-table schema (`database/migrations/002_expenses.sql`), composes `ExpenseReadService.readPeriodSummaryOnClient` on the same `REPEATABLE READ READ ONLY` transaction: returns `OPEN_PERIOD_UNCLOSED` (`amount: null`) when open months have no confirmed allocations, `PROVISIONAL` when open months have schedules, `COMPLETE` (when all months are `CLOSED` and `ALL` or allocated), or `PROVISIONAL_UNALLOCATED` (channel filter with unallocated zero-sale `SHARED` lines). See `docs/api/expenses.md`.
