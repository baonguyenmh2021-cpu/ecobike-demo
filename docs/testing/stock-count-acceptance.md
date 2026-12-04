# UC30 acceptance evidence

This checkpoint extends the implemented stock-count application rather than recreating it. UC30's original criteria are TC-UC30-01 valid submission/approved adjustment, TC-UC30-02 invalid quantities/serials/stale versions without adjustment, and TC-UC30-03 authority/scope/retry/transaction rollback. User decisions DEC-UC30-01/02/03 add verified surplus cost/QC, protected stock and original-unit LOST/recovery requirements.

## Evidence by requirement

| Requirement | Executable evidence |
| --- | --- |
| Server snapshot, frozen author observations, independent Owner approval/application | `stock-counts.integration.test.cjs`, `stock-count-owner.integration.test.cjs`, `stock-count-application.integration.test.cjs`; real Chrome count/Owner/application suites |
| Invalid/null/numeric-string observations, nested serial input and exact money boundaries | `stock-count-validation.unit.test.cjs`; original HTTP validation remains |
| Protected stock, stale inventory, balanced ledger, unknown versus genuine zero cost, pending/rejected QC, omitted receiving, bound Accountant evidence and LOST recovery | `stock-count-policy.unit.test.cjs`; PostgreSQL application cases verify actual persistence/rollback/precision |
| Scope/active roles/FULL sessions/CSRF/independence/both versions and no proof leak | Original warehouse/Owner/application HTTP suites, actual database and role restoration |
| Audit rollback, same/different-key retries, competing counts, native bigint ordering and deterministic FK lock wait | Original application PostgreSQL tests; assertions and real query barriers retained |
| Changed-intent/new-Owner retry cannot invalidate an immutable applied decision | Original replay regression retains valid request/proof/stock/ledger and rejects409 |
| Client pending/retry/error retention, proof invalidation, no invented QC/cost, exact decimal transport, read-only confirmed cost and explicit recovery result | Three `frontend/test/components/stock-count-*.test.tsx` suites:20 tests, Vitest/jsdom/Testing Library. HTTP/session doubles are isolated to these component tests; production and acceptance browser flows use real APIs/PG |
| Keyboard and automated accessibility | Existing real Chrome flows plus axe WCAG2 A/AA,2.1 A/AA and2.2 AA checks at390/768/1024/1440/1920; Tab/Shift+Tab/Enter and visible3px focus tested |
| Actual receive/QC -> stale count refusal -> recount/independent apply -> held issue -> alert episode/stock ledger consistency | `wf10-stock-count.integration.test.cjs`, through real owner services/APIs on PostgreSQL |

Backend unit tests never create a Nest app or database pool; their repository doubles test domain policy/DTO boundaries, not SQL/transaction acceptance.34/34 initial standalone unit tests PASS (5709ms). Component20/20 PASS initially8.00s and finally6.73s; strict test TypeScript also PASS. Dependencies are exact dev-only versions verified against registry metadata/official docs, installed with lifecycle scripts disabled and a workspace-local ignored npm cache. Node24.15+ is required for this component toolchain. Application build output remains496.43kB.

## Workflow scope

The source definition of WF10 explicitly includes **UC28–30 and UC53**. Its implemented stock/count segment has real end-to-end service evidence; this does not implement the still-unstarted UC53 inventory report. The workflow test assumes explicitly isolated opening stock, an existing held reservation and a SENT PO as prerequisites, not acceptance of WF03 supplier approval/delivery. It then uses real receiving/QC/count/approval/issue APIs and verifies exact87.50 ->96.15 cost, unchanged protected quantities, stale refusal, one applied shortage, one issue, balanced ledger, resolved/reopened low-stock episodes and unchanged PO commitment/debt/cash. The original application15 cases also retain vehicle loss/recovery and all-or-nothing exceptions. No business request is automatically retried to conceal a race.

Keep full WF10 **IN_PROGRESS** until UC53 and its cross-module report checks exist. No whole-workflow or64-UC completion follows from component/axe results. Formal screen-reader/conformance certification was not performed; actual tested scope is reported below.

## Accessibility findings and repair

Initial new axe gate:3 old receiving/issue tests pass,7 stock-count tests fail on color contrast (`uc30-accessibility-initial.log`). A second run exposed additional desktop/tablet contrast after the first fix (`uc30-accessibility-rerun.log`). Findings were the Management brand subtitle, nav section label (4.42:1) and table headers (4.47:1), below4.5:1 for their small text. Darkened only the relevant shared Management palette colors and provided a clear dark-gold focus outline for all focusable Management controls, including selects/textareas. No axe rule, severity, element, original assertion or security check was disabled/excluded.

