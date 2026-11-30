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
