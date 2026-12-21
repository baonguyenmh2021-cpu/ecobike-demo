# Checkpoint bản nộp — 16 December 2026

## Latest media intake: 22 December 2026

- User supplied `anh-san-pham.zip`; reviewed from integration `f4d9d1e`. Safely extracted to ignored `test-results/product-media-20261222/raw`; all36 JPG/WebP/AVIF files decoded, dimensions/hash recorded and all3 contact sheets actually observed. Twelve SKU folders, one byte-identical duplicate pair in PK001; all3 XD003 images are100px thumbnails. No source URLs provided.
- Blocking content mismatches: PK002 is kayak pump imagery (8584855 rather than requested8056700); XE003 includes Honda SH; XE004 includes Vento S; XD004 mixes different bike types. Other folders have mixed colors/variants or missing model provenance. Preserve originals; never silently publish these as approved matching SKU photos.
- Detailed inventory and requested corrections: `docs/ui-ux/product-image-intake-20261222.md`. No app code/assets were changed, no database writes/seed/activation or real messages. App build/browser results remain those for f4d9d1e/contact; no new test claim for unchanged code.
- Next step: obtain corrected photos/URLs, then verify one exact model/color per SKU and prepare publication/mapping through an approved workflow. Images have not yet appeared on storefront. Do not update6 DEMO products' identity or bypass UC26/UC55/reference-image boundaries.

## Latest storefront addition: Contact and shared footer, 21 December 2026

- User requested a contact/footer design inspired by giantvietnam.vn/lien-he while collecting real product photos. Feature `19a56c6` on `codex/nguyen/store-contact` is pushed and fast-forward integrated. Public `/contact`, header navigation, email CTA, support routes, keyboard FAQ and shared four-column storefront footer; previous Home footer removed. Auth/management/POS remain without the storefront footer.
- Uses the user's existing system email only. No invented address/hotline/social account, company registration/certification, map, message submission or business policy. Mailto opens the user's email app; no new API, database mutation or external email. Real product photos/media publishing remain separate.
- Root build PASS (Vite9.40s); final Chrome contact2+auth4:6/6 PASS36.7s, post-integration same6/6 PASS25.0s. Real compiled API and guarded local finance test DB, ordinary workers off. Five widths390/768/1024/1440/1920 with full-page Axe/overflow; observed contact390/1440 screenshots. Initial5/6 monitor failure retained; login probe401 is now explicitly asserted exactly once, not silently ignored. See `docs/ui-ux/contact-and-footer.md`, `logs/store-contact-final-browser.log`, `logs/store-contact-post-browser.log`.
- Test runner taskkill cleanup did not terminate the child servers as expected on this host; verified exact listening test ports/PIDs via netstat and stopped only those six owned API/Vite processes directly. No user app ports touched. No UC tracker promotion or deployment claim. Continue real SKU image collection/mapping and review publication, followed by intended demo workflow/domain checks.

## Latest review: 21 December 2026, demo tomorrow

- User asks whether the existing project is sufficient for tomorrow's demo and plans to add real product photos. Review from integration `9d689ff`; original workspace remains on older dirty `codex/nguyen/wf10-acceptance`. Preserve all original changes. Use `.worktrees/submission-release` for the integrated candidate.
- Fresh Neon TLS READ ONLY checks: exact57 tables/4 views/572 constraints, 13 users/9 employees/8 products/0 orders. Six ACTIVE SKUs and six inventory rows with available stock, but zero products with public image rows. One additional Sales account has expired temporary credentials; other active Sales accounts exist. All eight principal demo role types have ACTIVE accounts. No Neon/dev writes or real emails during this review.
- Detailed demo checklist and limitations: `docs/testing/demo-readiness-20261221.md`. Existing reference-image form does not publish storefront media. No original photos supplied in this request; do not change baseline schema or development data to manufacture an image demo.
- Tracker remains28 backend TESTED/30 frontend TESTED, zero fully VERIFIED. All64 Workflow Test cells say TESTED, but composed full acceptance remains separate. Existing64-UC walkthrough is scenario guidance, not a new64/64 acceptance run.
- Root build rerun PASS (frontend7.27s); four Neon-check/foundation/Vercel units PASS. Current-day real Chrome/API regression17/17 PASS2.2m on guarded local finance DB (all ordinary workers off); log `logs/demo-readiness-20261221-browser.log`. Initial test listener25245 failed EACCES even outside sandbox; switched only test ports to41045/42045, preserving assertions and retry0. Observed account desktop/loading and password-change390 screenshots. This is scoped demo smoke, not full64-UC/16-workflow acceptance; no tracker promotions.

