# EcoBike design system (working version)

## Foundations

- Storefront uses deep green `#173d32`, light green `#dbe5d4`, paper `#f6f7f2`, white and muted gold `#e8c88c`. Red is reserved for errors. Avoid neon gradients and glass effects.
- Typography uses `Be Vietnam Pro` when available, then `Segoe UI` and sans-serif. Display headings use a tight line height; form labels remain readable at small viewports.
- Spacing follows a small set of repeated values: 12, 18, 24, 36, 54 and 76px. Controls use a small radius and visible border. Focus indicators are visible on links, buttons and fields.
- Product data comes from PostgreSQL. Product photos are shown only when the stored URL loads; otherwise a clearly labeled fallback appears. Stock is a public tier, never an exact count.

## Layouts

- Storefront header is shared by home, listing and detail. On mobile both Products and Account remain visible. Search, categories and product cards link to working routes.
- POS and Management layouts are pending; they must share the same color and type scales while prioritizing dense data and task efficiency.
- Responsive review widths: 390, 768, 1024, 1440 and 1920px. Content should remain operable without horizontal scrolling.

## Interaction states

- GET screens show loading, empty and error states. Errors keep a route back or retry control.
- Buttons represent available actions only. Cart and checkout controls will be added with their backend workflow; the current product detail explains the pending purchase path.
- API authorization and business rules remain on the backend. UI visibility is not a permission check.
