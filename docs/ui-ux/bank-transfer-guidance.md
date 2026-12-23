# Manual bank-transfer guidance, 23 December 2026

Feature branch: `codex/nguyen/bank-transfer-qr`.

The former checkout success message told customers to contact the store for
bank details. A shared, responsive instruction section now shows the public,
user-approved BIDV receiving details, exact VND amount and source-bound memo in
checkout success, private customer/verified-guest order detail and saved POS
bank-transfer drafts. Keyboard-accessible actions copy the memo or all payment
details. Clipboard errors keep selectable text available. The original QR,
when supplied as an asset, has a download link and a fixed-QR explanation.
Nothing marks an order as paid when viewing/copying/downloading instructions.

## Original image gate

The user attached a BIDV/VietQR picture in chat. Its original binary is **not
available in the workspace at this checkpoint**. The agent requested the file
at `D:\TKWeb\EcoBike Manager\bidv-qr.jpg` or as an attached file. There is no
generated/reconstructed QR, placeholder image or broken request. The current
screen honestly shows the receiving text and an image-unavailable message.
Do not describe this checkpoint as completed QR image/scan acceptance.

Next: receive the original, inspect/decode it and compare its receiving account
with the user-approved details, copy the unmodified image into
`frontend/src/assets/payments/bidv-qr.jpg`, run the real-image browser/download
checks and observe new screenshots before publishing the QR image.

## Validation evidence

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
