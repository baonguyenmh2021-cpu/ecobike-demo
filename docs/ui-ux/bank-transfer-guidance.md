# Manual bank-transfer guidance, 23 December 2026

Feature branch: `codex/nguyen/bank-transfer-qr`.
Initial text release: [7228dd6](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/7228dd66b96b821a8398aeb179e485fb0fd9f12b).

The former checkout success message told customers to contact the store for
bank details. A shared, responsive instruction section now shows the public,
user-approved BIDV receiving details, exact VND amount and source-bound memo in
checkout success, private customer/verified-guest order detail and saved POS
bank-transfer drafts. Keyboard-accessible actions copy the memo or all payment
details. Clipboard errors keep selectable text available. The original QR,
when supplied as an asset, has a download link and a fixed-QR explanation.
Nothing marks an order as paid when viewing/copying/downloading instructions.

## Original image gate - resolved

Initially the picture was visible in chat but no original file existed in the
workspace. After the user sent the image again, the exact matching701x860 image
was recovered from the clipboard and saved as lossless PNG without cropping or
regenerating its QR: `frontend/src/assets/payments/bidv-qr.png`.

SHA256 `d5b35c763c2df6003aa2b00282fd41cb4d709996c2f055f235a8fd4052293f66`,
209374 bytes. OpenCV5.0.0 decodes the approved receiving account, fixed QR,
VND/no amount/no memo and a valid CRC. The public VietQR bank directory confirms
BIDV/BIN970418. Name is read from the user-supplied image, not a bank-name lookup.
See `docs/submission/bank-transfer-qr-verification.json` and the read-only
`scripts/verify-bank-qr.py`; the application does not require OpenCV.

The shared component now supports the original PNG and preserves its download
extension. Missing/broken and ambiguous JPG+PNG configurations retain the text
fallback. The real browser test now **requires the reviewed PNG**, checks its
dimensions and downloaded bytes against the approved hash; it no longer treats
the missing-image browser branch as successful image delivery. Component tests
retain the missing/broken-image and clipboard-failure coverage.

Image follow-up verification: root build PASS12.28s, components25/25 PASS,
strict component/affected E2E types PASS. Actual Chrome5/5 PASS, real API and
guarded local57-table PostgreSQL; unchanged payment/POS/invoice/OTP/denial
assertions, five-width full-page Axe/overflow. Observed actual QR screenshots
at checkout1440, customer detail390 and POS1440. OpenCV also decodes the actual
checkout1440 and customer-detail390 screenshots into the same approved payload.
Logs: `logs/bank-qr-image-build.log`, `bank-qr-image-components.log`,
`bank-transfer-image-reviewed-browser.log`. No cloud data writes or money moved.

Image source: [c573e1a](https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/c573e1a619749f5bba0edda45b2cca87d9d6f6fd),
pushed on the existing feature branch and fast-forward integrated/pushed.
Post-integration root build PASS7.97s and focused real Chrome checkout/private
detail/download/expiry journey1/1 PASS22.5s, all five widths;
`logs/bank-qr-image-post-build.log`,
`logs/bank-transfer-image-post-focused-browser.log`. Original received image
and current screenshots were observed; all five checkout viewport screenshots
were visually reviewed. Source does not change Backend or database state.

Public image deployment: intended Vercel production
`dpl_FRu5VdCEoFUAVxr8FfbKRhiqhmTE` READY on c573e1a, canonical alias
https://ecobike-demo-baonguyen.vercel.app. At2026-12-23T01:57:49.355Z, actual
entry `/assets/index-DNM9ksuE.js` references the reviewed QR asset. Public
`/assets/bidv-qr-c2_SkE_o.png` returns200/image/png/209374 bytes with the same
approved SHA256. The downloaded public PNG also passes the independent OpenCV
account/static-payload/CRC check; proxied API health200. GET-only receipt and
download are ignored under `test-results/live-demo/bank-qr-image-release-*.json`
and `bank-qr-public-original.png`. Original-image delivery blocker is resolved;
actual bank-app/name lookup/settlement and authenticated cloud workflow
acceptance are not inferred from static image delivery.

## Validation evidence - initial text-only release

