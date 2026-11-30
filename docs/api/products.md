# Public product catalog (UC04/UC05, partial)

All endpoints are read only, public, and backed by PostgreSQL. Only products with `status='ACTIVE'` appear. The baseline `v_public_catalog` view and `ecobike_catalog_page` function supply stock tiers, filtering, order, count, and pagination.

- `GET /api/products` and `GET /api/products/search`: optional `q`, `categoryId`, `vehicleTypeId`, `brandId`, `minPrice`, `maxPrice`, `sort` (`newest`, `price_asc`, `price_desc`, `name_asc`), `page` (default 1), and `limit` (default 12, maximum 100). Returns `{items,meta}`. Filters use AND; categories include descendants. Prices filter on list price. Bad ranges, IDs, or sorting return 400; no matches return 200 with an empty list.
- `GET /api/products/:sku`: returns `{data}` with public category, brand, type, stock tier, gallery, specifications and warranty snapshot. An inactive or unknown SKU returns 404. No exact inventory quantity, cost, or storage key is exposed.

Image URLs from the demo seed are examples and may fail to load; the storefront shows a fallback. Promotion preview, product imagery, cart integration, full visual acceptance and complete UC04/UC05 workflows are still pending. Listed prices are before VAT and shipping; checkout must determine the final quote.
