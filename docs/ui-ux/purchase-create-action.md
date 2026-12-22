# Visible purchase-order creation action

Source `9228a1d4e305daeb5c3dab032c6547a0f1c8d688`,22 December2026,
feature `codex/nguyen/purchase-create-action`, integrated into
`codex/fullstack-integration`.

The purchase list's plain-text create link was hard to distinguish from its
description. It now appears as a dark-green, white-text `Lập đơn nhập` action
with a decorative plus, beside the title on desktop and full-width below it on
mobile. The navigation remains a real link, supports keyboard Enter/focus and
preserves the existing route. The reload action has a visible border; empty
states distinguish first-use, filtered-empty and an empty page.

## Verification

- Root `npm.cmd run build` PASS, Vite8.26s. Only two display/CSS source files
  changed; API/domain/permission rules and cloud business data are untouched.
- Extended the existing procurement browser journey: action visible in the
  viewport at390/768/1024/1440/1920, brand foreground/background, minimum44px
  target, full-page Axe and no overflow. Keyboard Enter opens the real form;
  real isolated PostgreSQL draft price/submission/history assertions retained.
- Reviewed final Chrome2/2 PASS43.2s, including the independent existing
  committed-response-loss recovery test. Log
  `logs/purchase-create-synchronized-browser.log`. Observed actual list390/1440
  screenshots under `test-results/purchase-create-action-list-*.png`.
- Three earlier1/2 runs retained in `logs/purchase-create-initial-browser.log`,
  `purchase-create-reviewed-browser.log`, `purchase-create-final-browser.log`
  and copied traces under `test-results/purchase-create-*-failure`.
  They exposed test navigation leaving before real form/capability reads had
  completed. Explicitly awaited all actual options/access responses and body
  completion before leaving. No network assertion removed, business request
  retried, rule skipped or timeout raised.
- All fixtures use the guarded local
  `ecobike_test_codex_nguyen_finance_20261202` database; no mutation test against
  Neon or `ecobike_db`. Local test servers are owned by the runner and stopped
  in its finalizer. Existing user servers are retained.

Post-integration Chrome2/2 PASS43.4s (`logs/purchase-create-post-browser.log`).
Vercel production `dpl_FFdXzmGwa2d6kjLvJQfeQWyR7cxB` READY on the source above,
canonical alias https://ecobike-demo-baonguyen.vercel.app. Actual public HTML,
entry JS with the action/empty message, CSS with scoped button styles and API
proxy health all200 verified by GET-only check; receipt is ignored local
`test-results/live-demo/purchase-create-release.json`. No cloud fixtures/login.

The screenshots above show the populated local test database; the first-use
empty message is a separate source copy change, not claimed as authenticated
cloud visual acceptance. No64UC/full-WF03 status promotion.
