# UC45 — financial Excel/PDF export

`GET /api/reports/export?format=xlsx|pdf&from=YYYY-MM-DD&to=YYYY-MM-DD&channel=ALL|ONLINE|POS`

Requires FULL session and **both effective UC44 and UC45 permissions**. Accountant
seed has both. UC52 or UC45 alone grants no financial data. Unsupported/repeated
format, unknown filters, invalid period/channel or pagination parameters return
400 before report acquisition/rendering. Anonymous401, unauthorized403. Same
Vietnam `[from,to)` validation/default month as UC44. No new schema or writes.

Returns actual XLSX/PDF attachment bytes, deterministic safe filename, matching
MIME, content length, private/no-store and nosniff. No public persistent download
URL, external renderer, upload, macro or external hyperlink. Server-owned sheets
and columns whitelist only the authorized UC44 projection. XLSX monetary/ID
values are exact text cells, intentionally not Excel floating-point numbers or
formulas; this preserves numeric(18,2) values beyond Excel's precision limit and
keeps formula-looking source codes inert.

Export uses FinanceReportService on ONE REPEATABLE READ READ ONLY PoolClient.
Revenue, costs, cash and current debts are collected before COMMIT; rendering
then uses only that captured projection. All source pages are included, not the
current UI page. Maximum5000 rows **per source** (revenue/cost/cash); overflow
returns400 asking for narrower filters, never a truncated attachment. Bounded
queries retrieve at most5001 rows/source. No nested independent pool reads or
page-by-page snapshots. Normal UC44/52 reads retain their20-row pages.

Every file includes snapshot/asOf, period/channel/timezone/VND, source basis,
diagnostics and incomplete markers. Current debts remain whole-store
CURRENT_BALANCE, unfiltered by period/channel. Posted ledger is not revenue or
operating expense. On a baseline 57-table database, missing operating expenses
and operating profit stay unavailable (`Chưa xác định`, never fabricated zero).
On the additive 60-table Stage 5B schema (`database/migrations/002_expenses.sql`),
`financeExportSections` renders confirmed/provisional operating expenses,
operating profit, unallocated store amounts, and an extra
`Chi tiết phân bổ chi phí` worksheet (`<= 5000` allocations guard); see
`docs/api/expenses.md`. UC59 profit export is documented in `docs/api/profit-report.md`.

PDF uses embedded licensed full Noto Sans for Vietnamese, repeated source table
headers, wrapping and page numbers. It is an internal management report, not an
official financial/tax statement. PDF/UA certification is not claimed.

Finance UI shows Excel/PDF actions only with both permissions. Uses **applied
report criteria**, ignores unsaved form edits and page numbers; disables actions
while generating, surfaces errors/retry, validates MIME, downloads a Blob then
revokes the object URL. Navigating away aborts the request; timeout60seconds.
Export captures a **new snapshot at download time**, clearly disclosed on screen
and in the file; it does not pretend to freeze a previously opened UI response.

Runtime dependencies: ExcelJS4.4.0, PDFKit0.21.0, embedded Noto Sans/OFL. Root
workspace also declares ExcelJS so npm applies the root UUID11.1.1 security
override to its transitive dependency (workspace-only installs retained8.3.2 in
local verification). Install from repository root with the committed lockfile.
No lifecycle scripts were executed for these installations. Existing dependency
versions remain unchanged; no blanket dependency upgrade or force-audit fix.
