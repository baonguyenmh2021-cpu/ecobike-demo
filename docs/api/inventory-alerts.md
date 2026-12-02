# UC29 inventory monitoring

`GET /api/inventory/alerts` requires an authenticated session and effective `UC29` permission. It is read only and creates no notifications, purchase orders, proposals or audit events. No CSRF token is needed for this GET; there is no mutation endpoint in this slice.

Query parameters: `page` (positive integer, default 1, maximum 999999), `state` (empty, `LOW`, `INCONSISTENT`), `q` (literal case-insensitive substring of SKU or name, maximum 100 characters). Unknown or repeated parameters are rejected with 400. Invalid sessions return 401; insufficient permission returns 403.

The response contains `total`, `low`, `inconsistent`, `page`, `pageSize:20`, and `entries`. Counts follow the selected search/state filter and share the rows' SQL snapshot. Entries sort by product ID descending and expose only product ID, SKU/name, on-hand, reserved, quarantine, minimum, available, state and shortfall. Cost and notification recipients are excluded. All products, including inactive/draft ones with inventory problems, remain visible for internal review.

Available is on-hand minus reserved minus quarantine, calculated with bigint arithmetic. `LOW` means a consistent available quantity strictly below the SKU's `min_quantity`; equality is not low. Shortfall is minimum minus available and is informational, not an order quantity. Missing inventory, negative component/minimum, or negative available quantity is `INCONSISTENT`, with no shortfall recommendation. Missing values remain null. Healthy products are excluded. The public stock threshold setting is never used here.

## Recorded notifications

`GET /api/inventory/alerts/notifications` requires the same UC29 permission. Parameters: `page` (same positive range), `status` (empty, `OPEN`, `RESOLVED`, `INVALIDATED`). Unknown/repeated parameters return 400. Response: `total`, `page`, `pageSize:20`, `entries`, sorted by notification ID descending. Each entry has ID, title, SKU/name, available/minimum/shortfall at opening, createdAt, status and closedAt. Recipient, event key, raw body and costs are excluded. GET never generates or closes notifications.

The notifications module owns persistence in the existing `notifications` table. `channel=INVENTORY` denotes a shared internal UC29 inbox, with `recipient` holding the product ID and null user_id. Access is determined by effective UC29 permission, including inherited roles. This channel is independent of the EMAIL outbox and makes no email/SMS delivery claim. Opening snapshots are retained; closing adds a timestamp and closing available quantity to the body. No acknowledged/read-per-user state is implied.

Each consistent below-minimum episode creates one OPEN row with a unique episode event key. Repeated checks during that episode preserve it. Recovery to/above minimum closes it as RESOLVED; missing/inconsistent stock invalidates it instead. A subsequent low reading starts a fresh episode. The stock row lock serializes checks from inventory writers and worker replicas. Stock updates and notification transitions share the same transaction and roll back together. No network operations occur while locked. Existing stock writers are hooked: checkout holds, UC28 issue, UC14 cancellation releases and expiry releases. Replacing expired holds during checkout evaluates the final stock state, preventing a transient recovery from creating a duplicate episode.

Set `INVENTORY_ALERT_WORKER_ENABLED=true` in the intended runtime environment to enable periodic checks. Default is false, including test servers. It scans product IDs in batches of at most 100, using a short transaction per SKU, a 3-second lock timeout, a 1-second delay between full batches and a 60-second delay after completing a pass. Failures leave the cursor at the last committed SKU and retry in the next cycle. Shutdown cancels the timer and awaits in-flight work. Restarting from the beginning is safe because OPEN episodes deduplicate under stock locks. Future inventory writers must invoke the same notification service or rely on a configured periodic scan. This is polling, not a database trigger, and cannot detect an entire low/recovery episode caused by external SQL between scans.

## Remaining scope

UC29 now links a low-stock SKU hint into UC31 draft creation/submission, followed by the protected UC50/UC58 budget decision paths. Complete WF03 acceptance remains pending. Worker activation in a deployment must be configured for that environment; no production runtime was activated. The UI shows snapshots separately from live stock. No automatic PO/proposal is created. UC29 remains IN_PROGRESS.

The baseline constraints already prevent negative inventory. This change neither alters the 57-table schema nor bypasses constraints.
