# Visual QA checkpoint — Storefront Home

Observed with Playwright and installed Chrome against frontend, backend and isolated PostgreSQL `ecobike_test_codex_6d74e745`.

| Screen | 390 | 768 | 1024 | 1440 | 1920 | State |
| --- | --- | --- | --- | --- | --- | --- |
| Storefront Home | Observed | Observed | Observed | Observed | Observed | Responsive, no overflow or browser console errors; live category and product navigation tested |
| Product Listing | Observed | Observed | Observed | Observed | Observed | Public filtering/detail navigation tested; missing seed images use fallback |
| Product Detail | Observed | Observed | Observed | Observed | Observed | Public detail and conditional promotion preview tested |
| Login | Observed | Observed | Observed | Observed | Observed | Partial auth workflow tested |
| Management Dashboard | Pending | Pending | Pending | Pending | Pending | Not implemented |
| Management Data Table | Pending | Pending | Pending | Pending | Pending | Not implemented |
| POS | Pending | Pending | Pending | Pending | Pending | Not implemented |

Screenshots are generated under ignored `frontend/test-results/`. Keyboard focus remains visible; automated and manual accessibility acceptance of all screens is pending. Demo product photography is pending.

## UC27 follow-up — 3 December 2026

The receipt workbench, initial QC form, persisted receipt details and supplemental QC use the existing management layout and restrained green/neutral styles. Chrome tested real API/PostgreSQL with no mocks. Overflow was checked at 390/768/1024/1440/1920; screenshot inspection covered the receipt form at 390/1440, receipt detail at 1440, accessory QC at 390 and per-vehicle QC at 1440. Screenshots for this run are under ignored root `test-results/receipt-*.png`.

Initial screenshot inspection found a mobile table caption collapsing to one character per line despite passing the overflow assertion. Caption/display widths, table minimum width and inner padding were corrected; desktop headers no longer split short words and primary receipt actions gained explicit styling. Corrected form screenshots at 390/1440 and vehicle QC at 1440 were actually viewed. Exact select-label ambiguity was fixed with accessible names matching visible labels. Keyboard focus/Enter submission, client validation, empty history, persisted result and both accessory/vehicle supplemental-QC paths were tested. Exhaustive accessibility and full design acceptance remain pending.

## UC40 supplier receipt debt — 3 December 2026

Accountant receipt reconciliation and debt source panels reuse the management layout, tables, forms and neutral/green palette. Installed Chrome checked overflow at 390/768/1024/1440/1920 for confirmation form, saved proof and source/payment detail. Actual screenshots of all three views at 390/1440 were inspected, including 160-character supplier reference wrapping and the distinct recorded/paid/QC values. Keyboard focus/Enter confirmation, absent-debt state, already-recorded blocker, persisted proof and later QC confirmation were exercised. No unexpected page/console/network errors. A broader 9-test browser gate and final extended 1-test flow passed; see docs/testing/receipt-debt.md. Full accessibility/state acceptance remains pending.

## UC47 supplier lifecycle — 3 December 2026

Manager list/create and detail/edit/history reuse the shared management layout and restrained green/neutral styles. Chrome checked overflow at 390/768/1024/1440/1920 for creation/list, debt history and delivery history; keyboard Enter submits creation. Initial affected browser 1/1 PASS. Actual screenshots viewed: create/list at 390, intentional stale-edit 409 at 1440 with fields retained, debt history at 390 and delivery/proof/date at 1440. Source amounts retain cents and PO totals are labelled separately from recorded debt. Reactivation and ACTIVE/INACTIVE filtering, empty results and success are tested; only the planned supplier PATCH 409 is allowed in error monitoring. Full accessibility/UC47 acceptance remains pending.

## UC26 technical SKU proposals — 4 December 2026

Warehouse creation, technical editing, reference-image metadata and frozen activation proposals reuse the management shell and green/neutral system. Installed Chrome checks overflow at390/768/1024/1440/1920 for create/proposal/submitted/error views. Keyboard Enter saves and submits; duplicate/stale errors retain fields, reload recovers persisted state, and unmatched filtering is empty. No fake upload or activation is presented. Only the two explicitly planned write409s are allowed; no unexpected page/console/network errors.

Actual screenshot review: create390, proposal1440, then corrected proposal390/submitted1440/error390. Corrected oversized blue checkbox, long-SKU heading and bold technical input text; final summary groups VND without converting whole money to Number and labels Vietnam-local time. Final submitted390/1440 screenshots were re-inspected after that polish. Combined Chrome12/12 and final affected2/2 pass; see docs/testing/product-drafts.md. Actual media/content verification, component testing, exhaustive accessibility and full UC26/WF06/UC55 acceptance remain pending.

## UC55 new-SKU Owner decisions — 4 December 2026

