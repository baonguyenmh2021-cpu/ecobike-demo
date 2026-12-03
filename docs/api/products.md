# Public product catalog (UC04/UC05, partial)

All endpoints are read only, public, and backed by PostgreSQL. Only products with `status='ACTIVE'` appear. The baseline `v_public_catalog` view and `ecobike_catalog_page` function supply stock tiers, filtering, order, count, and pagination.

- `GET /api/products` and `GET /api/products/search`: optional `q`, `categoryId`, `vehicleTypeId`, `brandId`, `minPrice`, `maxPrice`, `sort` (`newest`, `price_asc`, `price_desc`, `name_asc`), `page` (default 1), and `limit` (default 12, maximum 100). Returns `{items,meta}`. Filters use AND; categories include descendants. Prices filter on list price. Bad ranges, IDs, or sorting return 400; no matches return 200 with an empty list.
- `GET /api/products/:sku`: returns `{data}` with public category, brand, type, stock tier, gallery, specifications and warranty snapshot. An inactive or unknown SKU returns 404. No exact inventory quantity, cost, or storage key is exposed.

Product detail includes active, public, in-date online promotion previews matching its SKU or all products and with remaining uses. The preview shows conditions only; it does not consume uses or promise the final discount. Image URLs from the demo seed are examples and may fail to load; the storefront shows a fallback. Real product imagery, cart integration, full visual acceptance and complete UC04/UC05 workflows are still pending. Listed prices are before VAT and shipping; checkout must determine the final quote.

## Exact price and unpublished-reference compatibility

List/search items add `list_price_exact:string`; detail adds `listPriceExact:string`. The original numeric `list_price`/`listPrice` fields and other response fields remain. Exact values are formed in PostgreSQL before JSON parsing; use these strings for full decimal(18,2) display/calculation. Current storefront home/list/detail prefer them, with legacy fallbacks for older servers. Promotion preview numeric fields retain their existing contract and require separate large-value acceptance.

Image rows marked by the reserved storage_key prefix `reference:` remain private reference metadata. Public list primary_image_url becomes NULL for a reference-only primary; public detail excludes those rows from images. Other image metadata projects as before. This is a read-only projection, not row deletion, upload/content verification or a schema/function migration. Missing-image states remain explicit; private warehouse/Owner package evidence is retained.
