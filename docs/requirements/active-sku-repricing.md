# UC26 → UC55 ACTIVE-SKU repricing

Warehouse/UC26 may propose a future price for an existing ACTIVE SKU; Owner/UC55 independently decides it. A proposal is not permission for warehouse to set prices, change warranty terms/specifications, deactivate the SKU or rewrite an order. No role/schema/seed change is introduced.

The SKU remains ACTIVE during submission, approval and rejection. Submission/decision advance source version under its row lock but retain current list price and warranty/default fields. Existing carts may still obtain an unchanged quote while the old price remains effective. Once due application succeeds, only products.list_price and version change. Product status, technical/spec/image data, warranty version/months and electric motor defaults remain unchanged.

Use PRODUCT_PRICE_CHANGE requests, UC55/OWNER authority and a frozen PRICE_ONLY package with source snapshot, exact proposed price, timezone-qualified future timestamp and existing policy snapshot or explicit NULL. The original immutable UC26 SUBMIT_PRICE_CHANGE audit proves requester, source, amount/date and request identity. Owner cannot be the requester. Existing activation requests and their behavior remain supported separately.

The proposed price is positive, within existing numeric precision and different from the current price. A current version is required. Reject overlapping in-flight product requests and any unapplied scheduled history, including an already APPROVED request. This is not a cancellation/replacement mechanism for an approved schedule. Rejection creates no history, keeps sales open and allows a new request using the new source version; old final decisions remain immutable.

Approval schedules old/new/effective/Owner/request history, retaining the old selling price until at/after the effective instant. The existing opt-in worker and Owner due-action lock product → request → history and revalidate source/version/submission/decision/policy proofs. One PRODUCT_PRICE_CHANGE_APPLIED audit commits with price/version and applied_at; rollback covers every nested write. No early/force application or cleanup of immutable history is allowed.

Image review is still mandatory for new-SKU activation. A price-only proposal does not change or reapprove media and does not require a new matching-image declaration. Existing media and current policy context remain visible for review. A legacy ACTIVE SKU with NULL warranty_policy_version may be repriced without inventing a policy or changing its legacy component defaults. No policy authoring or customer warranty registration is implied.

Checkout now snapshots the locked product's current warranty_policy_version in each newly created order item. The opaque quoteHash also binds policy versions; a price or policy change requires a fresh quote. Quote response fields remain unchanged. Old order/item rows and old NULL snapshots are never backfilled. Checkout and due pricing serialize on the product lock: the old quote either commits before repricing at its reviewed price or refuses afterward without a new order/hold. A new quote uses the effective current price.

Scope still pending: standalone/ACTIVE warranty-only changes, broader changed-source/approved-schedule recovery, real image storage/content acceptance, remaining units/components/accessibility and complete UC11/UC26/UC55/WF06 acceptance. Do not mark VERIFIED from the implemented slice alone.

Public home/list/detail now prefer additive exact string price fields, retaining legacy numeric fields for compatibility. Reference:-marked image metadata stays private until an actual publication/storage workflow exists; activation does not transform it into an uploaded image. The catalogue uses its honest missing-image state rather than fetching an unuploaded reference as a product asset. Private package evidence remains unchanged.

New warranty version proposals within activation packages are now implemented; see [policy proposal lifecycle](../requirements/warranty-policy-proposals.md) and [test evidence](../testing/warranty-policy-proposals.md). PRICE_ONLY remains unchanged and cannot author a policy.
