# Repairs, Parts Issue/Return & Progress API (UC35, UC36, UC37)

## Repair Tickets & Customer Consent (`UC35`)
- `GET /api/repairs`, `GET /api/repairs/options`, `GET /api/repairs/:id`: private read-only (`REPEATABLE READ READ ONLY`, `Cache-Control: private, no-store`) for staff holding `UC35`, `UC36`, or `UC37`.
- `POST /api/repairs` (`UC35`, CSRF + UUID `Idempotency-Key`): creates `repair_tickets` row + initial `repair_progress` log + `REPAIR_TICKET_CREATED` audit inside one transaction.
  - Warranty repairs (`isWarranty = true`) MUST link a `warranty_requests` record in `ASSESSED` status with either `eligibility_status = 'ELIGIBLE'` (UC34) or an `APPROVED` `WARRANTY_EXCEPTION` (UC57).
  - Paid repairs (`isWarranty = false`) start in `WAITING_APPROVAL` and cannot advance to `IN_PROGRESS`, `QC_DONE`, `READY`, or `DELIVERED` or consume spare parts until `approved_quote_version = quote_version` with non-null `approved_at` and `customer_approval_ref` (`ck_repair_tickets_1`).
- `POST /api/repairs/:id/quote` (`UC35`): updates quoted amount/diagnosis, increments `quote_version`, resets consent fields so stale quotes must be re-confirmed, and queues an encrypted customer email notification.
- `POST /api/repairs/:id/consent` (`UC35`): records customer confirmation (`customerApprovalRef`, optional `expectedQuoteVersion` optimistic guard).
- `PATCH /api/repairs/:id/status` (`UC35`): enforces sequential progression `WAITING_APPROVAL -> IN_PROGRESS -> QC_DONE -> READY -> DELIVERED`, appends a `repair_progress` entry, and notifies customer on `READY`.

## Parts Issue & Return (`UC36`)
- `POST /api/repairs/:id/parts` (`UC36`, CSRF + UUID `Idempotency-Key`): locks `repair_tickets` (`FOR UPDATE`), then `products` (`FOR SHARE`) and `inventories` (`FOR UPDATE`) via `InventoryRepairService`. Restricts parts to `ACCESSORY` SKUs, validates available stock and moving-average unit cost, records negative `stock_movements` (`REPAIR_ISSUE`, `source_type = 'REPAIR'`), inserts positive `repair_parts`, updates `repair_tickets.total_cost`, and syncs low-stock notifications.
- `POST /api/repairs/:id/parts/return` (`UC36`): validates net issued quantity (`issued - returned >= returnQty`), posts positive `stock_movements` (`REPAIR_RETURN`, `source_line_id = repairPartId`), recalculates `inventories.average_unit_cost` cleanly without violating `ck_repair_parts_1 (quantity > 0)`, and reduces `repair_tickets.total_cost`.

## Append-Only Progress Timeline (`UC37`)
- `GET /api/repairs/:id/progress` & `POST /api/repairs/:id/progress` (`UC37`, CSRF + UUID `Idempotency-Key`): inserts immutable `repair_progress` records (with mandatory non-empty `note`, optional `oldComponentSerial` and `newComponentSerial`), advances status cleanly when transitioning forward, and notifies customer when reaching `READY`.