## Latest: Product draft CTA button styling (`/management/products`)

- Styled the primary creation link `<Link to="/management/products/new">Đề xuất SKU mới</Link>` in `frontend/src/features/product-drafts/ProductDraftsPage.tsx` with `className="primary-button"` and updated `.draft-actions` rules in `frontend/src/features/product-drafts/product-drafts.css` so `.draft-actions a.primary-button` (`#173d32` fill, white text, `min-height: 46px`), `.draft-actions a:not(.primary-button)`, and `.draft-actions button` align uniformly as accessible buttons while preserving `<Link>` navigation semantics.
- Extended `frontend/test/e2e/product-drafts.spec.ts` to visit `/management/products`, verify primary-button contrast/alignment and `390/768/1024/1440/1920` scroll width + WCAG AA Axe audit with 0 violations, capture list screenshots (`product-draft-list-390.png`, `product-draft-list-1440.png`), and navigate cleanly to `/management/products/new`.
- Verified on feature branch `codex/nguyen/product-draft-button-css` (`9dc456b64040f0d86761c265b58c67e4e3e734fd`):
  - Root `npm.cmd run build` + strict component typecheck (`test:components:types`) **PASS**.
  - Related Vitest component suites (`staff-experience.test.tsx`, `procurement-experience.test.tsx`, `stock-count-evidence.test.tsx`): **33/33 PASS**.
  - Isolated local PostgreSQL (`ecobike_test_codex_nguyen_finance_20261202`, workers off) Chrome Playwright E2E `product-drafts.spec.ts`: **2/2 PASS** (`39.7s`); visually inspected `product-draft-list-{390,1440}.png` and `product-draft-create-{390,1440}.png`.

## Earlier: PostgreSQL checked-out client error guard & TLS keepalive (`DatabaseService`)

- Diagnosed why idle local Neon backend daemon (`task-5501`) crashed after `3h7m46s` with `Error: read ECONNRESET` (`Unhandled 'error' event` at `pg` `Client._handleErrorEvent`): `pg-pool` removes `idleListener` while a `PoolClient` is checked out via `pool.connect()` (`acquireClient()`), leaving callers (`NotificationDeliveryService` polling every `10s < 30s idleTimeoutMillis`, plus transactional `TransactionService` callers) without an active `'error'` listener if Neon/NAT resets the socket mid-checkout.
- Implemented fix on feature branch `codex/nguyen/neon-pool-error-guard` (`9f643f846f287ac8467a5b5545eb56c2353076cb`, integrated `--ff-only` into `codex/fullstack-integration`):
  - `backend/src/database/database.service.ts`: attaches a sanitized `'error'` listener on every `acquireClient()` checkout (logging only safe uppercase codes matching `/^[A-Z0-9_]{1,40}$/`, zero URLs/SQL/credentials), marks dead checked-out clients so `client.release()` / `client.release(false)` always discards them from the pool, removes the temporary listener in `finally` to avoid listener accumulation, and preserves `pg-pool` double-release protection.
  - `backend/src/config/database.config.ts`: enables `keepAlive: true`, `keepAliveInitialDelayMillis: 10000`, and `maxLifetimeSeconds: 1800` so long-lived TLS connections rotate cleanly between transactions on both local Neon and Render Free.
  - Added `backend/test/database-pool-error.unit.test.cjs` (`4/4` tests).
