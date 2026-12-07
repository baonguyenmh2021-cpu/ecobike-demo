# Warranties & After-Sales Exceptions Testing (Stage 3)

## Automated Suites
- Backend integration: `backend/test/warranties-and-exceptions.integration.test.cjs`
  - POS & outbound `DELIVERED` warranty activation + legacy NULL `warranty_policy_version` skip.
  - `UC18` bare-frame `403` rejection, cross-customer isolation, generic OTP challenge, OTP verify cookie, `zero PII` / `zero COGS` payload check.
  - `UC17` idempotent claim creation (`SUBMITTED`) by customer and verified guest.
  - `UC33` intake verification + stock/vehicle status preservation + RBAC enforcement.
  - `UC34` policy coverage bounds enforcement (refuses `ELIGIBLE` when expired) & `INELIGIBLE` assessment.
  - `UC57` Owner decision on `WARRANTY_EXCEPTION` & `RETURN_EXCEPTION` (non-Owner `403`, Manager `UC51` blocked during pending `RETURN_EXCEPTION`, final decision immutability, technical findings preserved verbatim).
- Frontend Vitest component suite: `frontend/test/components/warranties.test.tsx`
- Real Chrome Playwright E2E + Axe accessibility (390/768/1024/1440/1920): `frontend/test/e2e/warranties.spec.ts`

## Database & Worker Guards
- All tests run strictly against `ecobike_test_codex_nguyen_finance_20261202` with `INVENTORY_ALERT_WORKER_ENABLED=false`, `PRICING_WORKER_ENABLED=false`, `HOLD_SWEEP_ENABLED=false`, `NOTIFICATION_WORKER_ENABLED=false`.
