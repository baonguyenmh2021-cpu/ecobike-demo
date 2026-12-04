# UC30 application design after DEC-UC30-01/02/03

Status: implemented application segment undergoing final regression/acceptance. Independent Owner decisions remain additive. Actual gates and remaining acceptance are in docs/testing/stock-count-application.md. User decisions are canonical in docs/requirements/stock-counts-business-rules.md. No new table/constraint/foreign-key change is planned. Any subsequently necessary migration must be proposed for Technical Lead review before execution.

## Baseline compatibility

Original schema uses varchar statuses for vehicle_units/stock_counts, with no closed vehicle-status enum. Existing unit constraint requires reserved_order_id exactly for RESERVED/ALLOCATED; LOST must have NULL reservation. Movement constraints require nonzero signed_qty and nonnegative known unit_cost, plus unique operation_key. Existing immutable audit JSON can retain original count classifications, QC/origin/cost confirmation and application/recovery evidence without new columns; this needs exact actor/source/version binding, not untrusted client flags. Guarded actual test-schema inspection confirmed these constraints/types; audit_logs.after_json is JSON (use explicit casts for JSONB-only operators). No schema mutation was performed. Preserve all57 tables and original history.

## Locks and atomicity

- Count operation advisory key -> active actor/authority -> count header -> approval request -> inventory rows ascending product ID -> relevant vehicle rows ascending unit ID. Revalidate exact source/version after write locks; do not upgrade multiple shared inventory locks concurrently into UPDATE locks.
- Native table columns, not shadowing text ID aliases, determine inventory/unit lock and movement-proof order. UC28 writes lock order/reservation/item/inventory exclusively, but read-only product rows use SHARE. This retains product stability while staying compatible with ledger-FK KEY SHARE; exclusive product locks can otherwise deadlock a count holding inventory before its movement insert. A real paused-transaction regression reaches the PostgreSQL wait before releasing the count, without request retries or weaker stock locks.
- UC28 already obtains inventory in its initial joined FOR UPDATE before selecting a unit. UC14 cancellation now locks sorted inventory before units; UC28 issue locks its order before its joined reservation/inventory locks and selected unit. Review any future order/reservation writer against the same ordering; do not silently swallow/retry domain requests to hide a deadlock.
- Prepare and validate every SKU/classification/cost/frame/provenance before posting any movement. Same transaction handles decision, all inventory/unit changes, immutable movements, notifications and audit. No partial SKU application. Prefer a separate additive approve-and-apply operation while retaining explicit existing decision-only contract and actual APPROVED-not-APPLIED state.
- Successful same-key replay is frozen and never rewrites newer state; conflicting payload/actor refuses. Separate approved application must prove the original independent decision and current snapshot. APPLIED reads must verify application evidence rather than misdiagnose legitimate header advancement as invalid proof.

## Classification and shortages

- Add actual observed reserved/quarantined quantities to original immutable observations. Legacy counts without classification must not be silently assumed compatible for application; allow safe historical read/rejection and require recount where evidence is insufficient. New UI must explicitly record actual classification.
- Require actual registered held/quarantined observations to match snapshot, counted total sufficient for protected stock, and every protected serial present. ALLOCATED discrepancies/source mismatches require order/UC28 reconciliation first. Never release holds, change orders or erase quarantine/QC.
- Accessory shortage: only unprotected saleable quantity, known current stored moving-average cost for negative movement; no fallback selling price/zero. Preserve average and old order COGS snapshots.
- Missing vehicle: only eligible AVAILABLE unit without reservation/unreconciled active order, confirmed loss evidence and Owner decision. Set LOST, preserve frame/actual_cost/history, reduce physical quantity and insert one unit-specific negative STOCK_COUNT movement with actual_cost. Reject missing RESERVED/ALLOCATED/quarantined units and unknown/wrong/duplicate frames. No revenue/debt/cash.
- Verify ledger deltas and no duplicate keys. Tests need consistent opening fixtures to compare physical inventory with ledger; never backfill/delete production history to manufacture consistency.

## Surplus evidence and cost

- Unverified surplus remains recorded/physically isolated outside inventory; OMITTED_RECEIPT must redirect to UC27. Count-origin verification/QC cannot be invented by approval.
- Immutable proof must tie exact count/product/snapshot/surplus quantity to actual checker, source document/reference, reason and accepted QC. Source cost comes from matching original receipt actual_unit_cost, then valid immutable movement unit_cost, otherwise explicit accountant confirmation. Derive authoritative values on the backend, not from client cost flags.
- Accountant confirmation, if needed, can be an immutable count/product-bound proof (not a cash/debt posting). Serialize confirmation, prevent ambiguous competing costs, reject reused confirmation from another count/snapshot/quantity, and freeze the selected proof in submission. Do not mutate old CREATE/SUBMIT/request payloads after finalization; compatible proof/revision lifecycle must be explicit.
- Accepted, verified surplus adds physical saleable quantity, preserves reservations/quarantine, emits positive movements and computes moving average exactly in PostgreSQL: old valued quantity=on_hand-quarantine (including reservations); weighted numerator includes genuine surplus cost. Null old cost with positive old valued quantity or missing surplus cost/QC blocks all SKUs. Explicit proven zero cost differs from inventing zero.

## Found LOST units and QC ownership

- Snapshot/review must distinguish physical units from recoverable LOST references. Observing an unknown frame must never create a unit. Found LOST must reuse exact old ID/frame/cost, require original loss and fresh recovery verification/Owner approval, add physical and quarantine together, positive unit-cost movement and QC_PENDING.
- Recovery QC needs count-source ownership/evidence. Original goods-receipt FK/history stays intact, but UC27 receipt QC must not accidentally consume a recovery QC_PENDING unit as an original receipt pending unit. Route/source checks are needed on both API/UI and inventory owner service.
- Only accepted recovery QC releases quarantine into AVAILABLE; rejected recovery remains quarantined/UNSELLABLE. QC reclassification does not create another physical movement. Idempotency, stale version, source proof and rollback cover both results.

## State, UI and reporting trace

Review every vehicle/status query and UI selector. LOST is excluded from physical/held/quarantine/available projections and sale/issue candidates. Keep historical receipt/unit lists able to show LOST without rewriting past QC/receipt quantities. Show loss/recovery as explicit states; no fake DELIVERED/UNSELLABLE substitute for loss.

Update UC30/WF10/BR19 and vehicle state documentation; test UC27/UC28/UC14 dependencies and old sale cost immutability. UC44/UC59 future reports must separate stock losses/recoveries from revenue/cash and preserve transaction COGS; UC53 must distinguish current inventory, LOST history and STOCK_COUNT movements. These report UCs remain unstarted until their actual API/UI/tests exist; a trace document must not mark them implemented/VERIFIED.

Required evidence: wrong role/full session/self approval/CSRF, original proof, classification mismatch, reserved/quarantined/allocated frames, unknown cost/origin/QC, omitted receipt, LOST/recovery and QC source isolation, multi-SKU rollback, retry/races, audit failure and stock-ledger/physical consistency; Chrome real API/PostgreSQL/five widths and observed screenshots. No acceptance from compile/HTTP200 alone.