- Verified on `9f643f846f287ac8467a5b5545eb56c2353076cb`:
  - Root `npm.cmd run build` (`backend` `nest build` + `frontend` `tsc --noEmit && vite build`) **PASS**.
  - Pure unit tests (`database-pool-error.unit.test.cjs`, `transaction.failure.test.cjs`, `mail-relay.unit.test.cjs`) **15/15 PASS**.
  - Isolated local PostgreSQL (`ecobike_test_codex_nguyen_finance_20261202`, workers off): `transaction.integration.test.cjs`, `notification-delivery.integration.test.cjs`, `customer-profile.integration.test.cjs` **5/5 PASS**.
- Updated `docs/submission/release-manifest.json`, rebuilt/visually inspected `docs/submission/EcoBike-report.pdf` (`report.html`, `report.md`), and restarted the local Neon backend (`127.0.0.1:3000`) alongside Vite (`127.0.0.1:5175`).

## Earlier: Readable Vietnamese permission labels on `/management/rbac` and `/management/rbac-changes` (`UC61`)

- Frontend-only enhancement on feature branch `codex/nguyen/rbac-permission-labels` (`490e96daed969cc4959325412030bf71e0c3f037`, integrated target `codex/fullstack-integration`): preserves all 64 `permissions.code` (`UC01..UC64`), baseline 57 tables, backend API contracts (`permissionIds`, `parentRoleIds`, `expectedRevision`, `Idempotency-Key`, CSRF), and existing RBAC boundaries (Owner is never implicitly granted `UC61`).
- Added `frontend/src/features/rbac/permission-labels.ts` mapping all 64 `UC01..UC64` permissions (`docs/handoff/uc-tracker.csv`), 30 module keys, and HTTP/semantic action verbs cleanly to Vietnamese with safe fallbacks for unknown codes/modules/actions.
- Updated `frontend/src/features/rbac/RbacReviewPage.tsx`, `RbacChangesPage.tsx`, and `rbac.css`:
  - `/management/rbac`: `Quyền` cell displays Vietnamese title + standalone `UCxx` `<span className="rbac-code">` tag (preserving exact selectors); `Module / Hành động` shows Vietnamese labels with concise `(module / action)` reference; `Tìm quyền` filters across Vietnamese title, `UC` code, module, and action.
  - `/management/rbac-changes`: displays `<Tên chức năng tiếng Việt> (UCxx)` in `Quyền trực tiếp` picklist, `Quyền trực tiếp đã chọn`, `Quyền trước`, and `Quyền đề xuất` while keeping `permissionIds` payloads unchanged.
- Verified against isolated local `ecobike_test_codex_nguyen_finance_20261202` (all workers off): root `npm.cmd run build` PASS (`7.21s`), `test:components:types` PASS, Vitest (`rbac-review.test.tsx` `8/8` + `rbac-changes.test.tsx` `9/9`) **17/17 PASS**, Chrome Playwright (`rbac-review.spec.ts` + `rbac-change.spec.ts` `--workers=1`) **8/8 PASS** (`2.4m`, 390/768/1024/1440/1920px screenshots observed with zero clipping/overflow, WCAG AA Axe 0 violations; updated Manager denied route-guard assertions to current `ManagementLayout` card `"Không có quyền truy cập trang này"`).
- Updated `docs/submission/release-manifest.json` and rebuilt/inspected `docs/submission/EcoBike-report.pdf` (`report.html`, `report.md`).

## Earlier: Live Apps Script Gmail OTP verified & customer phone update added (`UC09`)

