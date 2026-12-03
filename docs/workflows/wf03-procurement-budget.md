# WF03 purchase flow — budget checkpoint, 3 December 2026

Source flow: UC29 → UC31 → UC50/UC58 → UC32 INBOUND → UC27 QC → UC28/UC53, with debt/cash coordination according to confirmed source documents.

1. UC29 calculates live available quantities and shows internal low-stock alerts. Its action opens UC31 with a SKU search hint; no automatic PO/quantity/supplier.
2. UC31 saves a DRAFT with exact unit costs/line total. Submit snapshots the supplier, lines, value, version and authority limit into one request and changes PO to SUBMITTED.
3. Owner explicitly configures `PO_MONTHLY_BUDGET:YYYY-MM` for the intended Vietnam calendar month. The development illustration is 300,000,000 VND/month; no missing month is populated automatically.
4. Manager UC50 handles <= MANAGER_PO_LIMIT; Owner UC58 handles > limit. Both require an independent approver and consistent version/source amount. Under READ COMMITTED, lock PO/request, then monthly setting FOR UPDATE, recompute committed amounts and verify sufficient remaining funds. Approve changes request+PO and commits the whole PO to its approved_at month; reject records a reason without commitment. Neither decision sends to the supplier.
5. UC31 now records operator-supplied manual transmission evidence after validating the frozen approved source/decision/budget period, then changes APPROVED to SENT without another budget debit. It does not send or verify external messages. Its link prepares the UC32 inbound source form; carrier/tracking remain explicit. UC32 tracks inbound transport for an eligible approved/sent/partially received PO under its existing contract. A preexisting tracking record does not substitute for formal send evidence or receipt/QC. Transport arrival remains separate from receipt/QC and never debits budget again.
6. Receipt/QC and subsequent stock/debt processing remain pending for full WF03 acceptance. All committed statuses APPROVED/SENT/PARTIALLY_RECEIVED/RECEIVED/CLOSED count once by the same source total, not by payment or receipt events.
7. The implemented UC31 cancellation path releases the entire commitment only for an APPROVED, not-yet-sent PO with zero receipt/financial/shipment obligations. It locks the original approved_at month's budget and changes PO to CANCELED; approved_at, immutable approval and audit history remain. Sent/partial cancellation cannot use this shortcut.

Observed browser segments: explicit monthly allocation → UC31 submission → Manager approval → Owner underfunding refusal → safe warehouse cancellation; and insufficient budget blocking Owner approval → explicit rejection → audited allocation → Owner approval → safe cancellation. PostgreSQL also tests Manager/Owner competing for one budget, configuration competing with approval, replay/payload conflicts, rollback and Vietnam month boundaries.

Observed follow-up segment: actual draft/submit/budget approval → manual send evidence (including invalid-time recovery) → persisted SENT proof → inbound carrier/tracking → handoff → partial arrival. PO stays SENT; no stock, receipt, debt or cash is posted and the original commitment is counted once.

This is partial WF03 evidence, not complete workflow acceptance. Do not mark the workflow or UCs VERIFIED until external delivery integration where required, inbound receipt/QC and downstream obligations are tested end to end.
