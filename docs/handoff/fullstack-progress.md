# EcoBike Full Stack progress — 30 November 2026

## Checkpoint

- Foundation branch `chore/nguyen/backend-foundation`, commit `715c556`, pushed to `origin`; PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/1> targets `main` and awaits Technical Lead review.
- Integration branch `codex/fullstack-integration` is pushed to `origin` and starts at `715c556`.
- Auth batch branch `codex/nguyen/01-auth-core` is pushed at `7ee7566`; draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/2> targets Foundation.
- Foundation: full build PASS; 64/64 technical tests PASS. Baseline schema and demo seed applied to isolated `ecobike_test_codex_6d74e745`: 57 tables, 72 products, 69 public SKUs. Existing `ecobike_db` was not migrated or seeded.
- Batch 01 work in progress: POST `/api/auth/login`, GET `/api/auth/me`, POST `/api/auth/logout`, POST `/api/auth/change-password`; React login, account and change-password pages using those APIs. Commits `e209588` and `bb215c2` pushed. Effective role permissions now resolve through `role_inheritance`; a limited session only exposes UC02/UC03. `SessionGuard` protects `/auth/me`; `SessionGuard` and `PermissionGuard` protect password change. Full build PASS and backend regression 68/68 PASS on the isolated DB. Playwright against FE+BE+isolated PostgreSQL: 3/3 PASS after the permission change; layout measured at 390, 768, 1024, 1440 and 1920px with no horizontal overflow or browser console errors. Login, account and change-password screenshots were inspected.
- Predecessor branch `codex/toan/03-catalog-reference` starts from the auth checkpoint and adds public read-only `GET /api/categories`, `/api/brands`, and `/api/vehicle-types` for UC04/UC05 dependencies. Categories form a checked tree; only ACTIVE brands are exposed. Full build PASS; backend regression 71/71 PASS on the isolated DB. The subsequent product branch implements the listing and detail; this reference branch alone does not complete UC04/UC05.

- Product batch `codex/my/04-products-public`, commit `2e1af05`, draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/4> stacks on catalog reference: public list/search/detail APIs and React listing/filter/detail pages. Full build PASS; backend regression 72/72 PASS; Playwright FE+BE+isolated PostgreSQL 6/6 PASS at 390, 768, 1024, 1440 and 1920px. Screenshots inspected. Demo image URLs fail and display a fallback. UC04/05 are IN_PROGRESS; conditional public promotion preview now has backend and browser coverage. Real imagery, cart/checkout integration and complete workflow acceptance remain.
- Storefront Home branch `codex/toan/02-storefront-home`, commit `58d9b2f`, draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/5> stacks on the product branch. `/` now renders a live public home with category links and four current products; `/system-check` retains the technical screen. A shared Storefront header keeps Products and Account available at mobile widths. Full build PASS; 8/8 Playwright tests PASS on the isolated DB, including home navigation and 390–1920px checks. Home screenshots at 390 and 1440px were inspected. Design system, references, visual QA and storefront testing notes were added. This does not complete POS, Management, cart or all 64 UC.
- Auth browser follow-up on `codex/nguyen/01-auth-browser`, commit `b681e7b`, draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/6> adds a unique temporary account fixture restricted to the isolated local test DB. It exercises UC03 confirmation mismatch, wrong current password, successful form submission, cookie clearing and login with the new password in Chrome. Full build PASS and full Playwright regression 9/9 PASS. Production email delivery, pending-user challenge and broader rate limiting remain; UC03 is still IN_PROGRESS.

## Use case status

| UC | Owner | Backend | Frontend | Database | Integration test | E2E | Workflow | Main | Evidence / blocker |
|---|---|---|---|---|---|---|---|---|---|
| UC01 Login | Nguyên / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | Opaque cookie login, failed-attempt blocking and effective permission loading tested; pending login is refused until UC07; broader rate limiting remains. |
| UC02 Logout | Nguyên / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | CSRF rejection, all-session revocation and idempotent no-cookie logout tested; draft handling remains. |
| UC03 Change password | Nguyên / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | Limited session, scrypt, shared counter, CSRF, revocation and queued notice tested; actual email delivery remains. |
| UC04/05 Public catalog and search | My / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | Live list/detail/search/filter; cart/checkout and full workflow pending. |
| UC06 Register | Nguyên / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | Atomic pending CUSTOMER/profile/challenge/outbox; real SMTP and abuse controls pending. |
| UC07 Verify account | Nguyên / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | HMAC OTP, attempts, expiry, resend limits, one-time activation and browser login tested; real email pending. |
| UC08 Reset password | Nguyên / Toàn | IN_PROGRESS | IN_PROGRESS | Baseline present | PARTIAL | PARTIAL | NOT_STARTED | NOT_STARTED | Purpose-bound OTP, generic request, revocation and Chrome recovery flow tested; real SMTP pending. |
| UC09–UC64 | Assigned per source RTM | NOT_STARTED | NOT_STARTED | Baseline present | NOT_STARTED | NOT_STARTED | NOT_STARTED | NOT_STARTED | See `docs/context/BACKEND_TASKS_64UC.csv` locally. |

No business UC is VERIFIED. Foundation test count does not count as UC completion. The 36 business modules and 16 workflows have not been accepted.

## GitHub and next step

