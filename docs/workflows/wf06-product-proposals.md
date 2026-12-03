# WF06 — UC26 product proposal segment

Status: IN_PROGRESS. The original approval workflow covers multiple independent source use cases. This document records only the observed UC26 segment and its UC55 dependency; it does not replace or complete the full workflow.

Warehouse creates a private DRAFT SKU, saves type-specific specifications, edits using expectedVersion and records image-reference metadata. Submission checks technical completeness, a primary image and explicit matching-SKU attestation, future proposed price timing and an existing approved warranty policy. Under the product lock it creates one frozen PRODUCT_ACTIVATION/UC55/OWNER request and increments the source into PENDING_APPROVAL. Immutable operation audit commits with both records.

PostgreSQL tests exercise actor/CSRF/field validation, duplicate SKU, stale editing, concurrent retry/submission and audit rollback. Chrome exercises actual authoring/editing/image references/submission/reload, with unchanged applied price/warranty and public catalog exclusion. Error recovery keeps entered fields until an explicit reload. See [UC26 tests](../testing/product-drafts.md).

Pending continuation: Owner must independently review the frozen technical/image/price/warranty package. UC55 must refuse self-approval/stale or changed sources, record an immutable final decision, provide rejection/revision handling and schedule approved prices. A due-date operation must lock/revalidate the SKU, append immutable old/new/effective/approval history and apply activation exactly once, preserving old order and warranty snapshots. New warranty policies and actual media/content verification also need acceptance.

The stored request is not an Owner decision, a price update, a warranty activation or permission for Manager to approve the package. No workflow is VERIFIED from this segment alone. Other source approval paths and all16-workflow acceptance remain in overall project scope.
