# Warranties & After-Sales Exceptions API (UC17, UC18, UC33, UC34, UC57)

## Activation & Policy Preservation
- Completing a POS order (`POS` checkout completion) or marking an outbound shipment `DELIVERED` invokes `WarrantyActivationService.activateOrderWarrantiesOnClient` on the same PostgreSQL `PoolClient` transaction.
- Each eligible `VEHICLE` `order_items` row with a `vehicle_unit_id` and non-null `warranty_policy_version` creates one immutable `warranties` record (`status = 'ACTIVE'`), computing `end_date`, `battery_warranty_end`, and `motor_warranty_end` from the snapshot `warranty_policies` row in `Asia/Ho_Chi_Minh`.
- Historical orders and legacy items with `warranty_policy_version IS NULL` are preserved without failing or fabricating warranty records (`ck_warranties_2`).

## Public & Customer Endpoints
- `POST /api/warranties/guest/challenge` (`{ frameNumber?, orderCode?, email }`): generic response (`{ status: 'IF_MATCHED_CODE_SENT' }`), rate-limited 6-digit OTP via encrypted `notifications`.
- `POST /api/warranties/guest/verify` (`{ frameNumber?, orderCode?, email, otp }`): sets HttpOnly `ecobike_warranty_access` cookie on match.
- `GET /api/warranties/my` (`UC18`, logged-in customer): returns customer warranties and warranty requests.
- `GET /api/warranties/lookup?frameNumber=...` & `GET /api/warranties/:id`: requires authenticated owner (`UC18`), active verified guest cookie, or staff; bare frame number without ownership proof returns `403`. Zero customer PII or internal COGS is returned.
- `POST /api/warranty-requests` (`UC17`): creates `SUBMITTED` claim (`warranty_requests`), idempotent via `Idempotency-Key` UUID, requiring customer CSRF or lookup-issued `warrantyActionToken` via `X-CSRF-Token` / `X-Warranty-Token`.

## Technician Intake & Assessment (`UC33`, `UC34`)
- `GET /api/staff/warranty-requests`, `GET /api/staff/warranty-requests/:id`, `POST /api/staff/warranty-requests` (`UC33` walk-in intake).
- `POST /api/warranty-requests/:id/receive` (`UC33`): verifies person + frame number match and condition notes, transitions `SUBMITTED -> RECEIVED`, keeping customer `vehicle_units.status = 'DELIVERED'` and store `inventories` unchanged.
- `PATCH /api/warranty-requests/:id/assessment` (`UC34`): evaluates coverage against the snapshot policy at `received_at` (`VEHICLE`, `BATTERY`, `MOTOR`, `OTHER`). Blocks marking out-of-policy/expired/unsupported items `ELIGIBLE`. Records `ASSESSED` with technical proof.
- `POST /api/warranty-requests/:id/exception`: creates a frozen `WARRANTY_EXCEPTION` entry in `approval_requests` for Owner review.

## Owner After-Sales Exception Decision (`UC57`)
- `GET /api/after-sales-exceptions` & `GET /api/after-sales-exceptions/:id` (`UC57` + concrete active `OWNER` employee + `FULL` session): lists and inspects both `WARRANTY_EXCEPTION` and `RETURN_EXCEPTION`.
- `POST /api/after-sales-exceptions/:id/decision`: enforces non-self-approval, expiry/finality (`guard_final_approval`), idempotency, and audit logging. For `RETURN_EXCEPTION`, reconciles return quarantine/approval status; for `WARRANTY_EXCEPTION`, records the financial/exception decision and cost responsibility without altering the Technician's technical finding (`eligibility_status`, `eligibility_reason`).