- Validated and verified Google Apps Script HTTPS mail relay (`Phiên bản 6`, rotated secret cleanly in ignored `.worktrees/submission-release/backend/.env.release.private`, zero secrets printed/committed): test email (`accepted: true`) and live browser registration OTP delivered to Gmail inbox, verified via `/verify-account`, and logged into `/account` against Neon `neondb`.
- Implemented customer self-service contact phone update on `PATCH /api/customers/me` (`UpdateProfileDto`, `CustomerProfileService.updateProfile`, `CustomersController`) and `/account/profile` (`customers.api.ts`, `ProfilePage.tsx`, `profile.css`) on feature branch `codex/nguyen/customer-profile-phone` (`b58a460402f89329d7149ea17ce4490dbe9b2b1b`, integrated target `codex/fullstack-integration`):
  - Preserves baseline 57-table schema (`customers.phone`, `customers.phone_verified_at`), rejects `email` on `PATCH /api/customers/me` (`400`), validates optional `phone` (`8–25` chars, `8–20` digits, or `''`/`null` to clear), resets `phone_verified_at = NULL` only when `phone` changes (`$4::boolean`, avoiding PostgreSQL `42P08`), preserves `phone` when omitted, and audits `CUSTOMER_PROFILE_UPDATED` inside the caller transaction.
  - Verified against isolated local `ecobike_test_codex_nguyen_finance_20261202`: root `npm.cmd run build` PASS, `customer-profile.integration.test.cjs` + `staff-customers.integration.test.cjs` **3/3 PASS**, `test:components:types` + full Vitest `test:components` **39/39 files (256/256 tests) PASS**, Chrome Playwright (`customer-profile.spec.ts` + `customer-experience.spec.ts`) **3/3 PASS** (`58.6s`, 390/768/1024/1440/1920px screenshots observed clean, WCAG AA Axe 0 violations).
- Updated `docs/submission/release-manifest.json`, `scripts/build-submission-report.py`, and regenerated/observed `docs/submission/EcoBike-report.pdf` (`report.html`, `report.md`). Pending: Render Free backend Web Service creation by user (`EMAIL_RELAY_*` + `DB_*`) -> `scripts/configure-vercel.mjs` -> Vercel deployment.

## Earlier: Neon 1B+2A bootstrap applied, READ ONLY verified, Render branch synced

- Feature branch `codex/nguyen/neon-demo-bootstrap` (integrated target `codex/fullstack-integration`): updated `render.yaml` (`branch: codex/fullstack-integration`), completed `scripts/demo-foundation-data.cjs`, `scripts/bootstrap-neon-demo.cjs`, `scripts/bootstrap-neon-demo.test.cjs`, and `scripts/build-submission-report.py` at code commit `77fca6002f5827a5fd105df87903ab1718b9b41e`.
- Verified bootstrap/Vercel/Neon unit suites (`9/9 PASS` via `node --test`: `init-neon-demo.test.cjs`, `check-neon-demo.test.cjs`, `bootstrap-neon-demo.test.cjs`, `configure-vercel.test.mjs`) and READ ONLY preflight on Neon `neondb` (`emptyTargetReady: true`, `budgetMonth: 2026-12`).
- Executed atomic Option `1B+2A` bootstrap (`scripts/bootstrap-neon-demo.cjs --apply`) in a single TLS `verify-full` transaction on Neon `neondb`:
  - Option `1B`: inserted `9` roles, `64` permissions, `8` inheritance edges, `59` `role_permissions`, `29` `system_settings` (including `PO_MONTHLY_BUDGET:2026-12`), and `8` distinct accounts (`ADMIN`, `OWNER`, `SALES_STAFF`, `WAREHOUSE_STAFF`, `TECHNICIAN`, `ACCOUNTANT`, `MANAGER`, `CUSTOMER`) with individual CSPRNG temporary passwords (`must_change_password = true`, expiry `2026-12-15T09:04:34.486Z`) written exclusively to ignored root private file `D:\TKWeb\EcoBike Manager\backend\.env.demo-credentials.private` (`git check-ignore` confirmed). Zero fabricated approvals, emails, or verified flags.
  - Option `2A`: inserted `DEMO-V1` warranty policy (`OWNER` approved), `6` `[DEMO]` SKUs (`4` vehicles with `12` `AVAILABLE` `vehicle_units` + `2` accessories), balanced `OPENING` `stock_movements` (`OPENING_LEDGER_BALANCE_MISMATCH` checked inline), `2` suppliers, `2` carriers, and `2` active promotions (`DEMO10`, `DEMO500K`), with `0` fake orders, payments, invoices, or product images.
