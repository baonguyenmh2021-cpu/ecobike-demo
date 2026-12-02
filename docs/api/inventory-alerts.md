# UC29 inventory monitoring

`GET /api/inventory/alerts` requires an authenticated session and effective `UC29` permission. It is read only and creates no notifications, purchase orders, proposals or audit events. No CSRF token is needed for this GET; there is no mutation endpoint in this slice.

Query parameters: `page` (positive integer, default 1, maximum 999999), `state` (empty, `LOW`, `INCONSISTENT`), `q` (literal case-insensitive substring of SKU or name, maximum 100 characters). Unknown or repeated parameters are rejected with 400. Invalid sessions return 401; insufficient permission returns 403.

The response contains `total`, `low`, `inconsistent`, `page`, `pageSize:20`, and `entries`. Counts follow the selected search/state filter and share the rows' SQL snapshot. Entries sort by product ID descending and expose only product ID, SKU/name, on-hand, reserved, quarantine, minimum, available, state and shortfall. Cost and notification recipients are excluded. All products, including inactive/draft ones with inventory problems, remain visible for internal review.

Available is on-hand minus reserved minus quarantine, calculated with bigint arithmetic. `LOW` means a consistent available quantity strictly below the SKU's `min_quantity`; equality is not low. Shortfall is minimum minus available and is informational, not an order quantity. Missing inventory, negative component/minimum, or negative available quantity is `INCONSISTENT`, with no shortfall recommendation. Missing values remain null. Healthy products are excluded. The public stock threshold setting is never used here.

## Remaining scope

The source specification requires both a read-only GET/postcondition and persistent deduplicated notifications after movements/on a schedule. This implementation preserves read-only GET semantics. Event-triggered/periodic notification generation, recipient configuration, episode deduplication/recovery and UC31 procurement proposal integration remain unimplemented. They need an independent writer/worker path; they must not be hidden inside GET. UC29 remains IN_PROGRESS.

The baseline constraints already prevent negative inventory. This change neither alters the 57-table schema nor bypasses constraints.
