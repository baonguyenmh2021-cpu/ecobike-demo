# UC26 → UC55 product activation package

User decision, 4 December 2026: **Owner decides the entire technical, price and warranty package through UC55.** Warehouse may save a DRAFT and submit a proposal; it cannot activate a SKU, set effective prices, stop selling or apply warranty terms. This replaces the ambiguous Manager/Owner routing for this package only. Existing purchase approval authorities are unchanged.

UC26 currently creates/edits private technical drafts and submits a frozen PRODUCT_ACTIVATION request, authority OWNER, approvalUseCase UC55. Products move DRAFT → PENDING_APPROVAL with one version increment. Submission does not constitute approval. No price history, stock, procurement, sales, payment or warranty activation is posted.

The package snapshots the current technical version, classification, specifications, image references and warehouse attestation, proposed positive price, future timezone-qualified effective timestamp and an existing approved warranty policy/version. The policy must be effective no later than the proposed activation. The warehouse selects a proposal only; products.list_price and warranty fields remain unchanged. A new policy authoring/approval flow belongs to UC55 and is not simulated here.

Drafts may be incomplete. Submission requires category/type consistency, description, color, a primary image reference and all technical fields for the applicable type: bicycle fields for BICYCLE; electric fields for E_MOTORBIKE; both for E_BICYCLE. ACCESSORY has no vehicle specs. Explicit false for requiresPlate is valid. Provided dimensions/electric quantities must be positive. Unsupported type codes refuse rather than guessing by display name.

Images in this slice are HTTPS reference metadata, not file uploads. Warehouse must explicitly attest they match the SKU; the system has not downloaded or verified their content, ownership, size or dimensions. Owner must review actual evidence before acceptance. Actual storage/upload, content validation and complete media acceptance remain pending.

Write operations require UC26, active employee, session, CSRF and UUID retry key. Product row locks, expectedVersion, a single client/READ COMMITTED transaction and atomic immutable audit protect edits/submission. Successful same-actor/body/key replay returns the original result; changed payload/actor conflicts. A failed transaction leaves no consumed key or partial proposal. Pending drafts cannot be edited through UC26. Referenced drafts with stock, units, purchase/sales lines or active proposals refuse technical editing.

Specifications owns its writes and preserves motor warranty fields when editing electric data. Warehouse cannot remove an electrical record containing an existing motor warranty through technical classification changes. There is no product deletion or ACTIVE/INACTIVE mutation endpoint in this slice.

The UC55 new-SKU slice now independently decides the original frozen package, rejects back to a revisable draft, appends a future history on approval and applies at/after due time with source/version/proof/policy revalidation under the SKU lock. An opt-in worker and the protected Owner due-action share the same transaction path. See docs/api/pricing.md and docs/architecture/pricing-worker.md. Submission itself still does not constitute a decision or activation.

Remaining UC55 acceptance: ACTIVE-SKU repricing and its historical-order regression, new warranty policy authoring/versioning, broader changed-source/rejection recovery, actual media/content verification, remaining unit/component/accessibility and full WF06 acceptance. No customer warranty registration is created by applying the SKU's policy fields.