- Re-verified live Neon `neondb` READ ONLY immediately via `scripts/check-neon-demo.cjs --check`: exact `57` tables, `4` views, `572` constraints, `roles: 9, permissions: 64, role_inheritance: 8, role_permissions: 59, system_settings: 29, users: 8, employees: 7, products: 6, orders: 0, notifications: 0`.
- User lifted Render deferment: local demo servers (connected to Neon `neondb` with `CHECKOUT_TAX_RATE_PERCENT=0`, `CHECKOUT_DELIVERY_FEE_VND=0`, workers off) and a secret-free Render + Google Apps Script setup checklist are prepared so the user can test locally immediately and return the live Render URL + GAS `/exec` URL for `scripts/configure-vercel.mjs` and Vercel deployment.
- Updated `docs/submission/release-manifest.json`, `docs/submission/README.md`, and rebuilt/visually verified `docs/submission/EcoBike-report.pdf` (`report.html`, `report.md`).

## Earlier: Bootstrap proposal, Neon READ ONLY status verification, and refreshed submission report

- Feature branch `codex/nguyen/neon-demo-bootstrap` (from `codex/fullstack-integration` `efadfad`): added tooling commit `64f0d8ca75798b9d0953d61179222659346b7be4` cleanly separating unblocked verification/proposal work while respecting deferred Render and untouched root workspace (`codex/nguyen/wf10-acceptance`).
- Independent READ ONLY verification via `scripts/check-neon-demo.cjs` (`sslmode=verify-full` against root `backend/.env.release.private` `neondb`, zero credentials logged) confirmed live Neon PostgreSQL holds exact 57 baseline tables, 4 views, 572 constraints, and `0` rows across `roles`, `permissions`, `role_inheritance`, `role_permissions`, `system_settings`, `users`, `employees`, `products`, `orders`, and `notifications`.
- Audited backend onboarding/ledger code (`StaffAccountsService`, `StaffApprovalService`, `RbacService`, `StaffCredentialsService`, `InventoryCountSnapshotService`, `warranty_policies`) and prepared `docs/architecture/neon-demo-bootstrap-proposal.md` + `scripts/demo-foundation-data.cjs` + unit suite (`6/6 PASS`): explains empty-DB circular `ADMIN`+`OWNER` constraint under `UC60`, enforces CSPRNG random temp passwords + `must_change_password=true` + private local output without `Demo@1234` or fabricated `approval_requests`/`email_verified_at`, and requests explicit user decision between Options `1A`/`1B` (Genesis pair only vs full 7 demo staff roles + private temp passwords) and `2A`/`2B` (minimal `[DEMO]` catalog + balanced `OPENING` stock vs empty catalog).
- Updated `scripts/build-submission-report.py`, `docs/submission/release-manifest.json`, `docs/submission/README.md`, and regenerated/observed PDF/HTML/Markdown reports accurately showing Neon initialized (`neondb`, 57 tables, 0 rows), Render deferred by user, Vercel un-deployed pending backend HTTPS URL, mail relay unverified, and tracker counts (`Backend 28 TESTED`, `Frontend 30 TESTED`, `0 VERIFIED`).

## Earlier: Neon baseline initialized; Render deferred by user

- User created the Free Singapore Neon project `ecobike-demo` and saved its connection privately in the ORIGINAL workspace `backend/.env.release.private` (not the release worktree file). Original file is Git-ignored; no URL, password or relay key is printed or committed. Do not assume both private files contain the same settings.
- User explicitly deferred Render setup. Do not resume provisioning Render until requested. This does not make the existing Vercel project a deployed working website.
- `scripts/init-neon-demo.cjs` passed two policy/DDL unit tests and a READ ONLY preflight: target `neondb`, zero public objects. It then initialized the unchanged baseline `database/migrations/001_schema.sql`, SHA256 `7a3583a90ae8f34d24ed8fec1ee2246426d0e4ca90f2a63a1b0a90074dd4d4ac`, in one guarded transaction and checked the exact 57-table set before COMMIT. No expense migration or seed ran.
- Independent new-connection READ ONLY verification: 57 public tables, 4 views, 572 information_schema constraints; users/products/notifications each zero. Original `ecobike_db` and local test DB were untouched. No demo credentials, real email or financial events created.
- Next database task is a reviewed fresh-demo bootstrap for foundational roles/permissions/settings and private initial credentials; do not import the development seed/default passwords or fabricate account approval/audit proof. No functional login/catalogue is expected from an empty baseline alone. Existing report remains an earlier submission snapshot and needs a cloud-status refresh before final delivery.