GitHub CLI is absent. Foundation PR #1 and auth draft PR #2 were created through the GitHub REST API using the existing Git credential helper. Browser automation failed to connect to its native pipe; Playwright with installed Chrome provided visual QA. Do not merge to `main` without Technical Lead review.

Next: finish UC01 pending-user verification and rate controls; provide an email delivery adapter for queued notifications; implement the remaining business vertical slices with protected routes. The stacked draft PRs remain unmerged. Re-run full build, backend tests and E2E before integrating batches.

## Notification delivery checkpoint — 30 November 2026

- Branch `codex/hang/03-notification-delivery` adds an opt-in SMTP worker for the existing email outbox. It claims rows with PostgreSQL `FOR UPDATE SKIP LOCKED`, records SENT/RETRY/FAILED, caps retries at five, and avoids persisting SMTP exception text.
- Email credentials and worker activation are environment settings only. Real SMTP remains BLOCKED pending an account; no claim of delivered production email or completed UC03.
- Full build PASS; backend regression 74/74 PASS against `ecobike_test_codex_6d74e745`. Integration tests cover acceptance, retry schedule, terminal failure and concurrent claims. No schema change. Browser regression from prior auth checkpoint was 9/9; this backend-only slice did not change the UI.
- Next: pending-user verification challenge and the remaining business slices. Keep all UC statuses IN_PROGRESS or NOT_STARTED until complete acceptance evidence exists.

## Registration and verification checkpoint — 30 November 2026

- Branch `codex/nguyen/05-registration-verification` stacks on notification delivery. Backend implements public register, verify and resend; frontend provides `/register` and `/verify-account`. OTP hash uses HMAC, and the queued email body is encrypted until dispatch. Pending accounts receive no session.
- Full build PASS; backend regression 77/77 PASS; full Playwright Chrome regression 10/10 PASS against isolated PostgreSQL. Register screenshots at 390 and 1440px and verify screenshot at 390px were inspected; no horizontal overflow at 390, 768, 1024, 1440 or 1920px.
- Real SMTP delivery, production rate limiting, full workflow acceptance and remaining 57 UC are outstanding. UC06/07 remain IN_PROGRESS.

## Password recovery checkpoint — 30 November 2026

- Branch `codex/nguyen/05-password-recovery` stacks on registration. UC08 adds `/forgot-password` and `/reset-password`, purpose-bound HMAC OTP, generic request response, cooldown/send cap, and transactional password/session/challenge/audit updates. LOCKED accounts remain locked.
- Full build PASS; backend regression 79/79 PASS; Playwright Chrome 11/11 PASS against isolated PostgreSQL. Recovery forms were inspected at 390px and checked for horizontal overflow at 390, 768, 1024, 1440 and 1920px.
- Real SMTP and production abuse controls still lack evidence. UC08 remains IN_PROGRESS, and no business UC is VERIFIED.

## Deployment configuration checkpoint — 30 November 2026

- Branch `codex/nguyen/17-deployment-config` prepares Render binding to `HOST`/`PORT`, exact credentialed CORS origins, production cookie SameSite selection, optional verified PostgreSQL TLS, and a public static frontend API origin. The development Vite proxy remains available.
- Full build PASS; backend regression 80/80 PASS; Playwright Chrome across separate frontend/backend origins 11/11 PASS after confirming both health endpoints use the isolated PostgreSQL database. No deployment or cloud resource was created.
- See `docs/architecture/deployment.md`. Production deployment, real Neon/SMTP connectivity and cloud browser acceptance remain BLOCKED pending accounts and authorization.

## 64-UC tracking checkpoint — 30 November 2026

- `docs/handoff/uc-tracker.csv` now lists UC01–UC64 with all requested status and evidence columns. Eight UCs are IN_PROGRESS; 56 are NOT_STARTED. All 16 workflows still lack complete acceptance evidence. See `docs/handoff/uc-tracker.md` for status semantics.

## Customer profile checkpoint — 30 November 2026

- Branch `codex/hang/05-customer-profile` adds UC09 self-profile API and React page. Name edits require own FULL session and CSRF. Email change uses an encrypted purpose-bound OTP and updates `users` and `customers` together only after verification.
- Full build PASS; backend regression 82/82 PASS; cross-origin Chrome Playwright regression 12/12 PASS on isolated PostgreSQL. Profile screenshots at 390 and 1440px were inspected with no horizontal overflow at five required widths.
- UC09 is IN_PROGRESS. Phone contact verification, real SMTP, complete workflow acceptance and production abuse controls remain outstanding.
- UC09 code commit `e0106fe` is pushed; draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/12> targets the 64-UC tracker branch. Tracker now records nine UCs IN_PROGRESS and 55 NOT_STARTED.

## Staff customer management checkpoint — 30 November 2026

- Branch `codex/hang/05-staff-customers` stacks on customer profile. UC24 adds permission protected search, minimal detail, guest creation and edit, reason audit, and a live Management customer table with responsive layout. Account linked contact data is read only to staff.
- Full build PASS; isolated PostgreSQL backend regression **83/83 PASS**; cross-origin Chrome Playwright **13/13 PASS**. Management screenshots at 390 and 1440px were observed and five required widths had no page overflow. See `docs/testing/staff-customers.md`.
- UC24 follow-up adds a required UUID idempotency key for guest creation. Concurrent same-key retries return one record; different payloads with the same key return 409. Backend integration and a targeted cross-origin Chrome test passed after adding the header to the CORS allowlist. Complete workflow acceptance remains. No production database, schema or cloud resource was changed.
- UC24 code commit `029235e` is pushed; draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/13> targets customer profile. After the idempotency/CORS follow-up, full cross-origin Chrome regression is **13/13 PASS**. The tracker records ten UCs IN_PROGRESS and 54 NOT_STARTED; none are VERIFIED.

