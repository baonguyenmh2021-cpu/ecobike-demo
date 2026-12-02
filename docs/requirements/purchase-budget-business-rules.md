# UC50/UC58 — monthly purchase budget decision

Approved by the user on 3 December 2026. This supplements the recovered UC50/UC58 requirements; the baseline 57 tables and unrelated rules remain unchanged.

| Rule | Required behavior |
| --- | --- |
| BR-POB-01 Period | Calendar month in `Asia/Ho_Chi_Minh`, attributed by `purchase_orders.approved_at`. Database transaction time supplies approved_at; frontend dates never choose the commitment period. |
| BR-POB-02 Configuration | Existing `system_settings`, key `PO_MONTHLY_BUDGET:YYYY-MM`. No new table. Development illustration: explicitly configure 300,000,000 VND for each intended month; no service default or automatic month provisioning. Zero is a valid closed spending envelope; missing, negative or malformed values cannot fund approvals. |
| BR-POB-03 Authority | Preserve seeded `MANAGER_PO_LIMIT=50000000`. UC50 covers totals <= the configured authority limit; UC58 covers totals > it. Authority limit and monthly budget are separate. Owner cannot bypass budget. Budget configuration is the Owner UC58 extension, not the Admin account-lock UC62 use case. |
| BR-POB-04 Value | Recalculate SUM(quantity_ordered × unit_cost) with exact cents and compare to PO total and requested amount. Check stored version and submitted snapshots; no client-supplied total determines approval. |
| BR-POB-05 Committed | Sum PO total for APPROVED, SENT, PARTIALLY_RECEIVED, RECEIVED, CLOSED within the approved_at month. DRAFT, SUBMITTED, REJECTED and validly CANCELED POs are excluded. Receipt or payment does not debit a second time. |
| BR-POB-06 Decision | Approve only when PO <= allocated minus committed and authority/version/status/expiry/independent actor checks pass. Both the creator and submitter are barred from deciding their own PO. Explicit rejection requires a reason and does not reserve funds. Budget failure leaves SUBMITTED unchanged; it never auto-rejects. |
| BR-POB-07 Serialization | Use the same PoolClient in READ COMMITTED. Lock the PO, then request; before approval lock that month's system_settings row FOR UPDATE and recompute committed money. Configuration and release lock the same monthly row. No persisted balance counter and no double debit. |
| BR-POB-08 Configuration changes | Cannot reduce below committed total. Require expected prior allocation, active authorized employee, CSRF, reason, UUID idempotency and audit. A per-period advisory lock serializes inserting a missing setting; existing settings are still locked FOR UPDATE. |
| BR-POB-09 Release | Whole commitment only, after valid cancellation with no receipt, payment or remaining financial obligation. The implemented conservative path accepts APPROVED, not yet sent, with no received quantity, receipt, debt, cash, stock movement or active shipment associated. SENT cancellation needs a future supplier-cancellation workflow; PARTIALLY_RECEIVED is never canceled by this path. Keep final approval and audit immutable, preserve approved_at, and change PO status/version atomically under the budget lock. |
| BR-POB-10 Evidence | Audit decisions and configuration; matching retries replay once, changed payload conflicts. Verify concurrent Manager/Owner approvals, concurrent budget changes, rollback, Vietnam boundaries, source invariants and real UI. No VERIFIED status without complete UC/workflow acceptance. |

UI shows month, allocation, committed, remaining, PO value, projected remaining, utilization and projected utilization. Money is exact; displayed percentages truncate to two decimal places and are informational. Zero allocation gives no positive-budget percentage. A finalized request projects no additional commitment because its approved PO is already included.

Development database `ecobike_db` was not changed. Tests explicitly configure only `ecobike_test_codex_*` databases through the audited API; no original schema or seed was modified.