## Integration checkpoint

- Feature/report commit `554bff0` is pushed on `codex/nguyen/submission-release-20261215` and fast-forward integrated into `codex/fullstack-integration`, without conflicts or touching the original workspace.
- Post-integration guarded PostgreSQL WF10 suite: 4/4 PASS, zero skips/failures; evidence `logs/submission-post-integration-workflow.log`. HTTPS mail relay and Vercel generator units: 9/9 PASS. No real email was sent; this is not cloud acceptance.
- PDF bytes are preserved with `*.pdf binary` in `.gitattributes`; staged/local hashes matched. Final report is available at `docs/submission/EcoBike-report.pdf` and still explicitly records account-setup blockers and no live URLs.
- Next action requires Render/Neon login and Gmail relay authorization; do not invent credentials, bootstrap cloud data or claim deployment. User has already approved free hosting, public Vercel demo and demo tax/delivery zero.

## Mục tiêu hiện tại do người dùng chốt

Ưu tiên bản nộp ngày15/12 gồm source GitHub, website đã deploy và báo cáo. Đây chưa phải chấp thuận giảm/xóa các UC còn thiếu hay tuyên bố100%. Người dùng xác nhận tài khoản Vercel `endenko`, chọn toàn bộ phương án miễn phí, cho phép công khai riêng project demo để giảng viên mở link. Chưa có tài khoản Render/Neon; cần người dùng đăng ký/đăng nhập. Không tự tạo dịch vụ trả phí, mua domain hoặc merge main.

## Workspace và source

- Workspace gốc vẫn ở `codex/nguyen/wf10-acceptance`, có test WF10 đang sửa và các thay đổi CRLF/deletion/context/logs ngoài phạm vi; không ghi đè hoặc stage toàn bộ.
- Bản nộp tách bằng worktree `.worktrees/submission-release`, branch `codex/nguyen/submission-release-20261215`, từ integration `d55708e7be6f16715188fa0a75870cec506e34cf`. Node dependencies là junction tới node_modules có sẵn; không sửa dependencies ứng dụng.
- Đã sửa deadlock expiry/cancel: khóa tập order hết hạn theo native ID trước inventory, freeze tập đó; lazy checkout dùng cùng thứ tự. Clock thực dùng cho expiry/released_at. Test native barrier giữ nguyên, không retry che lỗi.
- Bổ sung transport `MAIL_TRANSPORT=apps-script` qua HTTPS. SMTP default giữ nguyên; URL Google cố định/validated, HMAC, timestamp, ACK gắn notification ID+namespace; response redirect chỉ GET sang Google content host, không forward signed body. Outbox plaintext message shape giữ nguyên, ID truyền riêng. Google Apps Script nguồn ở deployment/mail-relay; chỉ scope gửi email. Cache dedupe là best effort6h, không hứa exactly-once/mailbox arrival.
- Render Blueprint Free không migration/seed, workers off tới khi cấu hình/data an toàn. Vercel config generator yêu cầu Backend HTTPS thật, API proxy trước SPA/private no-store. Không đặt URL giả hoặc API secret vào frontend.

## Bằng chứng đã có