## Cart checkpoint — 30 November 2026

- Branch `codex/nguyen/10-cart` stacks on UC24. UC10 adds guest and customer carts, cookie-bound ownership, CSRF on writes, absolute quantity upsert/PATCH/DELETE, active SKU and available-stock checks, live subtotal, and no inventory reservation. Product detail now offers a working Add to Cart action and `/cart` shows live items and unavailable states.
- Full build PASS; isolated PostgreSQL backend regression **85/85 PASS**. Full cross-origin Chrome browser regression **14/14 PASS** with one worker, with no cart page overflow at five viewport widths. Cart screenshots at 390 and 1440px were observed; the cart title size was adjusted after inspection. An earlier two-worker regression saw a slow UC03 login response and ended 13/14; the auth E2E now waits for the response, then the serial full run passed.
- UC10 remains IN_PROGRESS. UC11 checkout, full workflow acceptance and guest-to-account cart transfer remain. No schema or production database mutation occurred.
- The UC tracker now has eleven UCs IN_PROGRESS and 53 NOT_STARTED; none are VERIFIED.
- UC10 code commit `7d6c145` is pushed; draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/14> targets the UC24 branch. Next dependent slice is UC11 checkout with a transactional stock reservation and a confirmed quote.

## Checkout checkpoint — 30 November 2026

- Branch `codex/nguyen/11-checkout` stacks on UC10. UC11 adds live cart quote confirmation, guest/customer order placement, transactional product and inventory locks, line/fee snapshots, a `PLACED`/`UNPAID` order, one `HELD` reservation per line, cart clearing, idempotent retries, and configured hold TTL. Expired holds release once through a one-minute opt-in worker or a targeted lazy release at checkout.
- Full build PASS; isolated PostgreSQL backend regression **87/87 PASS**; cross-origin Chrome browser regression **15/15 PASS**. Checkout screenshots at 390 and 1440px were observed and five required widths had no page overflow.
- Production quote and checkout return 503 until approved tax and delivery fee values are configured. No production policy values were invented or deployed. UC11 remains IN_PROGRESS pending policy approval, promotion/payment/tracking integration and complete workflow acceptance. The 64-UC tracker has twelve UCs IN_PROGRESS, 52 NOT_STARTED and none VERIFIED.
- UC11 code commit `e707c28` is pushed; draft PR <https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/15> targets the UC10 branch. The checkout test was rerun after per-line tax allocation and passed.
- BR31 review corrected online checkout to require `receiver_email`; the isolated build, backend 87/87 and targeted Chrome checkout test passed again. Guest self-service tracking still requires an order-bound email challenge; a cart token alone is not accepted as proof.

## Order tracking checkpoint — 30 November 2026

