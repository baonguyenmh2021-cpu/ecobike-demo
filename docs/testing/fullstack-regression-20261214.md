# Four-group regression evidence - 14 December 2026

These runs cover implemented slices; they do not certify all 64 UCs, 36 modules or 16 complete workflows. All four groups remain IN_PROGRESS. No development database writes, migrations or reseeding occurred.

| Check | Actual result and scope |
| --- | --- |
| Backend | 106 compiled integration files, serial Node tests: 572/572 PASS, zero failed/skipped/cancelled, 931299.6372ms. `logs/group-closure-full-backend-20261214.log`; backend source unchanged since UC31 draft editing 5bc47bd. |
| Build integrity | Root `npm.cmd run build` PASS. Backend/dist 281 JS files SHA256 `1526144c4f35ec4183a4171469b66188b26d488efa996afb3d716d72b046337b` before/after rebuild, proving the tested backend stayed unchanged. |
| Components | 32 frontend files, 200/200 PASS130.87s. `logs/logout-recovery-full-components.log`; strict component and affected E2E types PASS. Component doubles remain isolated test evidence. |
| Production frontend Chrome | 16/16 PASS1.7m covering auth/customer session, POS/invoice/discount, draft exit and new logout uncertainty. `logs/logout-recovery-20261214-browser.log`; actual built frontend, real API and PostgreSQL. |
| Earlier critical route sweep | 24/24 PASS5.6m after explicit keyboard modal containment correction; `logs/pos-router-delivery-20261214-browser.log`. Procurement, sales/cart/checkout, portal roles, original auth/POS assertions retained. |

Runs use existing isolated `ecobike_test_codex_nguyen_expenses_20261208`, local-host/name/current_database/API guards and disabled ordinary workers. Backend regression finished before database-mutating browser checks. Production frontend preview uses explicit loopback API/base ports. Only owned servers are stopped. No real SMTP arrival, bank settlement, supplier delivery, production deployment or business VERIFIED claim follows from these runs.

New uncertain-logout state passed Axe and overflow at 390/768/1024/1440/1920px. Actual screenshots at390/1440 were observed. The tests check real CSRF refusal, controlled503 without mutation, actual logout commit followed by response loss, exactly one original revocation audit, revoked sibling sessions and unchanged saved staff POS draft. Component tests additionally cover timeout, immediate duplicate attempts and detached/old-identity UI callbacks; they do not certify every HttpOnly-cookie network race.

Post-integration on source0d0249a: 15/16 PASS; the remaining original PASSWORD_CHANGE_ONLY test never started (0ms), because the Windows Node test worker exited3221226505. Its unchanged assertions then passed focused1/1 in4.0s. These are separate runs. `logs/logout-recovery-post-integration-native-worker-failure.log` and the private copied Playwright artifacts preserve the failure; `logs/logout-recovery-post-focus-browser.log` records the focused result. This adds evidence of a native worker failure, not an application fix or clean16/16 post-integration run.

Historical failures are retained: Windows Vite dev native exit3221226505 has no established root-cause fix; production preview is separate valid evidence. A failed new keyboard assertion led to an actual modal fix, not an assertion removal. Previous 34/35 broad sweep plus focused1/1 is not described as one clean35/35 execution. See linked slice documents and the latest handoff for source SHAs and post-integration delivery.
