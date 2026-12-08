# Repairs & Parts Ledger Testing (Stage 4)

## Automated Suites
- Backend integration: `backend/test/repairs.integration.test.cjs`
  - Auth/RBAC (`UC35`/`UC36`/`UC37`), CSRF, UUID `Idempotency-Key` replay/conflict.
  - Paid quote version bump invalidating stale consent and blocking `IN_PROGRESS` / `REPAIR_ISSUE` before valid customer consent (`ck_repair_tickets_1`).
  - Warranty repair link check requiring UC34 `ELIGIBLE` or UC57 `APPROVED` exception; customer `vehicle_units` and vehicle `inventories` stay untouched.
  - Sequential status enforcement (`WAITING_APPROVAL -> IN_PROGRESS -> QC_DONE -> READY -> DELIVERED`), encrypted `READY` and quote customer notifications.
  - `UC36` `REPAIR_ISSUE` / `REPAIR_RETURN` inventory/stock_movements ledger parity, `ACCESSORY`-only guard, insufficient-stock/excess-return rejections, moving average cost recalculation, and low-stock alert sync.
  - `UC37` append-only `repair_progress` timeline including component serial swap fields and non-cost public UC18 visibility.
- Frontend Vitest component suite: `frontend/test/components/repairs.test.tsx`
- Real Chrome Playwright E2E + Axe accessibility (390/768/1024/1440/1920): `frontend/test/e2e/repairs.spec.ts`

## Database & Worker Guards
- All backend and browser integration runs target isolated `ecobike_test_codex_nguyen_finance_20261202` with `57` baseline tables and all background workers disabled.
- Final post-Stage-4 verification executes full sequential backend regression across all `backend/test/*.test.cjs` (`--test --test-concurrency=1`).
