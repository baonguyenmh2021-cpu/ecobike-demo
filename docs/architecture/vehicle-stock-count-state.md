# Vehicle loss/recovery and BR19 trace

UC30 application uses existing varchar states, without altering the57-table baseline. Independent Owner approval and original snapshot/row/request proof precede writes. Every line must pass before any SKU changes.

| Transition | Physical / quarantine | Cost and evidence |
| --- | --- | --- |
| AVAILABLE -> LOST | Physical -1; held/quarantine unchanged | Confirmed loss HTTPS/reason, no reservation/unresolved active order, known actual_cost; negative COUNT_LOSS/STOCK_COUNT movement. |
| LOST -> QC_PENDING | Physical +1; quarantine +1 | Same unit/frame/original cost, genuine original loss movement/application audit, fresh found verification and Owner approval; COUNT_RECOVERY/STOCK_COUNT movement. |
| Recovery QC_PENDING -> AVAILABLE | Physical unchanged; quarantine -1 | Warehouse accepted count-source QC, expected inventory version, immutable audit. |
| Recovery QC_PENDING -> UNSELLABLE | Physical unchanged; quarantine unchanged | Warehouse rejected QC, preserve source/history and keep isolated. |

LOST is outside physical, reserved, quarantine and available projections. It is not DELIVERED or UNSELLABLE. Existing receipt FK, frame and actual_cost remain unchanged. RESERVED/ALLOCATED/quarantined discrepancies require their own reconciliation, never automatic cancellation/release/QC rewrite. Accessory surplus enters moving-average sellable cost only with genuine source/accepted QC; Q_old=on_hand-quarantine includes reservations. Existing completed-sale COGS remains immutable.

Dependency review: UC27 receipt QC excludes count-recovered units even when original receipt FK persists; UI links count-source QC. UC28 issue candidates already require AVAILABLE or same-order RESERVED, excluding LOST/QC_PENDING. UC14 cancellation and UC28 issue acquire order before inventory then unit locks, coordinating with sorted count inventory/unit locks. Count preparation checks physical quantities against opening/movement ledger; unmatched legacy stock must be reconciled, never backfilled automatically.

WF10 extends author -> evidence -> optional accountant cost -> submit -> independent Owner approve/apply -> optional found-unit QC. Approval-only is still APPROVED, distinct from APPLIED. All decision/stock/cost/movement/notification/audit writes share one PoolClient, with both versions and idempotency. UC44/UC59 future financial reporting must classify losses/recovery separately from sales/revenue/cash and preserve historical sale COGS. UC53 future inventory reporting must distinguish current physical quantities, LOST history and stock-count movements. Those report APIs/screens/acceptance remain pending; this trace does not implement them.