Review shows frozen technical/image/price/policy data, current source/brand context, independent reasoned decisions and unapplied/applied history. Chrome exercises actual due-time waiting, keyboard approval, activation/reload/public visibility and rejection/warehouse correction/new request. A stale decision409 retains entered reason until reload. Proposal/actual SKU states are distinct and prices retain cents. Checkbox/image-review statements are fixture declarations; external sample content is not actually downloaded or certified by these tests.

Overflow checks at390/768/1024/1440/1920 cover proposal/scheduled/active/rejected/error views. Actual screenshots viewed: initial proposal390/active1440, then final error390/scheduled1440/active390/rejected1440. After review, image links gained explicit labels/underlines and current brand context became visible. Combined Chrome14/14 PASS; only the one intended conflict in its stale case is permitted, with no unexpected page/console/network errors. Additional populated/empty list checks are recorded in pricing evidence/handoff. Component testing, exhaustive accessibility, real media verification and complete UC55/WF06 acceptance remain pending.

Populated lists and an empty later page also pass all five widths. Actual list1440, keyboard-focused row action390 and empty390 were viewed; filter styling/spacing and unbroken money/status text were corrected. Final list1/1 PASS, then final complete affected UC55 Chrome3/3 PASS (37.8s) after backend component-default correction. The final phone action/table screenshot was re-inspected. The table scrolls inside its container, and keyboard focus exposes the action column without document overflow.

## UC55 ACTIVE-SKU repricing and exact catalogue prices — 4 December 2026

Real warehouse proposal → independent Owner decision → DB-clock due application → old/new checkout checks. Price-only screens explicitly retain ACTIVE, current price and unchanged warranty; NULL policy and empty image metadata remain explicit. A planned overlap409 keeps the entered price/date/reason. Five widths390/768/1024/1440/1920 cover scheduled/applied/error states with keyboard submission and page/console/network monitoring. Actual screenshots inspected: warehouse390/applied1440, final conflict390/scheduled1440. No new policy or media verification is implied.

Catalogue maximum decimal(18,2) is displayed as9.999.999.999.999.999,99 VND without Number conversion, with five-width home/list/detail overflow assertions. Actual screenshots inspected: detail390/list1440 and final home390/home1440. Private reference: image metadata is excluded by read-only public projection, retaining original rows; explicit placeholders replace no product with an invented photo. Initial combined Chrome21/22 exposed real reference-URL DNS errors; those errors were fixed rather than ignored. Affected catalogue4/4 passed before the added home coverage; final combined evidence is recorded in the handoff/testing document. Full accessibility/component/workflow/media acceptance remains pending.

## UC26/UC55 proposed warranty versions - 4 December 2026

Warehouse form reuses the management design system with existing/new policy source selector, labelled version/month/terms/maintenance fields, explicit unpublished status and nullable component help. Owner review distinguishes proposed/approved/rejected versions and preserves multiline escaped text. Tests use real proposal/decision/due-time/reload and duplicate-version conflict with entered terms retained. Five widths390/768/1024/1440/1920 check document overflow; keyboard submission and page/console/network monitoring apply. Initial form390/review1440 and final conflict390/applied1440 screenshots were actually viewed. No unsupported image verification or customer-warranty registration is implied.

Initial combined23/25 caught a real invalid HTML pattern and hidden conflict message; source was corrected with an escaped Unicode-v pattern and public business error code. Assertions remained intact. Final affected Chrome14/14 PASS (3.3m), including both new policy cases and existing pricing/drafts/repricing/checkout/catalogue. Exhaustive accessibility/component/full-workflow acceptance remains pending.

## UC26/UC55 ACTIVE warranty-only proposals - 4 December 2026

Warehouse has a separate current-policy/new-policy section; Owner detail explicitly retains ACTIVE and selling price, separates current from proposed policy and displays a dedicated policy schedule instead of price history. Real guest checkout before/after and stale-policy quote refusal are asserted. Five widths390/768/1024/1440/1920 check form/approved/applied/overlap/list/empty states, keyboard submit and errors retaining input. Initial approved390/form1440/overlap390 screenshots were viewed; visual review corrected shared activation wording and list/current-SKU help. Final form390/applied1440/list1440 screenshots were re-inspected. No photo/publication or customer-warranty activation is fabricated.

Combined Chrome16/16 PASS (3.8m), final affected3/3 PASS (1.2m) after wording polish, real API/isolated PostgreSQL and one worker. No unexpected page/console/network errors; only the intentionally tested price-proposal409 is permitted. Full component/accessibility/UC/WF06 acceptance remains pending.

## UC55 unapproved recovery - 4 December 2026

