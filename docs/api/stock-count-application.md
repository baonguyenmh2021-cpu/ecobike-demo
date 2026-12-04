# UC30 approved adjustment API

Extends the documentary `/stock-counts` and independent Owner decision contract. No schema, role grants or original endpoint is replaced. All mutations require FULL session, CSRF and UUID `Idempotency-Key`. Current active role is checked before replay. Test and acceptance evidence is in `docs/testing/stock-count-application.md`.

| Endpoint | Authority and request |
| --- | --- |
| POST `/stock-counts/surplus-proofs` | Actual WAREHOUSE_STAFF + UC30 and UC27. snapshotId, productId, surplusQty, origin RECONCILIATION/OMITTED_RECEIPT, quality ACCEPTED/PENDING/REJECTED, costSource RECEIPT/MOVEMENT/ACCOUNTANT/UNVERIFIED, sourceId when applicable, HTTPS proofUrl, reason. |
| GET `/stock-count-costs?page=1`, `/:id` | Actual ACCOUNTANT; genuine original package and count-bound confirmations. |
| POST `/stock-count-costs/:id/confirm` | ACCOUNTANT. expectedVersion, productId, exact decimal-string unitCost, HTTPS proofUrl, reason. Only current DRAFT accepted, reconciled accountant-source surplus; one immutable confirmation per product. |
| POST `/stock-count-approvals/:id/approve-and-apply` | Independent actual OWNER. expectedVersion, expectedRequestVersion, reason. SUBMITTED approval and all adjustment writes share one transaction. |
| POST `/stock-count-approvals/:id/apply` | Actual OWNER, same fields. Existing APPROVED state requires original independent decision proof and unchanged source. |
| POST `/stock-counts/:id/recovery-qc` | Actual WAREHOUSE_STAFF + UC30/UC27. unitId, expectedInventoryVersion, quality ACCEPTED/REJECTED, HTTPS proofUrl, reason. Only original found-unit transition belonging to this genuinely APPLIED count. |

Original count item input adds observed actualReservedQty/actualQuarantineQty, surplusProofId, lossProofUrl and recoveredUnits `{unitId,proofUrl,reason}`. Observed classifications are explicit in the UI. Legacy requests may retain documentary behavior but cannot apply without required evidence. Server loads genuine proof rather than accepting client cost/QC flags. Snapshot includes LOST references separately in recoverableUnits; empty references preserve legacy shape. Actual count rows retain original aggregate/per-unit evidence, including found serial system0/count1.

Owner detail adds application issues, preview, canApproveAndApply/canApply or immutable applied result. Public projection omits internal package fingerprint and movement operation keys. Warehouse detail shows original package and actual source-bound recovery QC status/version. Receipt unit list adds qcSource/recoveryCountId; recovery-pending units route to count QC and cannot be consumed by original receipt QC.

Blocked conditions include classification/protected-stock discrepancy, missing provenance/QC/cost/loss/recovery proof, omitted receipt (UC27), unmatched opening/stock ledger and stale source. Original requests are not automatically rejected. Incorrect frames are invalid input; stale/conflicting evidence returns409. New business codes are COUNT_CLASSIFICATION_REQUIRED, COUNT_PROTECTED_STOCK, COUNT_QC_REQUIRED, COUNT_COST_REQUIRED, COUNT_ORIGIN_REQUIRED, COUNT_USE_UC27, COUNT_LOSS_PROOF_REQUIRED, COUNT_RECOVERY_PROOF_REQUIRED and COUNT_LEDGER_MISMATCH.

Same-key retry returns the original result, conflicting payload refuses. A different-key retry of APPLIED validates original expected versions/proof and returns the same posted result. Zero discrepancy advances inventory version to invalidate competing snapshots but never invents zero movements. No direct financial posting, historical cost rewrite, new serial or deletion occurs.

For a new-key `approve-and-apply` retry after APPLIED, the actor and normalized reason must also equal the original immutable approval actor/reason. Changed intent or another Owner returns409 without appending a conflicting decision audit. A correct retry still returns the original frozen result; it never changes who approved, decision reason, stock or ledger.
