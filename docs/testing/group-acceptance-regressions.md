# Cross-group acceptance regressions

Runtime source: procurement recovery `6d1b3cf` (backend unchanged from recovery source `5a21303`), integrated before this sweep. Real Chrome/API, local guarded expense test DB, all workers disabled, one browser worker and no concurrent mutation suites. This is automated acceptance evidence, not a declaration of complete 64-UC/16-workflow acceptance.

The explicit 24-file integrated sweep ran 35 cases: 27 PASS, 8 FAIL in 14.6m. All failures remain in `logs/group-closure-browser-20261213-run1-failures.log` and `test-results/group-closure-run1/`. They were not skipped or converted into success. Passing cases include receipt/QC/debt, online payment/confirmation/issue/shipping/invoice, return/repair parts/progress, stock-count loss/recovery and Owner decisions, expenses/profit/report exports, and source privacy.

## Corrections

- Debt/cash assertion assumed its new payment appeared on cash page one despite retained future-dated fixtures. Filter using the actual source transaction's Vietnam posting day, then retain the exact-one cash-source row and posted-amount/status assertions. No source transaction or fixture history is deleted.
- Image test assumed the newest public products had photos. Many isolated fixtures legitimately have none, and public `reference:` metadata is excluded. Create two explicit guarded catalogue fixtures with actual existing local WebP assets, unique public image rows and valid vehicle type/category references. Keep all load/unique-asset/no-console/no-network/404/Axe/overflow assertions. These are test illustrations, not the user's actual vehicle photographs or evidence of completed upload/content verification.
- Finance empty-period response actually returned 200 in 5268ms according to the retained trace, after the old 5s element wait expired. Wait for the exact GET period response, assert 200, then keep empty/current-balance UI assertions. No timeout, server-error or amount assertion is removed.
- Inventory/revenue/finance/POS forbidden tests expected old generic copy after the shared layout gained a proactive forbidden screen. Require its exact heading plus direct API 403 and retain absent tables/links and Axe checks; do not grant permissions or bypass route guards.
- POS fixture assumed a 500000 discount exceeded whatever policy was currently stored. Configure a known threshold through the actual Owner policy API, preserve its audit and restore original configuration through that API in finally. Fixture vehicle quantity now equals its one serial; opening ledger is created atomically with the new fixture, not backfilled into old records. Keep the real independent Owner approval, persisted draft, completion, invoice and zero-error assertions.
- Stock-count accountant check matched both sidebar and breadcrumb links. Scope the original exact link assertion to the named management navigation; keep weighted-cost/inventory/ledger and independent approval assertions unchanged.

The first corrected 13-case run also exposed a new media fixture omission (`ck_products_2`: vehicles require vehicle_type_id). Its transaction rolled back. Correct the fixture with an existing valid vehicle category/type; never alter the schema/constraint. Preserve that failed run before retrying the affected case.

Remaining actual functionality is tracked in `docs/handoff/group-closure.md` and the UC CSV. Fixture/selector repairs are not implementation of draft editing/cancellation, standalone warranty policies, manual cash closure/reversal, media upload or external bank/mail verification. No VERIFIED promotion or invented percentage.

## Recheck outcome

- Corrected related suite: 12/13 PASS in 4.8m; only the new media fixture failed its required vehicle-type constraint. Preserved in `logs/group-closure-fixes-20261213-media-fixture-failure.log` and `test-results/group-closure-fixes-media-failure/`.
- Corrected media case: 1/1 PASS in 24.6s (`logs/group-closure-media-final-20261214-browser.log`), keeping all original load, multiple-assets, error, viewport and Axe assertions.
- All eight failures from the original 35-case run now have passing rechecks. This is 27/35 followed by 12/13 and 1/1, not a claimed single clean 35/35 run. Runtime source remains unchanged. Owned servers stopped after every suite; fixtures/settings changes are isolated and the POS threshold was restored through the Owner API.
- Observed actual corrected media home 1440 and POS 390 screenshots; those observations do not imply every screenshot was manually inspected or that the images are original user photographs.