Installed Chrome, real API/guarded PostgreSQL, one worker: final combined19/19 PASS (3.4m). Recovery3 cases include legacy malformed/null amount, expiry/stale-source409 with reason retained/reload/reject/resubmit, and stale ACTIVE policy rejection followed by a normal approval. Widths390/768/1024/1440/1920, keyboard submission and overflow/state/error monitoring pass. Planned legacy detail409 and stale POST409 are explicitly expected; unexpected failures are not suppressed.

Actually inspected screenshots: pricing-recovery-invalid-final-1440.png, pricing-recovery-conflict-390.png and pricing-recovery-active-1440.png under ignored test-results. Desktop hierarchy/current-source/final summary and phone wrapping/input/error/button alignment are readable; focus outline is visible. Original malformed detail still displays its conflict warning alongside the explicit safe final status/source summary. No product image/content certification is claimed. Full component/screen-reader/accessibility and complete UC/WF acceptance remain pending. Initial17/19 failed run and numeric bigint order fix are preserved in docs/testing/pricing-recovery.md.

## UC30 count authoring - 4 December 2026

Combined real Chrome8/8 PASS (54.2s), final affected2/2 PASS (11.4s) after screenshot-driven fieldset grid/input alignment repair. Five widths390/768/1024/1440/1920, keyboard Enter submit, blank actual inputs, explicit recount attestation, empty and stale error retention pass. Actual screenshots inspected: test-results/stock-counts-form-390.png, stock-counts-stale-390.png (both re-viewed after fix), and stock-counts-submitted-1440.png. Management navigation, headings and separate aggregate/per-unit observations remain consistent. Only planned stale POST409s; no unexpected monitored page/console/network failures. Full screen-reader/component/accessibility and complete UC30/WF10 acceptance remain pending.

## UC30 Owner decisions - 4 December 2026

Real Chrome combined16/16 PASS (3.6m), final affected3/3 PASS (27.7s); workers1, API/guarded PostgreSQL. Five widths390/768/1024/1440/1920, keyboard Enter, empty/list/review/approved/rejected/stale/unproven states and retained reason pass. Only planned stale decision409 allowed, no unexpected monitored page/console/network failures. Actual screenshots observed: stock-count-owner-review-390.png, approved-1440.png, stale-390.png and unproven-1440.png; final approved1440/stale390 re-viewed after reload-button action styling fix. Original snapshot/serial observations remain separate and readable, focus visible, final status says not applied. Missing/tampered package renders no quantities/decision controls. Full screen-reader/component/accessibility and whole UC30/WF10 acceptance remain pending.


## UC30 application - 4 December 2026

Real Chrome combined10/10 PASS (1.4m) and polished application2/2 PASS (30.2s), real API/isolated PostgreSQL, no retries. Five widths390/768/1024/1440/1920 assert overflow; inherited cases retain keyboard Enter, stale reason, empty/unproven/error/final checks. New flows cover actual warehouse/Accountant/Owner roles, LOST/recovery/QC and rendered exact applied weighted cost. Actually viewed recovered390 and surplus1440, then polished surplus1440 and Accountant768. Original/applied sections remain distinct; labels localized and actual applied quantities/current mean added. Accountant reload styling was corrected after observation; final recheck is recorded in application testing notes. No unexpected monitored page/console/network failures in passing runs. Full screen-reader/component accessibility and whole UC30/WF10 acceptance remain pending.

Final UC30 application recheck: compiled current backend dependent41/41 PASS and real Chrome10/10 PASS (1.4m), no retries/skips. Keyboard Enter performs atomic Owner application; original stale/error/empty/proof tests retained. Actual final stock-count-application-qa-390/768/1024/1440/1920.png images were each observed. Fixed inherited anywhere wrapping so tablet table headers break at words; no document overflow at any width. Accountant reload uses shared action styling; observed original/applied evidence and exact60.91 mean remain readable. No unexpected monitored console/page/network errors. Full screen-reader/component and complete UC/workflow acceptance remain pending; source/testing details in docs/testing/stock-count-application.md.


## UC30 acceptance extension - 4 December 2026

Real Chrome10/10 with added axe audits across390/768/1024/1440/1920 PASS (2.3m), focused2/2 PASS (59.7s). Initial contrast failures were retained in logs and repaired through actual Management colors, without excluding rules/nodes. The25 retained focused JSON reports have zero violations/incomplete results for WCAG2/2.1/2.2 A/AA tags. Tab/Shift+Tab focus order, solid3px outline and Enter atomic application are asserted. Actually viewed all five final QA screenshots again and stock-count-acceptance-keyboard-focus.png; phone/tablet wrapping, desktop tables and focus are readable. No unexpected monitored page/console/network failures. These are automated/observed checks; formal screen-reader certification is unclaimed. Full WF10 still includes unimplemented UC53; see acceptance matrix.
