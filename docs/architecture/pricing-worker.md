# UC55 activation worker

`PRICING_WORKER_ENABLED=false` is the default in backend/.env.example. Opt in with `true` only for the intended application/database environment. Do not change the user's development configuration or turn it on against ecobike_db during testing. No production deployment or environment change is performed by this implementation.

The in-process Nest worker starts only with that exact flag, scans up to20 due new-SKU histories and calls the same protected application transaction used by the Owner due-action API. Histories require PRODUCT_ACTIVATION/product scope and APPROVED source request. Service validation rejects forged legacy markers, missing immutable decisions, stale/tampered packages or mismatched source/policy/version. It never applies a price early.

Keyset pagination advances by approval ID even when a source fails, so twenty invalid schedules cannot indefinitely hide a healthy later schedule. It wraps at the end to retry failures and pick up newly due earlier requests. More pages schedule after1 second; completed/failed sweeps retry after30 seconds. Application is at or after the effective time, subject to successful validation, database availability and scan latency.

Each application has its own READ COMMITTED transaction/client and product → request → history row locks; a3-second lock timeout prevents a blocked source holding the entire scan indefinitely. Multiple processes may select the same item, but the source lock/applied marker/immutable audit recheck prevent duplicate application. No external scheduler, new queue/table/index or deployment account is required.

The timer is unref'd, scans do not overlap within one worker, and shutdown clears the timer and waits for the current scan to complete. Logs report generic failures without dumping package/URL/credentials. Owner can inspect the stored history and use the same due-action API for recovery; it does not bypass source validation. Invalid/stale sources require reconciliation, not history deletion or a force-apply flag.

Tests set both PRICING_WORKER_ENABLED and INVENTORY_ALERT_WORKER_ENABLED to false except isolated scheduler tests using an in-memory service. Full backend regression and browser suites run sequentially on the guarded test DB. Unit tests cover opt-in/shutdown and pagination across twenty invalid schedules; PostgreSQL tests cover actual activation, stale refusal, race/idempotency and audit rollback.
