# EcoBike interface design

Use the existing shared storefront, management and POS foundations. Implementation and acceptance differ by use case; consult the tracker before claiming a layout or workflow is complete.

The visual system uses restrained green and neutral surfaces, readable type, consistent spacing, visible focus and named form controls. Reuse existing management headers/navigation/tables and show actual loading, empty, error and success states. Business permissions, stale versions and blocked actions must remain understandable. Do not fabricate reviews, stock, financial success or provider delivery.

UC26 adds a warehouse technical draft editor and reference-image management within the management shell. Classification controls reveal applicable bicycle/electric fields. Price, effective date and warranty are explicitly proposals to Owner/UC55. Image URLs are references and are not rendered as verified uploaded files. Draft/awaiting approval states remain private.

New technical pages are lazy loaded with a visible loading fallback. Responsive fields collapse to one column; long SKU/URL text wraps. Checkbox sizing and brand accent are scoped to these pages to avoid changing unrelated flows.

See [design system](docs/ui-ux/design-system.md), [references](docs/ui-ux/design-references.md) and [observed visual QA](docs/ui-ux/visual-qa-checklist.md). Browser overflow tests alone are insufficient: inspect generated screenshots at representative phone/desktop sizes, verify keyboard controls and record remaining accessibility/state coverage honestly.
