# UC45 verification

Scope: actual Excel/PDF over the existing UC44 financial projection; expense
persistence/confirmed allocation/UC59/WF15 remain deferred. Development
ecobike_db is never touched; fixtures use the existing guarded isolated test DB,
not a reseed or migration. Workers remain disabled.

- `backend/test/report-export.unit.test.cjs`: strict filters/format, exact large
  money and formula/hyperlink-looking text, actual PDF font/pagination, export
  overflow rejection, both-permission guard metadata/denials.
- `backend/test/report-export.integration.test.cjs`: real authenticated HTTP and
  PostgreSQL, XLSX parsed back with ExcelJS,23 extra sale fixtures prove export
  includes later pages, shared revenue/cost sums, explicit current-balance and
  unavailable markers, MIME/attachment/cache headers, actual PDF bytes, invalid
  requests and source immutability. Original isolated fixture history retained.
- `frontend/test/components/finance-export.test.tsx`: permission visibility,
  actual Blob/download/object-URL cleanup, exact applied filters, business and
  wrong-MIME errors/retry.
- `frontend/test/e2e/report-export.spec.ts`: installed Chrome/real API/guarded PG,
  real downloads parsed after unsaved filter edit, error recovery, Manager denial.
- Existing Finance browser suite supplies five-width screenshots/full-page axe,
  keyboard/filter/source immutability coverage with the added export controls.

Initial affected compiled backend75/75 PASS (210619.6004ms),0fail/skip/cancel/todo,
`uc45-focused.log`; covers new UC45 plus existing UC44/52/53. Component37/37 PASS
(81.81s), strict types PASS after replacing an unavailable matcher with the
native button.disabled assertion; failed type log preserved. No assertion or
security bypass. These are affected gates, not a complete project regression.

Actual integration PDF13 pages rendered with local PyMuPDF1.26.7 and observed
as contact sheets plus full-size pages1/9. Vietnamese text extracted correctly,
no clipped source rows observed; headers repeat on continuation pages and
footer numbers are consistent. Exact text-cell XLSX structure tested, no claim
of an interactive desktop Excel visual review. Artifacts live in ignored
test-results/uc45-files, including actual XLSX/PDF and rendered pages.

Final optimized root build PASS (`uc45-optimized-build.log`), main497.73kB.
Final affected compiled backend **169/169 PASS** (263704.5637ms),0fail/skip/cancel/todo
(`uc45-regression-final.log`), including17 UC45 parent/subcases, earlier reporting,
cash/debts/receipt payments/refunds/invoices/shipping and foundation guards,
validation, transactions and logging. Initial168-case gate also passed before
the source-reader optimization; it is superseded by this final169-case gate.
Component **38/38 PASS** (82.35s), strict types PASS (`uc45-components-release.log`,
`uc45-component-types-release.log`), including disabled duplicate actions and
unmount abort. Later button styling is covered by the final build/Chrome gates.

Final API/XLSX/PDF parity CLI PASS,27 source codes, exact period/net revenue/net
COGS and unavailable/current-balance markers, page numbers and text bounds.
Final compact PDF9 pages rendered/observed, with repeated headers and embedded
Vietnamese. Reproduce after the integration test with
`python backend/test/tools/verify-report-pdf.py` (local PyMuPDF1.26.7 required).
Artifacts: ignored test-results/uc45-files/release-page-*.png and release-contact-*.

Initial Chrome4/5: actual UC45 download test passed, but existing empty Finance
test found the page still loading after the unchanged5000ms expectation. Trace
retained in ignored test-results/uc45-browser-initial-artifacts and uc45-browser.log.
Profiling found repeated per-order order_items scans in shared revenue CTE.
Replaced with one grouped item_totals join, preserving all original validity,
NULL, discount, return and snapshot rules; added real empty-order integration
case. Guarded same empty-period read measured approximately2.3s before /0.49s
after (local observations, not a performance SLA). Tested jit=off was slower;
no JIT setting change was applied. No timeout/expectation/axe exclusion changed.

Production npm audit0 vulnerabilities (`uc45-production-audit-final.log`); full
audit has3 existing moderate dev-tool findings (@nestjs/cli/glob/minimatch),
no high/critical (`uc45-full-audit.log`). ExcelJS UUID is overridden11.1.1;
all pre-existing lockfile package versions are unchanged. No force-audit fix,
external hook or install script execution.

Final delivery root build PASS (`uc45-delivery-build.log`), main497.73kB.
Actual installed-Chrome **5/5 PASS**, zero retries,1.1m (`uc45-browser-delivery.log`):
UC44/52 existing report flows and UC45 real Excel/PDF downloads over real API/PG.
Final Finance screenshots390/768/1024/1440/1920 were actually observed after
button styling.16 full-page axe reports0violations/0incomplete, archived in ignored
test-results/uc45-release-browser. Keyboard, responsive/overflow, empty/invalid,
role denial and console/network checks retained; no timeout/assertion weakening.
No PDF/UA or formal assistive-technology certification claim.

Guarded read-only schema check57 base tables/0 proposed expense tables; owned
ports3015/5185 verified closed. Canonical integration post-gate **24/24 PASS**
(30584.3764ms),0fail/skip/cancel/todo (`uc45-post-integration.log`), same compiled
source, no backend rebuild during tests. Sourcebdada8af42ff3ef6724426a0f66ae668139e5dac
plus feature checkpoint843c606 fast-forward integrated and pushed to
codex/fullstack-integration. Feature push also succeeded. Draft PR creation
returned connector403 Resource not accessible by integration; no PR URL invented.
Full UC45 expense-dependent acceptance/WF15/64-UC acceptance remain IN_PROGRESS;
these tested existing-schema segments are not VERIFIED.