- Branch `codex/nguyen/13-order-tracking` stacks on checkout. Commit `1e6199b` is pushed; draft PR [#16](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/16) targets `codex/nguyen/11-checkout`. UC13 adds account ownership checks, guest order/email one-time OTP through the encrypted notification outbox, a signed 15-minute single-order access cookie, and separate order/payment/shipment projection without internal serial data. `/track-order` supports both account and guest paths and is linked from the storefront and checkout confirmation.
- Full build PASS; isolated PostgreSQL backend regression **89/89 PASS** after the send-cap follow-up and cross-origin Chrome regression **16/16 PASS** with one worker. Screenshots at 390 and 1440px were observed and five widths had no page overflow.
- UC13 is IN_PROGRESS. Real SMTP delivery, production abuse controls, full workflow acceptance and related UC14/16 remain. No production database or schema was changed.
- The tracker now has thirteen UCs IN_PROGRESS and 51 NOT_STARTED; none are VERIFIED.

## Order history checkpoint — 30 November 2026

- Branch `codex/nguyen/16-order-history` stacks on UC13. Commit `a418048` is pushed; draft PR [#17](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/17) targets `codex/nguyen/13-order-tracking`. UC16 adds account-only `/account/orders`, a permission guarded `GET /api/customers/me/orders`, server-side ownership through the session user, month/status filtering, 20-item pagination, item counts and latest issued invoice codes. Guests continue to use UC13 for one order at a time.
- Full build PASS; isolated PostgreSQL backend regression **90/90 PASS**; cross-origin Chrome E2E **17/17 PASS** with one worker. The 390px empty state and 1440px populated list screenshots were inspected; five required widths had no overflow.
- UC16 remains IN_PROGRESS pending full order workflow acceptance and UC12/14 integration. The tracker has fourteen UCs IN_PROGRESS, 50 NOT_STARTED and none VERIFIED. No development database or schema was changed.

## Order cancellation checkpoint — 30 November 2026

- Branch `codex/nguyen/14-order-cancellation` stacks on UC16. Commit `d25b604` is pushed; draft PR [#18](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/18) targets `codex/nguyen/16-order-history`. UC14 adds a guarded POST cancellation action to the UC13 order detail. It requires the account owner or an order-bound verified guest and an order/cookie bound action token. Unpaid pre-handoff orders release held inventory and reserved vehicle units exactly once, then become `CANCELED`. Captured payments create separate pending refunds and leave the order `CANCEL_REQUESTED` until UC42 completes. Issued or handed-off goods return 409 for a recovery/return workflow.
- Full build PASS; isolated PostgreSQL backend regression **91/91 PASS**; cross-origin Chrome E2E **17/17 PASS** with one worker. The guest verified-email and cancellation browser flow passed; the 390px form screenshot was inspected and five widths had no overflow.
- UC14 remains IN_PROGRESS pending UC42 refund execution, post-handoff workflow and full acceptance. The tracker has fifteen UCs IN_PROGRESS, 49 NOT_STARTED and none VERIFIED. No development database or schema was changed.

## Feedback checkpoint — 30 November 2026

- Branch `codex/toan/19-feedback` stacks on UC14. Commit `371bde4` is pushed; draft PR [#19](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/19) targets `codex/nguyen/14-order-cancellation`. UC19 adds verified account/guest order feedback with a purpose-bound action token, `/feedback/new`, transactional `OPEN` feedback and first message, SLA due date from `FEEDBACK_SLA_HOURS`, audit and encrypted email confirmation outbox. The order verification cookie path was widened to `/api` so the browser sends the order-scoped cookie to the feedback endpoint; the browser regression caught and verified this integration fix.
- Full build PASS; isolated PostgreSQL backend regression **93/93 PASS**; cross-origin Chrome E2E **17/17 PASS** with one worker. The guest verification → cancellation → feedback browser flow passed, with 390px and 1440px screenshots inspected and five widths without overflow.
- UC19 remains IN_PROGRESS pending UC49 management, real SMTP delivery and full acceptance. The tracker has sixteen UCs IN_PROGRESS, 48 NOT_STARTED and none VERIFIED. No development database or schema was changed.

## Feedback management checkpoint — 30 November 2026

- Branch `codex/toan/49-feedback-management` stacks on UC19. Commit `3d73331` is pushed; draft PR [#20](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/20) targets `codex/toan/19-feedback`. UC49 adds permission and CSRF guarded management list/detail, active eligible assignee selection, append-only replies, SLA visibility, auditable resolution only after a reply, and encrypted customer notification outbox. `GET /api/feedback/:id` gives the verified account owner or order-bound guest the customer-facing message history. Management navigation now allows UC49 without requiring UC24.
- Full build PASS; isolated PostgreSQL backend regression **94/94 PASS**; cross-origin Chrome E2E **18/18 PASS** with one worker. The 390px management table was revised after screenshot review; 390px/1440px screenshots of list and detail were inspected and five widths had no overflow.
- UC49 remains IN_PROGRESS pending real email delivery and complete workflow acceptance. The tracker has seventeen UCs IN_PROGRESS, 47 NOT_STARTED and none VERIFIED. No development database or schema was changed.

## Online order confirmation checkpoint — 30 November 2026

- Branch `codex/nguyen/20-online-order-confirmation` stacks on UC49. Commit `eb668d1` is pushed; draft PR [#21](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/21) targets `codex/toan/49-feedback-management`. UC20 adds UC20/CSRF guarded online order list and detail for sales staff and a transactional confirmation action. It checks active `PLACED` holds, all item quantities, receiver/address, captured payment or COD, and an active employee; concurrent retry changes the order once and never reserves stock twice. The checkout expiry worker was corrected to release only `PLACED`/`UNPAID` holds, preserving stock already confirmed for later picking.
- Full build PASS; isolated PostgreSQL backend regression **95/95 PASS** and cross-origin Chrome E2E **19/19 PASS** after the expiry-worker correction. The 390px and 1440px management screens were visually inspected with no overflow across five widths.
- UC20 remains IN_PROGRESS: refusal with reason, serial assignment, UC28 picking, UC32 handoff and full acceptance remain. The tracker has eighteen UCs IN_PROGRESS, 46 NOT_STARTED and none VERIFIED. No development database or schema was changed.

## Inventory issue checkpoint — 30 November 2026

- Branch `codex/my/28-inventory-issue` stacks on UC20. Commit `9bd5cb2` is pushed; draft PR [#22](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/22) targets `codex/nguyen/20-online-order-confirmation`. UC28 adds guarded reservation listing/detail, eligible vehicle serial selection, and transactional issue for confirmed online orders. It decrements physical and reserved stock once, snapshots COGS, records one stock movement, assigns a vehicle serial when required, and advances the order to `PICKED` only when all lines are issued.
- Backend and frontend builds pass. Isolated PostgreSQL backend regression **97/97 passed**, including both UC28 integration cases. Full cross-origin Chrome regression **20/20 passed**, including five responsive widths and inspected UC28 screenshots. See `docs/testing/inventory-issue.md` for limits.
- UC28 remains IN_PROGRESS pending release/repair flows, multi-vehicle design and complete workflow acceptance. The tracker has nineteen UCs IN_PROGRESS, 45 NOT_STARTED and none VERIFIED. No development database or baseline schema was changed.

## UC28 serial and multi-line follow-up — 2 December 2026

- On `codex/my/28-inventory-issue`, commit `252dfa2` is pushed to draft PR [#22](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/22). The reservation detail now returns and shows the real vehicle frame number after issue. Accessory lines with an erroneous serial link are rejected. A new integration case proves a two-line order remains `CONFIRMED` until both lines issue.
- Backend and frontend builds pass; isolated PostgreSQL backend regression **98/98 passes**. Targeted live Chrome UC28 E2E **2/2 passes**, including vehicle serial selection, database allocation and inspected 390px/1440px screenshots. Full cross-origin Chrome regression **21/21 passes**. A time-dependent seeded temporary account made the first run fail; its browser test now creates a fresh account only on the verified test DB, with all assertions preserved.

## UC12 manual bank transfer checkpoint — 2 December 2026

- Code commit `0a50179` is pushed; draft PR [#23](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/23) targets the UC28 branch for Technical Lead review.
- Branch `codex/nguyen/12-manual-bank-payments` stacks on the UC28 branch. Checkout now accepts a bank transfer preference for pickup or delivery while leaving the order unpaid. A UC12-guarded staff page lists outstanding transfers and records a transfer only after an employee checks actual bank evidence. The payment, BANK cash posting, order balance and audit are committed together. A repeated idempotency key cannot duplicate money. UC20 can confirm the paid held order.
- The hold expiry path now places captured payments into `PENDING` refunds and sets the order to `CANCEL_REQUESTED` after releasing expired stock. It does not mark a refund as paid. No database schema or development database was changed.
- Backend and frontend production builds pass; isolated PostgreSQL backend regression **99/99 passes**. All **22/22 Chrome E2E cases pass** when split into three groups (9/9, 7/7, 6/6) against the isolated database. The single long full-suite run was interrupted when its test backend process stopped; this is not a claim of an uninterrupted full-suite PASS. UC12 checks five widths, and its 390px and 1440px screenshots were inspected. See `docs/api/payments.md` and `docs/testing/payments.md`.
- UC12 is `IN_PROGRESS`, not accepted: real bank instructions and statement verification are external, refund execution and the complete workflow remain. Tracker count: twenty UCs `IN_PROGRESS`, 44 `NOT_STARTED`, zero `VERIFIED`.

## UC42 manual refund checkpoint — 2 December 2026

- Code commit `3c9fd48` is pushed; draft PR [#24](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/24) targets UC12 for Technical Lead review.
- Branch `codex/nguyen/42-manual-refunds` stacks on UC12. It adds UC42 guarded refund listing, creation and settlement. Cancellation must be `CANCEL_REQUESTED`; a return must be `COMPLETED`, QC `PASSED` and have approved quantity. It caps pending plus successful refunds by captured payment and approved return value. Creating a request leaves it `PENDING` without a cash expense. An accountant can record an actually verified outgoing bank transfer as `SUCCESS` with one `OUT` cash transaction, or record `FAILED` without an expense. Idempotency and bank reference reuse are checked; order payment status reflects completed refunds. A fully refunded pre-handoff cancellation becomes `CANCELED` only if no stock remains held or issued and no outbound handoff exists.
- Backend/frontend production builds pass. Isolated PostgreSQL backend regression **100/100 passes** on the final cancellation-state code. All **23/23 Chrome E2E cases passed** across three groups (9/9, 7/7, 7/7), including UC42, with five responsive widths and inspected 390px/1440px screenshots. Targeted UC12/UC42 Chrome retest after the cancellation-state follow-up passed 2/2. See `docs/api/refunds.md` and `docs/testing/refunds.md`.
- UC42 remains `IN_PROGRESS`: external bank execution is manual, and the complete return/approval workflow is pending. Tracker count: 21 `IN_PROGRESS`, 43 `NOT_STARTED`, zero `VERIFIED`. No production/development database or baseline schema was changed.

## UC22 internal invoice checkpoint — 2 December 2026

- Code commit `c92d803` is pushed; draft PR [#25](https://github.com/baonguyenmh2021-cpu/ecobike-demo/pull/25) targets UC42 for Technical Lead review.
- Branch `codex/nguyen/22-internal-invoices` stacks on UC42. UC22 adds permission/CSRF guarded original and return adjustment issuance. The original requires a handed-over/delivered/completed order with successful payments covering the total, snapshots order lines and is unique per order. An adjustment requires a completed, QC-passed, approved return, links the original and leaves it unchanged. Matching retries return the same document; duplicate originals/returns are refused. Staff can view and print an internal document; it is not a legal electronic invoice.
- Backend and frontend builds pass. Isolated PostgreSQL backend regression **101/101 passes**. All **24/24 Chrome E2E cases pass** across three groups (8/8, 7/7, 9/9). UC22 screenshots at 390px and 1440px were inspected, and the mobile table was corrected after visual review. See `docs/api/invoices.md` and `docs/testing/invoices.md`.
- UC22 remains `IN_PROGRESS` pending UC32 handoff, UC38 management and full business acceptance. At this checkpoint, 22 UCs are `IN_PROGRESS`, 42 `NOT_STARTED`, zero `VERIFIED`.

## Parallel assignment decision — 2 December 2026

- Historical decision, subsequently superseded: UC22 was assigned to Nguyên and the other UCs to My/Hằng. The user later reassigned all remaining work to the Nguyên session. The old partition remains in `docs/handoff/parallel-agent-brief.md` for history; it does not constrain current implementation ownership.

## Current integrated checkpoint — 2 December 2026

- Current workspace/remote branch: `codex/fullstack-integration`. Finance follow-ups and UC38 lookup are integrated; see `docs/handoff/finance-review-checkpoint.md` for detailed evidence. No final merge to main or production deployment occurred.
- UC32 shipping implemented in `a2088c6`: source-linked inbound/outbound creation, active carrier/tracking validation, expected-status transitions with proof, failure/retry, idempotency and transactional audit. Actual UC28 issue is checked before outbound creation. Delivered outbound orders stay UNPAID when COD is unconfirmed; shipping does not post cash or restore inventory. Inbound delivery does not create receipt/QC/debt.
- Backend/frontend builds PASS; sequential PostgreSQL backend regression **106/106 PASS**, zero failures/skips (116905ms). UC32 Chrome E2E **1/1 PASS** after fixing the status-label assertion; five viewport overflow checks pass and 390/1440px screenshots were viewed. The test database was `ecobike_test_codex_nguyen_finance_20261202`; development `ecobike_db` and baseline schema remain untouched.
- Tracker: **28 IN_PROGRESS**, **36 NOT_STARTED**, **0 VERIFIED**. UC32 remains pending partial inbound, recovery/returns, vehicle/warranty activation and complete WF01/WF03 acceptance. Other UC blockers remain in their tracker rows. Source is integrated for ongoing development, not final acceptance.
- Next: close shipping-to-vehicle/warranty lifecycle gaps and finish the remaining order, inventory, procurement, aftersales, authorization and reporting UCs, preserving verified slices and adding workflow evidence. Development servers used for the UC32 check have been stopped.

### UC32 inbound partial-arrival follow-up

- Commit `663b36d` adds PARTIALLY_DELIVERED for inbound tracking, partial-state filtering and update actions for existing seed records, repeat arrival evidence, final arrival and stale-event protection. Outbound use of the partial state is rejected. Each successful proof remains in audit; partial arrival does not set delivered_at or create receipt/QC/inventory/cash changes.
- Final backend/frontend builds PASS; sequential PostgreSQL regression **107/107 PASS**, zero failures/skips (200033ms). Targeted shipping HTTP/PostgreSQL **2/2 PASS**; Chrome shipping **2/2 PASS** after correcting an inaccessible filter label. Five viewport overflow checks pass and partial-arrival screenshots at 390/1440px were viewed. Test servers were stopped.
- UC32 remains IN_PROGRESS pending receipt quantity/QC integration, recovery/returns, vehicle/warranty activation and full workflow acceptance. Counts remain 28 IN_PROGRESS, 36 NOT_STARTED, zero VERIFIED. See docs/testing/shipping.md and the updated tracker for evidence.

### UC29 internal monitoring checkpoint — 2 December 2026

- Code `a78bf67`, branch `codex/nguyen/29-inventory-alerts`, adds permission-protected GET `/api/inventory/alerts` and `/management/inventory/alerts`. Consistent available stock below each SKU minimum is LOW. Missing/inconsistent inventory is separate and has no suggested shortfall. Search is literal; counts and pages use one SQL snapshot; no cost disclosure or GET writes.
- Backend/frontend builds PASS; full sequential PostgreSQL regression **108/108 PASS**, no failures/skips (182506ms). Targeted HTTP/PostgreSQL **1/1 PASS**; Chrome **1/1 PASS**, actual API/DB fixtures, five viewport overflow checks, 390/1440px screenshots viewed. Only the explicit UI error/retry check simulates a 503. Baseline constraints remain intact; the negative-stock fixture is rejected rather than disabling constraints.
- UC29 stays IN_PROGRESS: notification generation after movements/on a schedule, episode deduplication/recovery, UC31 integration and full WF03 remain pending. The source combines read-only GET requirements with persisted alerts; the read endpoint stays read-only, with a separate writer/worker still required.
- Tracker now **29 IN_PROGRESS**, **35 NOT_STARTED**, **0 VERIFIED**. Integration and E2E are TESTED only for the implemented slices. All writes were confined to `ecobike_test_codex_nguyen_finance_20261202`; development DB and 57-table schema untouched. Local preexisting context files/deletions are preserved outside these commits.
- Continue with the UC29 notification worker path and procurement/approval/receipt integration, then full workflow acceptance. No production deployment or merge to main.

### UC29 notification episodes follow-up — 2 December 2026

- Code `02d2ea5`, branch `codex/nguyen/29-stock-notifications`: the notifications module persists shared internal UC29 episodes in the baseline notifications table, without a schema change. Stock writers lock the inventory row and create/close the episode in their transaction. Checkout, issue, cancellation and expiry release paths are hooked. Repeated low readings do not duplicate, recovery resolves, missing/inconsistent stock invalidates, and renewed low stock opens a new episode. Checkout replacement of an expired hold uses the final state, avoiding a false recovery/reopen within one transaction.
- Opt-in `INVENTORY_ALERT_WORKER_ENABLED=true` enables bounded periodic scans with retry and awaited shutdown. It stays disabled in the example and test servers. No SMTP or external resource is required for the internal inbox. Read-only history API and React history/filter/pagination are available under `/inventory/alerts/notifications`; GET never generates notifications.
- Final backend/frontend builds PASS; sequential PostgreSQL/backend **112/112 PASS**, zero failures/skips (336951ms). Chrome checkout + alerts + shipping **4/4 PASS** (23.8s). Eight concurrent scans, rollback, recovery/reopen, invalidation and real UC28 issue/replay are tested. Five widths pass overflow checks; final 390/1440px notification screenshots were viewed. Scheduler lifecycle uses controlled dependencies; the worker's PostgreSQL transaction path is tested with a fixture-scoped candidate query, not claimed as a production timed run.
- The first full follow-up run was 111/112: UC32's existing assertion caught lexical ID ordering at 99/100. The SQL now orders on numeric source IDs in shipping, stock alerts and notifications, and uses numeric ID tie-breaking in cash/invoices. Existing assertions were retained and pagination checks strengthened. Initial fixture cleanup also exposed immutable audit protection; cleanup now preserves audit, with no trigger/security relaxation.
- Counts remain **29 IN_PROGRESS**, **35 NOT_STARTED**, **0 VERIFIED**. UC29 still needs UC31 proposal integration, deployed worker activation and full WF03 acceptance. The rest of the 64-UC scope remains tracked. All runtime writes stayed in `ecobike_test_codex_nguyen_finance_20261202`; `ecobike_db`, baseline schema and preexisting local context/deletions remain untouched.
- Continue with procurement/approval/receipt vertical slices and complete workflow acceptance. No merge to main or production deployment.
- Post-integration gate: checkout + shipping + stock notification PostgreSQL/HTTP tests **6/6 PASS** (19340ms) on the identical fast-forwarded code. Test servers were stopped. Feature commits `02d2ea5` and `1535dee` are preserved on the feature branch; the integration branch contains both.

### UC31 draft and submission checkpoint — 3 December 2026

- Code `07b0492`, branch `codex/nguyen/31-purchase-order-submission`: protected purchase-order list/options/detail, DRAFT creation and transactional submit. Exact bigint-cent totals and stored unit prices, active supplier/product/employee validation, UUID idempotency with actor/payload conflict checking, source version checks, and numeric pagination are implemented. No stock, cash, debt or receipt is posted.
- The approvals module owns creating PURCHASE_ORDER requests. Submission routes totals <= MANAGER_PO_LIMIT to UC50 and larger totals to UC58, snapshots supplier/lines/amount/limit and the new PO version, and keeps the order SUBMITTED with no approved_at. Missing/invalid threshold refuses submission. Decisions, independent approver checks and owner budget acceptance are still pending; creating a request does not implement UC50/UC58.
- React includes list/filter, supplier/SKU lookup, editable pre-save lines, exact money preview, saved draft details and submit/retry. UC29 low-stock rows link to a SKU search hint without creating a PO or automatically selecting quantity/supplier. Failed submit retains the operation key and draft. Primary actions and summaries were polished after screenshot review. The Foundation's generic error envelope is unchanged; a local checklist explains 409 recovery without claiming a specific hidden cause.
- Backend/frontend builds PASS; full sequential backend/PostgreSQL regression **115/115 PASS**, no failures/skips (314031ms). After the tool-session interruption, the full project rebuilt successfully on 3 December and final Chrome stock+procurement passed **2/2** (20.5s), including supplier deactivation, 409/no request creation, reactivation and same-key successful retry. No unexpected page/console/network errors; only the planned 409 is allowed. Keyboard focus and five viewport overflow checks pass; final form/detail 390/1440 screenshots were viewed. See docs/testing/procurement.md for initial runs and the corrected error-contract assertion.
- Tracker: **30 IN_PROGRESS**, **34 NOT_STARTED**, **0 VERIFIED**. UC31 still needs draft editing/cancellation, decisions, supplier transmission, receipt/QC and full WF03 acceptance. UC50/UC58 remain NOT_STARTED. All test writes used ecobike_test_codex_nguyen_finance_20261202, restored the threshold after failure tests and retained immutable audit. ecobike_db, 57-table schema and preexisting local changes are untouched.
- Next: implement UC50/UC58 decisions with independent authority/version/budget checks, then supplier sending and inbound receipt/QC. No merge to main or production deployment.
- After fast-forward integration, UC31 PostgreSQL/HTTP rerun **3/3 PASS** (8261ms). Test servers were stopped. Commits `07b0492` and `2ccafe2` are retained on the feature branch and included in the integration branch.

### UC50 / UC58 monthly budget checkpoint — 3 December 2026

- Code `a4d5887`, branch `codex/nguyen/50-58-purchase-approvals-budget`. User supplied the previously missing budget rules; the adopted policy is tracked in docs/requirements/purchase-budget-business-rules.md. Calendar month Asia/Ho_Chi_Minh, allocated via PO_MONTHLY_BUDGET:YYYY-MM; no new tables or service defaults. The 300,000,000 VND development illustration must be explicitly configured per period. MANAGER_PO_LIMIT remains the separate authority threshold.
- Both decision paths enforce their own existing permission and amount scope, active employee, creator/requester independence, expiry, version, source/request/line amounts and snapshots, CSRF, reason and UUID idempotency. READ COMMITTED uses the same PoolClient, PO-then-request locks, and monthly setting FOR UPDATE before aggregate/approval. APPROVED/SENT/PARTIALLY_RECEIVED/RECEIVED/CLOSED count once by approved_at; no receipt/payment debit. Missing/invalid/insufficient budget returns a clear budget code and preserves SUBMITTED. No Owner override.
- Owner UC58 budget configuration has expected-allocation checks, the same monthly row lock, a period insertion lock, commitment-floor validation, retry-safe audit and invalid-config repair. This is a UC58 extension, not UC62 (Admin account locking). UC31 now safely cancels only APPROVED/not-yet-sent POs with no receipt, financial, stock or active-shipment obligations, under the original month's lock; it releases the whole commitment once and preserves final approval/audit/approved_at. Sent/partial cancellation remains pending.
- UI: ordinary/large request lists and details, exact monthly summary/PO/projection/utilization, explicit reasoned decisions, blocked shortage/self/stale actions, Owner monthly configuration, and safe warehouse cancellation. Screenshot review corrected action/month-control spacing. Pages never automatically grant funds or reject a shortage.
- Builds PASS; sequential PostgreSQL/backend regression **122/122 PASS**, zero failures/skips (151989ms). Final targeted UC31+approvals/budget **10/10 PASS** (21500ms), including audited malformed-setting repair after the initial full gate. Chrome stock+UC31+Manager/Owner/budget **4/4 PASS** (26.7s), no unexpected JS/console/failed requests; planned underfunding 409 only. Five widths pass overflow; screenshots at 390/1440 were viewed, with final budget-390 and Manager-1440 re-inspected after spacing fixes. Detailed cases and initial SQL/scope fixes are in docs/testing/purchase-approvals.md.
- Tracker: **32 IN_PROGRESS**, **32 NOT_STARTED**, **0 VERIFIED**. UC31/50/58 Workflow Test is IN_PROGRESS for the observed create/submit/allocate/decide/release segments. Unit/component, exhaustive accessibility, supplier sending, sent/partial cancellation, receipt/QC and full UC/WF03 acceptance remain pending. Development ecobike_db, baseline 57 tables, original seed, role grants and immutable triggers are untouched. All fixture/config writes used ecobike_test_codex_nguyen_finance_20261202.
- Continue with the missing procurement send/receipt/QC vertical slices and complete acceptance. No main merge or production deployment.
- Post-integration gate: approvals/monthly budget PostgreSQL/HTTP **7/7 PASS** (22576ms), including the final inventory/receipt/debt/cash non-mutation assertion and safe release/configuration races. Test servers were stopped. Feature commits `a4d5887` and `daaf249` are preserved on the feature branch and included by fast-forward integration.

### UC31 manual supplier evidence → UC32 checkpoint — 3 December 2026

- Code `f93b907`, branch `codex/nguyen/31-supplier-send-evidence`. Added POST purchase-orders/:id/supplier-send under UC31 to record an operator's manual transmission, not to send/verify email or a supplier portal. Baseline suppliers have no recipient endpoint. API/UI explicitly use MANUAL_EVIDENCE and record channel, reference, HTTPS proof, declared sentAt, database recordedAt, actor and frozen approved content. No proof URL is fetched. Provider delivery remains pending.
- Source locking/revalidation checks APPROVED/current version, active supplier/products, no received quantity/receipt, exact amounts and unchanged approved line snapshot, independent final approval/version/timestamp and immutable decision/budget audit. It locks the original approved_at month's budget row; APPROVED → SENT retains total/approved_at and does not debit again. Same/different-key races and send-vs-cancel serialization are tested. Legacy unsigned approval markers cannot silently transition. Existing approved-PO UC32 tracking eligibility is preserved.
- Detail projects persisted evidence without keys/fingerprints, with a complete 160-character reference and expandable original approved content. The inbound link fills kind/source only; actor explicitly chooses carrier/tracking. Actual inbound creation, handoff and partial arrival keep PO SENT and create no stock, receipt, debt or cash. The approved-only cancellation shortcut refuses SENT. No supplier cancellation is fabricated to clean test history.
- Backend/frontend builds PASS; full sequential PostgreSQL/backend **127/127 PASS**, zero failures/skips (276788ms), including five supplier-send cases. Initial combined Chrome 6/6 PASS (48.9s); after header spacing correction a run was interrupted for 7.3 hours and timed out one case (not counted as PASS). Complete unmodified rerun with the same timeouts/assertions passed **6/6** (48.2s). Real future-time rejection/recovery, proof after reload and actual UC32 were tested. Only the planned 400 is permitted in error monitoring; five widths pass overflow; form/record 390/1440 screenshots were inspected and final form-390/record-1440 re-inspected after correction. See docs/testing/supplier-send.md.
- Tracker remains **32 IN_PROGRESS**, **32 NOT_STARTED**, **0 VERIFIED**. UC31/UC32 workflow evidence is IN_PROGRESS for these segments, not complete WF03. Provider delivery, draft edits/cancellation, sent/partial cancellation, UC27 receipt/QC and full acceptance remain pending. All writes/configuration used ecobike_test_codex_nguyen_finance_20261202; ecobike_db, baseline 57 tables, original seed, role grants and immutable triggers are untouched. SENT fixture commitments and their audit/transport history are retained rather than erased.
- Continue with UC27 receipt/QC after inspecting its baseline fields and rejected/pending-stock rules, then downstream debt/acceptance. No main merge or production deployment.
- Post-integration supplier-send PostgreSQL/HTTP gate **5/5 PASS** (18892ms), zero failures/skips. Feature commits `f93b907` and `f14a37b` are included by fast-forward integration. Both test servers were stopped before the next batch.
