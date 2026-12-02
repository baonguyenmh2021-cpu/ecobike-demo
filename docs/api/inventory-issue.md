# UC28 inventory issue slice

All routes require an authenticated session with `UC28`. Mutations also require the session CSRF token in `X-CSRF-Token`.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/inventory/reservations?page=1` | Paginated reservations for confirmed or picked online orders. |
| GET | `/api/inventory/reservations/:id` | Reservation, order and product detail; `vehicleFrameNumber` when a serial is assigned. |
| GET | `/api/inventory/reservations/:id/vehicles` | Available or order-reserved serials with actual cost and no conflicting order item. |
| POST | `/api/inventory/reservations/:id/issue` | `{ "vehicleUnitId": "123" }` for a vehicle, `{}` for an accessory. Returns `changed`, `status` and `orderCode`. |

The issue transaction locks the order, order item, reservation, product and inventory row. It requires `CONFIRMED` and `HELD`, an exact held quantity, a cost snapshot, and adequate physical and reserved stock. It decrements both quantities, records one `SALE_ISSUE` stock movement under the unique operation key `order-item-issue:<id>`, snapshots COGS, and marks the reservation `ISSUED`. For a vehicle it also links one serial and marks it `ALLOCATED` to the order. The order becomes `PICKED` only after every order item has an issued reservation. A completed retry returns `changed: false` after confirming that its movement exists.

The baseline `order_items.vehicle_unit_id` holds one serial per line. A vehicle line with quantity above one is rejected until the Technical Lead approves an appropriate schema and workflow design. Repair parts and reservation release remain outside this slice.

Checkout expiry and pre-issue order cancellation already release `HELD` reservations in UC11/14. The warehouse UI deliberately has no standalone release action for a confirmed order: such an action would orphan the order's fulfillment state. Its release must be part of an approved cancellation or exception workflow.
