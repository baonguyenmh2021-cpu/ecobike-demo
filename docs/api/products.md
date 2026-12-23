# Public product catalog (UC04/UC05, partial)

All endpoints are read only, public, and backed by PostgreSQL. Only products with `status='ACTIVE'` appear. The baseline `v_public_catalog` view and `ecobike_catalog_page` function supply stock tiers, filtering, order, count, and pagination.

- `GET /api/products` and `GET /api/products/search`: optional `q`, `categoryId`, `vehicleTypeId`, `brandId`, `minPrice`, `maxPrice`, `sort` (`newest`, `price_asc`, `price_desc`, `name_asc`), `page` (default 1), and `limit` (default 12, maximum 100). Returns `{items,meta}`. Filters use AND; categories include descendants. Prices filter on list price. Bad ranges, IDs, or sorting return 400; no matches return 200 with an empty list.
- `GET /api/products/:sku`: returns `{data}` with public category, brand, type, stock tier, available-to-order quantity, gallery, specifications and warranty snapshot. An inactive or unknown SKU returns 404. Physical/reserved/quarantine counts, costs and storage keys remain private.

Product detail includes active, public, in-date online promotion previews matching its SKU or all products and with remaining uses. The preview shows conditions only; it does not consume uses or promise the final discount. Approved real photography for the12 demo models is documented in [catalogue-demo.md](../testing/catalogue-demo.md); missing images still use an explicit fallback. Current cart integration is separate from complete UC04/UC05 workflow acceptance and ordinary media upload/content verification, which remain pending. Listed prices are before VAT and shipping; checkout must determine the final quote.

## Exact price and unpublished-reference compatibility

List/search items add `list_price_exact:string`; detail adds `listPriceExact:string`. The original numeric `list_price`/`listPrice` fields and other response fields remain. Exact values are formed in PostgreSQL before JSON parsing; use these strings for full decimal(18,2) display/calculation. Current storefront home/list/detail prefer them, with legacy fallbacks for older servers.

Promotion preview additionally returns `discountValueExact:string`, `minOrderExact:string|null` and `maxDiscountExact:string|null`, formed from original PostgreSQL numerics before JSON parsing. Original numeric `discountValue`, `minOrder` and `maxDiscount` remain for compatibility; they may round at large values and must not take precedence over exact strings. Explicit null means no configured minimum/cap, not zero. Frontend preserves fixed amounts, cap, minimum and percentage precision without converting exact values through JavaScript Number. Eligibility, use counts and checkout final calculation are unchanged; GET never consumes a promotion or writes financial source.

Price bounds accept nonnegative decimal text with 1–16 whole digits and at most two fractional digits. Both list/search validate format and compare integer cents before querying, so adjacent values near decimal(18,2)'s maximum are not considered equal by floating-point rounding. Inverted bounds return400, inclusive valid bounds pass unchanged to the existing numeric SQL function. Frontend uses decimal-keyboard text fields and the same exact comparison/validation; it does not rely on native number-input rounding or integer step validation. See [precision evidence](../testing/catalog-precision.md).

Image rows marked by the reserved storage_key prefix `reference:` remain private reference metadata. Public list primary_image_url becomes NULL for a reference-only primary; public detail excludes those rows from images. Other image metadata projects as before. This is a read-only projection, not row deletion, upload/content verification or a schema/function migration. Missing-image states remain explicit; private warehouse/Owner package evidence is retained.

## Public available-to-order quantity (user decision,23 December2026)

The user explicitly approved displaying exact **orderable** quantities to customers. This additive API change supersedes the former blanket prohibition above; it does not expose internal inventory/report records.

| Response | Additive field | Type |
| --- | --- | --- |
| List/search item | `available_quantity` | nonnegative integer or `null` |
| Detail `data` | `availableQuantity` | nonnegative integer or `null` |

Both use the existing `v_inventory.available_quantity = quantity_on_hand − reserved_quantity − quarantine_quantity`. Missing inventory or an invalid negative result remains `null`/UNKNOWN, never fabricated as zero. Existing `stock_status`/`stockStatus` and purchase eligibility still come from the baseline view and configured `PUBLIC_LOW_STOCK_THRESHOLD`. No threshold, view, function, schema or inventory is changed.

Pagination/count, stock tier and available quantity are read in the same SQL statement/snapshot for each response. All three endpoints return `Cache-Control: no-store`. Guest and signed-in reads have identical public stock data. Internal physical/reserved/quarantine quantities, costs, storage keys and serial identifiers remain excluded. GET does not release reservations or repair inventory; held quantities remain deducted until the authorized domain workflow releases them.

Home/list/detail display `Còn 8 chiếc`, `Sắp hết — còn 2 chiếc`, `Hết hàng · 0 chiếc`, or `Đang cập nhật số lượng`. Accessories use `sản phẩm`. Older servers omitting the additive field retain the existing status-only fallback during rollout. Detail explains that stock is revalidated when placing an order; the displayed number is a snapshot, not a reservation. Existing checkout/stock locking and cart session boundaries are unchanged. Test evidence and remaining acceptance are in [catalog-stock.md](../testing/catalog-stock.md).