- Root `npm.cmd run build` PASS; log
  `logs/bank-transfer-reviewed-build.log`. Existing Vite >500 kB chunk warning
  remains visible. No dependency or schema change.
- Component bank-transfer/order-hold tests: 24/24 PASS. Strict component types
  PASS (`logs/bank-transfer-component-types.log`). Strict affected E2E types
  PASS (`logs/bank-transfer-browser-types-reviewed.log`, ESNext/Bundler matching
  the application). The initial standalone NodeNext invocation is retained
  separately and was a module-resolution invocation error, not an app change.
- Guarded local PostgreSQL/API: 6/6 PASS, 34.64 s,
  `logs/bank-transfer-reviewed-backend.log`. Includes existing checkout
  concurrency/stale-price and manual-payment CSRF/idempotency/ledger checks.
  The new projection covers exact >2^53 money, partial/failed payments, missing
  proof/COD, expiry/final states, ownership and no order/audit/payment writes.
- Initial backend 5/6 retained in `logs/bank-transfer-initial-backend.log`:
  original tracking responses lacked private/no-store. Fixed at the Backend
  controller; did not remove the privacy assertion.
- First Chrome run 4/5 retained in `logs/bank-transfer-reviewed-browser.log`
  with copied trace/context `test-results/bank-transfer-first-browser-failure`.
  The new copy test saw native Windows CRLF; normalized line endings solely in
  the test while retaining exact amount/memo assertions. No app request retry,
  security bypass or dropped financial assertion.
- Observed actual local Chrome screenshots: checkout1440, customer detail390,
  POS390/1440 (`test-results/bank-transfer-*.png`, `pos-bank-transfer-*.png`).
  These show the missing-image fallback, **not the original QR**. Test journeys
  audit all five widths390/768/1024/1440/1920 with Axe and overflow checks.
- Corrected complete Chrome run: 5/5 PASS in 1.6 minutes,
  `logs/bank-transfer-corrected-browser.log`, including the original payment,
  guest tracking, POS/Owner discount/invoice and forbidden-role journeys.

All mutation fixtures use the guarded local
`ecobike_test_codex_nguyen_finance_20261202`; no cloud/dev data, stock, payment,
credentials or grants were changed. Backend and browser DB suites are serialized.
Only runner-owned test servers are stopped. No full UC/16-workflow or VERIFIED
claim follows from this scoped change. See `docs/api/bank-transfer-instructions.md`.

## Post-integration

- Root build PASS8.76s, `logs/bank-transfer-post-build.log`.
- PostgreSQL/API6/6 PASS65.26s, `logs/bank-transfer-post-backend.log`.
- Chrome5/5 PASS1.3m, `logs/bank-transfer-post-recheck-browser.log`, with the
  same five-width/full-page Axe/financial/stock/permission assertions. An earlier
  post runner exited1 before Playwright produced any output; its API/Vite logs
  and empty browser log remain `logs/bank-transfer-post-*.log`. It is not
  counted as a browser pass. The unchanged complete rerun passed; runner-owned
  ports49045/50045 closed on completion.
- Source pushed on both feature and canonical integration; no main merge.

## Public delivery - initial text-only release

Vercel production `dpl_B3RvHQ4ZMfGfUHbkvGbigEtFyGMu` READY on source7228dd6;
canonical alias https://ecobike-demo-baonguyen.vercel.app. Actual public HTML
loads `/assets/index-BqUvvrSA.js`, containing the new receiving instructions
and missing-image fallback. Both direct Render and proxied health return200.
GET-only receipts are in ignored `test-results/live-demo/bank-transfer-release-*.json`.

Backend Render management is not connected to this agent. Initially, the
direct nonexistent-order tracking probe returned403 without the newly added
private/no-store header, so Backend deployment was unconfirmed.

After the user clicked Manual Deploy, GET-only verification at
2026-12-23T01:39:27.541Z observed direct Render tracking403 with
`Cache-Control: private, no-store`, while direct/proxied health remained200.
The new Backend route behavior is now observed and the deployment blocker is
cleared. Exact Render runtime SHA and an authenticated cloud order projection
were not inspected; source availability/header proof alone does not establish
full workflow acceptance. No real bank transfer, mailbox delivery,
authenticated cloud journey or original QR-image scan is claimed.