Accessibility assertions collect violations across states/viewports using Playwright soft assertions: **any violation still fails the complete test**, while later screens also get audited. Every report retains violations and incomplete results as JSON/attachments. Full real Chrome10/10 PASS (2.3m) after repair (`uc30-accessibility-expanded.log`); focused application2/2 PASS (59.7s) after adding an actual keyboard-focus screenshot (`uc30-accessibility-final.log`). The25 retained focused-run JSON reports cover all five widths, with zero violations and zero incomplete results. Original stale/proof/error/empty tests remain and no unexpected monitored page/console/network failures were accepted.

Actually observed final images: stock-count-application-qa-390/768/1024/1440/1920.png and stock-count-acceptance-keyboard-focus.png. Text/table wrapping, desktop/mobile layout, darker labels and visible focus are readable; existing core behavior still uses real data. This is automated WCAG-rule and observed keyboard/visual evidence, not a claim of exhaustive accessibility certification.

## Current gates and reproducibility

Run from repository root after `npm.cmd run build`:

```powershell
npm.cmd run test:components --workspace frontend
npm.cmd run test:components:types --workspace frontend
node --test --test-concurrency=1 backend/test/stock-count-policy.unit.test.cjs backend/test/stock-count-validation.unit.test.cjs
```

PostgreSQL runs require ignored local credentials, explicit local DB_NAME matching ecobike_test_codex_* and actual current_database() verification before fixtures. The current workspace uses ecobike_test_codex_nguyen_finance_20261202 without reseeding. Keep pricing/hold/inventory workers disabled except their own dedicated tests; never build backend during compiled tests and serialize browser/PG mutation suites. Chrome uses the existing Playwright config, workers1, explicit base/proxy ports and a real guarded database health response.

Initial application/workflow regression16/16 PASS (75301ms), including all15 retained application tests after extracting their unchanged guarded setup into `test/helpers/stock-count-fixture.cjs`. Original test assertions are retained. Final root build PASS (`uc30-acceptance-final-build.log`). Fresh complete backend regression, commit SHAs and post-integration results are recorded when completed in handoff; earlier failed broad runs are never relabeled as current all-pass evidence.

Fresh final entire compiled backend/PostgreSQL regression **261/261 PASS (581543ms)**, zero failures/skips/cancellations/todo (`uc30-acceptance-full-regression.log`). This includes all226 previous cases,34 new policy/DTO units and the new real WF10 implemented-segment test with its held reservation established before receiving/counting. Backend was not rebuilt and browser mutation suites did not run during this gate. Final component20/20 (6.73s), strict test types, root build and actual Chrome10+2/axe/keyboard/observed images cover the same application source. Unit, component and fresh project regression gaps from the preceding checkpoint are now closed; full WF10 still awaits UC53 and formal accessibility certification remains unclaimed.

Dependency audit reports0 high/critical and3 moderate dev-tool findings in the preexisting unchanged Nest CLI11.0.24 -> glob13.0.6/minimatch10.2.6 chain. The suggested fix is a major CLI12 upgrade; it is recorded for separate tooling validation, not silently forced into this acceptance batch. No production vulnerability is inferred from dev-tool findings. See official [Vitest guide](https://vitest.dev/guide/), [Testing Library guidance](https://testing-library.com/docs/react-testing-library/intro/) and [Playwright accessibility guidance](https://playwright.dev/docs/accessibility-testing) for the tooling approach.

Production-only dependency audit (`npm audit --omit=dev --json`) reports0 known vulnerabilities. All three moderate all-dependency findings are in the unchanged preexisting build-tool chain noted above. Guarded read-only test-schema inspection still reports57 public base tables. No migration/reseed/development mutation or immutable history cleanup was performed.


Post-integration: affected backend62/62 PASS (102065ms), component20/20 PASS (6.49s), no failures/skips/cancellations; same committed source0aba1ba as fresh full261/root build/current Chrome/axe gates. No app-source changes after those gates.

Later UC53 batch closes the missing inventory-report dependency: the same implemented WF10 segment now reads actual reports after issue and reconciles all counters, alert threshold, signed period movements and ledger. See docs/testing/inventory-report.md and latest handoff for actual newer gates. Whole workflow acceptance remains distinct: explicit opening/SENT/held-reservation prerequisites do not certify initial hold/order creation/expiry or every alternative flow. Formal assistive-technology certification is still unclaimed.
