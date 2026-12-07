import { ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

export interface ActivatedWarrantySummary {
  id: string;
  orderItemId: string;
  vehicleUnitId: string;
  policyVersion: string;
  startDate: string;
  endDate: string;
  batteryWarrantyEnd: string | null;
  motorWarrantyEnd: string | null;
}

@Injectable()
export class WarrantyActivationService {
  /**
   * Activates `warranties` records on customer delivery or POS completion strictly
   * using each `order_items.policy_version` snapshot. Legacy items with `NULL`
   * `policy_version` and non-serialized accessories are left untouched.
   */
  async activateOrderWarrantiesOnClient(
    client: PoolClient,
    orderId: string,
    activatedAt: Date | string,
    actorUserId: string | null,
  ): Promise<ActivatedWarrantySummary[]> {
    const items = (
      await client.query<{
        id: string;
        vehicle_unit_id: string | null;
        policy_version: string | null;
        customer_id: string | null;
      }>(
        `SELECT oi.id::text AS id,
                oi.vehicle_unit_id::text AS vehicle_unit_id,
                oi.policy_version,
                o.customer_id::text AS customer_id
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.order_id = $1
         ORDER BY oi.id ASC
         FOR UPDATE OF oi`,
        [orderId],
      )
    ).rows;

    const activatedIso =
      activatedAt instanceof Date ? activatedAt.toISOString() : String(activatedAt);
    const created: ActivatedWarrantySummary[] = [];

    for (const item of items) {
      if (!item.vehicle_unit_id || !item.policy_version) {
        continue;
      }

      const existing = await client.query<{ id: string }>(
        `SELECT id::text AS id
         FROM warranties
         WHERE order_item_id = $1 AND vehicle_unit_id = $2
         LIMIT 1`,
        [item.id, item.vehicle_unit_id],
      );
      if (existing.rowCount) {
        continue;
      }

      const policy = (
        await client.query<{
          vehicle_months: number;
          battery_months: number | null;
          motor_months: number | null;
        }>(
          `SELECT vehicle_months, battery_months, motor_months
           FROM warranty_policies
           WHERE version_code = $1
           FOR SHARE`,
          [item.policy_version],
        )
      ).rows[0];

      if (!policy) {
        throw new ConflictException(
          `Chính sách bảo hành ${item.policy_version} của dòng hàng không còn tồn tại.`,
        );
      }

      const inserted = (
        await client.query<ActivatedWarrantySummary>(
          `WITH anchor AS (
             SELECT ($4::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS d
           )
           INSERT INTO warranties(
             vehicle_unit_id, order_item_id, customer_id, policy_version,
             start_date, end_date, battery_warranty_end, motor_warranty_end, status
           )
           SELECT $1::bigint,
                  $2::bigint,
                  $3::bigint,
                  $5::varchar(40),
                  anchor.d,
                  (anchor.d + make_interval(months => $6::int))::date,
                  CASE
                    WHEN $7::int IS NULL THEN NULL
                    ELSE (anchor.d + make_interval(months => $7::int))::date
                  END,
                  CASE
                    WHEN $8::int IS NULL THEN NULL
                    ELSE (anchor.d + make_interval(months => $8::int))::date
                  END,
                  'ACTIVE'
           FROM anchor
           RETURNING id::text AS id,
                     order_item_id::text AS "orderItemId",
                     vehicle_unit_id::text AS "vehicleUnitId",
                     policy_version AS "policyVersion",
                     start_date::text AS "startDate",
                     end_date::text AS "endDate",
                     battery_warranty_end::text AS "batteryWarrantyEnd",
                     motor_warranty_end::text AS "motorWarrantyEnd"`,
          [
            item.vehicle_unit_id,
            item.id,
            item.customer_id,
            activatedIso,
            item.policy_version,
            policy.vehicle_months,
            policy.battery_months,
            policy.motor_months,
          ],
        )
      ).rows[0];

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'WARRANTY_ACTIVATED', 'warranties', $2, $3::jsonb)`,
        [actorUserId, inserted.id, JSON.stringify({ orderId, ...inserted })],
      );

      created.push(inserted);
    }

    return created;
  }
}
