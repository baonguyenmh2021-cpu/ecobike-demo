# UC54 Testing Evidence

- **Backend unit** (`backend/test/dashboard.unit.test.cjs`): Vietnam month boundary defaults, `kpis` subset normalization, strict 400 validation on invalid/repeated filters, and exact `bigint`-cent decimal composition (`9999999999999999.99`).
- **Backend integration** (`backend/test/dashboard.integration.test.cjs` on guarded `ecobike_test_codex_*`):
  - Verifies `401` anonymous and `403` for `manager`, `accountant`, `warehouse`, `user`, delegated custom non-`OWNER` role holding `UC54`, and inactive-employee `OWNER`.
  - Cross-checks dashboard channel revenue/cash against `UC52` (`GET /api/reports/revenue`) for identical periods and verifies historical filters keep store-wide `inventory` & `approvals` unchanged.
  - Verifies single `REPEATABLE READ READ ONLY` snapshot isolation across concurrent committed `SALE` writes and `SAVEPOINT` isolation when one KPI query fails (returning `status: 'ERROR'` for the failed KPI while keeping the remaining three `OK`, followed by independent `?kpis=inventory` retry recovery).
- **Frontend components** (`frontend/test/components/dashboard.test.tsx`): verifies big decimal display, permission-scoped drill-down hiding (no default Manager/Accountant report links), partial KPI `ERROR` rendering without fake zeros, independent per-KPI retry, and filter retention on denial.
- **Browser E2E** (`frontend/test/e2e/dashboard.spec.ts`): real `demo_owner` session against guarded test DB across `390/768/1024/1440/1920`, zero horizontal overflow, zero Axe accessibility violations, keyboard filter/retry, zero `demo_manager` sidebar leakage, and clean screenshot inspection (`uc54-dashboard-*.png`).
