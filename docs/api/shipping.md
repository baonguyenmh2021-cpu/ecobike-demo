# UC32 manual shipping

All endpoints require an authenticated UC32 session. Writes additionally require session CSRF and a UUID Idempotency-Key; an active employee is checked in the transaction.

- GET `/api/shipments?page=1&status=DELIVERED`: 20 rows, newest ID first, source codes, carrier/tracking, delivery proof and failure reason. Includes active carrier choices. Invalid filters return 400.
- POST `/api/shipments`: `{ shipmentType: "OUTBOUND" | "INBOUND", sourceId, carrierId, trackingCode }`. The discriminator maps sourceId to exactly one of order_id/purchase_order_id; unknown extra source fields are rejected by validation. Creates PENDING.
- PATCH `/api/shipments/:id`: `{ expectedStatus, status, proofUrl, failureReason? }`. HTTPS proof URL is required; failure also requires a reason. No proof URL is fetched by the server.

Transitions: PENDING → HANDED_OVER → DELIVERED or FAILED; FAILED → HANDED_OVER supports an agreed retry. Expected status prevents stale writes. Reusing a key with another payload returns 409; identical-key retries return the recorded response without repeating updates or audit events. Audit events retain command payload, proof and result within the same transaction. Source records are locked before the shipment row; creation also checks active carrier, tracking reuse and existing shipments.

Inbound shipments also support HANDED_OVER → PARTIALLY_DELIVERED, additional PARTIALLY_DELIVERED events with new evidence, then DELIVERED (or FAILED followed by retry). PARTIALLY_DELIVERED is accepted as expectedStatus and as a list filter; outbound requests to enter that state return 409. Each successful command keeps its proof in the audit even after the shipment's latest proof is updated. Partial arrival does not set delivered_at, change PO received quantities, create goods receipts or increase inventory. UC27 must validate actual received quantities and QC independently.

Outbound requires a DELIVERY order in PICKED, at least one item, and issued reservations plus SALE_ISSUE movement quantities matching each line. Handoff changes the order to HANDED_OVER; successful delivery changes it to DELIVERED with delivered_at. Failure leaves the order handed over until retry/recovery. Inbound requires an approved, not-completed purchase order and must match exactly one PO source. Marking inbound delivered does not perform receipt/QC, add inventory or create debt.

Shipping does not mark payment_status PAID, write payments/cash, alter cod_collected or restore stock after failure. COD confirmation stays in the payment/reconciliation workflow. Current UI: `/management/shipments`. Quantity/QC integration, full pickup/vehicle/warranty activation, recovery/return flows and provider integration remain pending acceptance; this is not a complete UC32 or WF01/WF03 certification.