- Native workflow4/4 PASS24361.4936ms; source cũ tái hiện cancellation HTTP500 ở `logs/wf10-expiry-cancellation-red.log` tại workspace chính.
- Related backend12files73/73 PASS236203.7232ms trước transport mới; mail/auth/outbox/deployment7files22/22 PASS74664.1135ms sau transport (bao gồm7 relay unit). Không cộng các bộ để giả một full regression.
- Vercel generator2/2 PASS; root `npm.cmd run build` PASS, frontend6.52s. Không rebuild backend khi các suite chạy.
- Candidate production Chrome17/17 PASS1.7m, real API/local guarded60-table DB: auth, registration, cart/transfer/checkout, actual accessory/vehicle issue, inventory report. All ordinary workers off, no email thật. Generated screenshots require actual observation before final visual claim; baseline cart screenshots are from earlier observed integration.
- Report generator đã tạo PDF12pages, HTML, Markdown và annex64UC từ tracker. Bản PDF hiện thể hiện cloud chưa setup, chưa final SHA; cần rebuild manifest/report sau commit/deploy và quan sát mỗi trang PNG. Bộ công cụ PDF nằm trong ignored `.cache/reporting`, PyMuPDF có sẵn ở cache workspace chính.

## Cloud đã thực hiện và còn chặn

- Created Vercel project `ecobike-demo-baonguyen`, ID `prj_qwwsc3FKsnMYjSANAydkNiiCL4tX`, team `team_blt8sqvJQ9ixAqMCP9WBUGga`, Node24.x, source private, no deployment/domain yet. User explicitly approved disabling Vercel SSO for this project only after auto-review initially rejected that persistent protection change; the approved retry succeeded. App auth/RBAC is unchanged.
- Không có Render/Neon connector; tài khoản chưa tạo, chưa có backendURL/database credentials. Cần bước user login/registration qua browser. Chưa publish Google relay hay cấp quyền MailApp, chưa gửi/xác minh OTP thật.
- Canonical57-table schema at database/migrations/001_schema.sql. Do not apply002_expenses on cloud without separate review. Read fallback already returns STORAGE_REVIEW_REQUIRED/null for missing expense storage. Do not use original development seed/passwords on public deployment; prepare reviewed fresh demo initialization with private credentials once exact new Neon target is available. Never migrate ecobike_db/copy whole test DB.
- User explicitly approved demo-only0% tax/0VND delivery after receiving a plain explanation. Recorded in docs/requirements/submission-demo-policy.md and Render env configuration; no service hardcode or commercial-operation approval inferred. Do not ask this demo decision again. UC43/UC63 and other original supplier/media/warranty gaps remain.

## Điểm tiếp tục

Chốt/review/push source nhánh nộp; cập nhật manifest với codeSHA/test thực tế; render/observe đủ12pages và chuẩn bị report links. Giữ fullstack tracker28 Backend TESTED/30 Frontend TESTED/0 VERIFIED đúng bằng chứng. Sau khi user có tài khoản: xác nhận Neon mới/trống, review bootstrap57/private credentials, provision Free Render with signed HTTPS mail settings, generate exact API rewrite, deploy Vercel from reviewed SHA, observe live browser critical journeys, record URLs/mail receipt/limitations, rebuild report, then push final source/doc checkpoint. No promises of assistant background work after session ends.

## Source/report checkpoint thực tế

- Code commit `95f4189b52874efa587c4c37957b8e45f88a247a` đã push nhánh nộp. Root build PASS, production Chrome17/17 PASS1.7m với backend candidate; 73/73 và22/22 có phạm vi như trên. Không suy ra full backend regression sau tất cả thay đổi.
- Báo cáo PDF12pages đã render ra PNG và quan sát đủ từng trang bản cuối sau chốt demo policy; không clipping, overflow hay mất glyph tiếng Việt quan sát được. Phụ lục đủ64rows, SHA code đúng95f4189, Backend28/64 và Frontend30/64; không ghi cloud đã deploy. HTML/Markdown cùng manifest. Khi có liveURL và test cloud phải rebuild/review lại phần thay đổi.
- Tệp private ignored `backend/.env.release.private` được tạo với secret relay ngẫu nhiên; không in giá trị. URL relay/database còn trống. Người dùng nhập riêng trên cloud hoặc file này, không chat/GitHub. Không có secret trong report/source.
- Tiếp tục từ account setup Render/Neon và Google relay authorization; không hứa website đã online. Project Vercel public được chấp thuận, Node24.x, deployment vẫn chưa có. Giữ các worker off cho đến khi database demo/hàng chờ/recipient được kiểm tra để tránh gửi notice seed tới người khác.
