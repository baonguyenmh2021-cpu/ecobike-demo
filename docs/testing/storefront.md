# Storefront browser test checkpoint

Use a local isolated database named `ecobike_test_codex_*` with the baseline schema and development seed. Set the backend `DB_*` variables to that database and `PORT=3011`, then run the compiled backend. Set `ECOBIKE_API_PROXY_TARGET=http://127.0.0.1:3011` and run the frontend on port 5176. From the repository root, run `npm.cmd run test:e2e --workspace frontend`.

Every browser test checks `/api/health/database` and rejects a database name outside `ecobike_test_codex_*`. The storefront tests verify the category count against `/api/categories`, four current public products, working category/product links, and the retained `/system-check` route. Screenshots are generated at 390, 768, 1024, 1440 and 1920px; tests check horizontal overflow, browser console errors and the Account link on mobile.

Result on 30 November 2026: full build PASS, 8/8 Playwright tests PASS with two workers against isolated PostgreSQL. Screenshots of Storefront Home at 390 and 1440px were viewed. Product images from the demo seed are placeholders and currently display a fallback. Full accessibility and business workflow acceptance remain pending.
