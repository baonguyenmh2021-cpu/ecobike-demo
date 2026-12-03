# WF06 — UC26 product proposal segment

Status: IN_PROGRESS. The original approval workflow covers multiple independent source use cases. This document records only the observed UC26 segment and its UC55 dependency; it does not replace or complete the full workflow.

Warehouse creates a private DRAFT SKU, saves type-specific specifications, edits using expectedVersion and records image-reference metadata. Submission checks technical completeness, a primary image and explicit matching-SKU attestation, future proposed price timing and an existing approved warranty policy. Under the product lock it creates one frozen PRODUCT_ACTIVATION/UC55/OWNER request and increments the source into PENDING_APPROVAL. Immutable operation audit commits with both records.

PostgreSQL tests exercise actor/CSRF/field validation, duplicate SKU, stale editing, concurrent retry/submission and audit rollback. Chrome exercises actual authoring/editing/image references/submission/reload, with unchanged applied price/warranty and public catalog exclusion. Error recovery keeps entered fields until an explicit reload. See [UC26 tests](../testing/product-drafts.md).

UC55 now adds independent Owner decisions with explicit image review, source/version/submission-proof checks and immutable final audit. Rejection returns the SKU to DRAFT for correction and a new request, retaining the original final request. Approval appends a pending old/new/effective/Owner/approval history, keeps the source private and increments its version. At/after due time, the opt-in worker or Owner due-action revalidates and atomically assigns product price/policy, activates the SKU and records one applied audit. PostgreSQL tests cover actual scheduled/racing/rollback application; Chrome covers the real Owner decision/wait/due-action/reload/publication and rejection/resubmission path. The browser does not claim an external sample image was genuinely reviewed.

ACTIVE-SKU PRICE_ONLY continuation now keeps sales open through warehouse proposal/Owner decision, applies only a due price/version and preserves existing warranties/defaults. Real checkouts before/after repricing retain their own price/policy snapshots; stale quotes refuse and new quotes use the new price. Checkout and pricing serialize on the SKU lock. Rejection keeps ACTIVE and allows a new request without rewriting the final rejected record. See docs/testing/repricing.md.

Pending continuation: new warranty policy authoring, broader changed-source recovery, actual media/content verification, component/accessibility and complete workflow acceptance. No existing order/customer warranty rows are rewritten; new checkout policy snapshots are not backfilled into older NULL items.

The stored request is not an Owner decision, a price update, a warranty activation or permission for Manager to approve the package. No workflow is VERIFIED from this segment alone. Other source approval paths and all16-workflow acceptance remain in overall project scope.
