# UC31 — manual supplier transmission evidence

`POST /api/purchase-orders/:id/supplier-send` records an operator's manual transmission and changes APPROVED to SENT. It does **not** send email, call a supplier portal, upload/download proof, verify URL contents or certify supplier receipt. The baseline supplier table has no recipient/contact endpoint. Automated provider delivery remains a separate pending integration; no external messages were sent by these tests.

Requires full session + UC31, active employee, CSRF and UUID Idempotency-Key. Body:

```json
{"expectedVersion":3,"channel":"SUPPLIER_PORTAL","reference":"PORTAL-ACK-12345","evidenceUrl":"https://evidence.example.test/purchase-order","sentAt":"2026-12-03T04:00:00.000Z"}
```

Channel: EMAIL, SUPPLIER_PORTAL, IN_PERSON. Reference is trimmed, 5–160 characters, with no control characters. Evidence URL is HTTPS, max 1000 characters, parsed/normalized, with URL user-info credentials rejected; the server never fetches it. sentAt is a strict ISO datetime with timezone, between the matched approval timestamp and the database clock. The example timestamp is illustrative; callers must supply the actual transmission time. Extra fields/invalid values return 400; Foundation's generic error envelope is retained, with local form guidance.

The operation uses the existing READ COMMITTED UC31 transaction/idempotency helper. It locks the PO, supplier and lines, requires matching expectedVersion/APPROVED/approved_at, active supplier/products and zero received quantities. The final APPROVED request must match the source version (+1 for the decision), amount and independent creator/requester/approver. Its supplier/line snapshot must be complete and financially match current source lines, even if a different quantity/unit-cost combination preserves the total. A matching immutable PURCHASE_APPROVAL_DECIDED audit with budget period is required. Legacy approval status markers without this evidence cannot be silently sent.

The original approved_at month's budget row is locked with the shared FOR UPDATE rule and must remain configured. This is a counted-status transition, not a new commitment: approved_at/total/approval are retained, and budget usage does not increase. Current stock, debt, cash, receipts and line-received quantities are unchanged. Existing receipt/inconsistent received quantities or an earlier transmission record require review. Existing UC32 tracking for an approved PO is allowed, preserving that API's prior contract; tracking itself is not a receipt or substitute for a supplier-send record.

Success 201: `{id,status:"SENT",version,transmission,budget}`. The transmission has mode MANUAL_EVIDENCE, channel/reference/URL, declared sentAt, database recordedAt, recording username, approval ID, PO code/total, original approved supplier/line content and budget period. Source names can subsequently change without rewriting the frozen approved content. The record and status change share the immutable `PROCUREMENT_OPERATION` audit transaction. Matching-key replay returns the original record/result without another write; a changed payload/key collision returns 409. Different keys competing on one source produce one success. Failure after status update rolls back status/evidence/audit, leaving the same key retryable.

`GET /api/purchase-orders/:id` now adds nullable `transmission`, projecting only the evidence object, not operation keys/fingerprints. GET never records transmission. SENT rejects the approved-only cancellation shortcut; a genuine supplier cancellation/recovery workflow remains pending. Recording manual evidence is not atomic with an external human sending action: conflicting real-world delivery/cancellation requires reconciliation, not a fabricated resend.

UI: approved PO detail has an explicit manual-evidence form and explains the external-delivery limit. SENT detail shows persisted proof, operator/time/budget period and expandable approved content. Its inbound-tracking link supplies only form hints (`shipmentType=INBOUND`, `sourceId`); carrier/tracking are not selected and no shipment is created until submitted. The shipping API revalidates the source. Five viewport checks include a full 160-character unbroken reference.

Remaining UC31 scope: provider delivery, draft editing/cancellation, sent/partial cancellation and complete workflow acceptance. UC27 receipt/QC is still pending. No schema, original seed or baseline permission changes.
