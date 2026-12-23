# EcoBike design system (working version)

## Foundations

- Storefront uses deep green `#173d32`, light green `#dbe5d4`, paper `#f6f7f2`, white and muted gold `#e8c88c`. Red is reserved for errors. Avoid neon gradients and glass effects.
- Typography uses `Be Vietnam Pro` when available, then `Segoe UI` and sans-serif. Display headings use a tight line height; form labels remain readable at small viewports.
- Spacing follows a small set of repeated values: 12, 18, 24, 36, 54 and 76px. Controls use a small radius and visible border. Focus indicators are visible on links, buttons and fields.
- Product data comes from PostgreSQL. Product photos are shown only when the stored URL loads; otherwise a clearly labeled fallback appears. Per the23 December2026 user decision, home/list/detail show exact **available-to-order** quantities alongside the existing stock tier: `Còn 8 chiếc`, `Sắp hết — còn 2 chiếc`, `Hết hàng · 0 chiếc`. Accessories use `sản phẩm`. Unknown inventory is `Đang cập nhật số lượng`, never an invented zero. Keep physical/reserved/quarantine counts and costs private. Detail explains that checkout revalidates stock; see [catalogue API](../api/products.md).

## Layouts

- Storefront header is shared by home, listing and detail. On mobile both Products and Account remain visible. Search, categories and product cards link to working routes.
- POS and Management layouts are pending; they must share the same color and type scales while prioritizing dense data and task efficiency.
- Responsive review widths: 390, 768, 1024, 1440 and 1920px. Content should remain operable without horizontal scrolling.

## Interaction states

- GET screens show loading, empty and error states. Errors keep a route back or retry control.
- Buttons represent available actions only. Cart and checkout controls will be added with their backend workflow; the current product detail explains the pending purchase path.
- API authorization and business rules remain on the backend. UI visibility is not a permission check.


## Management accessibility tokens

Validated with actual Chrome/axe stock-count flows at five widths: brand subtitle/table headings use #4c6254 on light Management surfaces; section nav label uses #6e5e3d on #e9eee9. Management focus-visible uses a3px #765c30 outline with3px offset on links, buttons, inputs, selects and textareas. Keep text contrast at least4.5:1 at these small sizes; do not restore the old4.42/4.47 ratios or remove focus to match screenshots. See docs/testing/stock-count-acceptance.md for tested scope and limitations.
