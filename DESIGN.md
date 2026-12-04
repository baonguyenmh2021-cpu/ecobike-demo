# EcoBike interface design

Use the existing shared storefront, management and POS foundations. Implementation and acceptance differ by use case; consult the tracker before claiming a layout or workflow is complete.

The visual system uses restrained green and neutral surfaces, readable type, consistent spacing, visible focus and named form controls. Reuse existing management headers/navigation/tables and show actual loading, empty, error and success states. Business permissions, stale versions and blocked actions must remain understandable. Do not fabricate reviews, stock, financial success or provider delivery.

UC26 adds a warehouse technical draft editor and reference-image management within the management shell. Classification controls reveal applicable bicycle/electric fields. Price, effective date and warranty are explicitly proposals to Owner/UC55. Image URLs are references and are not rendered as verified uploaded files. Draft/awaiting approval states remain private.

UC55's Owner review separates proposal status, current SKU status, stored price and proposed price/effective time. It presents technical data, image references and the full existing policy before an explicit reasoned decision. Approval shows a pending schedule; the due-action stays unavailable before its time and disappears after successful application. A stale decision keeps entered text until explicit reload. Warehouse ACTIVE-SKU forms propose price/date/reason only; Owner PRICE_ONLY review clearly retains sales and current warranty, handles an explicit NULL policy, and does not request new image approval. Lists label activation versus repricing. New policy authoring remains pending.

New technical pages are lazy loaded with a visible loading fallback. Responsive fields collapse to one column; long SKU/URL text wraps. Checkbox sizing and brand accent are scoped to these pages to avoid changing unrelated flows.

Public product prices prefer exact decimal strings and scale/wrap within cards/detail columns at the schema's maximum value. Reference-only images use the honest missing-image state; they are not fetched as if uploaded. No replacement product photo or certification is fabricated. Numeric legacy fields remain available for old clients.

See [design system](docs/ui-ux/design-system.md), [references](docs/ui-ux/design-references.md) and [observed visual QA](docs/ui-ux/visual-qa-checklist.md). Browser overflow tests alone are insufficient: inspect generated screenshots at representative phone/desktop sizes, verify keyboard controls and record remaining accessibility/state coverage honestly.

New warranty versions are proposed in the existing warehouse activation form, with explicit existing/new source selection, labelled month/terms/maintenance fields and unpublished status. Owner review distinguishes proposed, approved and rejected policy versions. Terms remain escaped multiline text; no customer warranty or retroactive application is implied.

ACTIVE warranty changes have a separate warehouse section and explicit Owner title/schedule. Frozen unchanged price is labelled as retained, and applied policy is distinct from proposed policy. No image-review checkbox is required for unchanged media. Shared version/month/terms fields support existing/new policies with retained input on conflict.

UC55 recovery reuses the management proposal page. Blocked SUBMITTED requests show current source/request versions, readable expiry/source/proof diagnostics, a reason field and independent rejection action. Stale-write errors retain input until explicit reload. Malformed original detail retains its409 contract while safe recovery context/final summary stays usable; no forged package is rendered. Normal valid requests keep normal approval controls. Null legacy amounts display unavailable. Five viewport checks and observed screenshots are recorded in docs/testing/pricing-recovery.md; full accessibility/component acceptance remains pending.

UC30 uses the management design system with lazy list/new/detail routes, SKU search/selection, explicit snapshot review and blank actual-count inputs. Actual observed frames and discrepancies remain editable until draft save; errors retain inputs. Recapturing requires explicit recount attestation again. Aggregate totals and per-unit observations are displayed separately to prevent double counting. Snapshot, stale error and Owner-submitted states were exercised in Chrome; evidence is in docs/testing/stock-counts.md.
