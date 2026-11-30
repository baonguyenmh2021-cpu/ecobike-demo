# UC10 test evidence

- Isolated local PostgreSQL database: `ecobike_test_codex_6d74e745`. Browser health checks confirm both frontend proxy and backend use this database before writes. `ecobike_db` is untouched.
- Backend suite: **85/85 PASS**. UC10 tests cover guest cookie isolation, CSRF, quantity validation, inactive or missing SKU, insufficient stock, absolute retry, PATCH, DELETE, unchanged reservation, account customer ownership and account session CSRF.
- Chrome browser: product detail to guest cart, quantity update, PostgreSQL row and unchanged reservation check, removal, and width checks at 390, 768, 1024, 1440 and 1920px. Full browser regression: **14/14 PASS** with one worker. Screenshots `frontend/test-results/cart-390.png` and `cart-1440.png` were observed; the test runner ignores them in Git.

UC10 is IN_PROGRESS until the full checkout workflow, all exception paths and acceptance evidence are complete.
