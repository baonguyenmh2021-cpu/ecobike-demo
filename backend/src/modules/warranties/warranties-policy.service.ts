import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

export function parsePositiveBigint(value: string, label: string): string {
  const trimmed = value.trim();
  if (!/^[1-9]\d{0,18}$/.test(trimmed) || BigInt(trimmed) > 9223372036854775807n) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return trimmed;
}

export function parseUuidKey(key: string | undefined, scope: string): string {
  if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
    throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  }
  return `${scope}:${key.toLowerCase()}`;
}

export interface LockedWarrantyRequestRow {
  id: string;
  code: string;
  warranty_id: string | null;
  vehicle_unit_id: string;
  customer_id: string | null;
  status: string;
  eligibility_status: string | null;
  eligibility_reason: string | null;
  examined_by: string | null;
  approval_id: string | null;
  description: string;
  evidence_url: string | null;
  received_at: Date | null;
}

export interface WarrantyCoverageRow {
  id: string;
  vehicle_unit_id: string;
  order_item_id: string;
  customer_id: string | null;
  policy_version: string;
  start_date: string;
  end_date: string;
  battery_warranty_end: string | null;
  motor_warranty_end: string | null;
  status: string;
  vehicle_months: number;
  battery_months: number | null;
  motor_months: number | null;
  terms: string;
  maintenance_schedule: string | null;
}

@Injectable()
export class WarrantiesPolicyService {
  async resolveActiveEmployee(client: PoolClient, userId: string, lock = false): Promise<string> {
    const row = (
      await client.query<{ id: string }>(
        `SELECT id::text AS id
         FROM employees
         WHERE user_id = $1 AND status = 'ACTIVE'
         ${lock ? 'FOR SHARE' : ''}`,
        [userId],
      )
    ).rows[0];
    if (!row) {
      throw new ForbiddenException('Nhân viên xử lý chưa có hồ sơ đang hoạt động.');
    }
    return row.id;
  }

  async lockWarrantyClaimTree(
    client: PoolClient,
    warrantyRequestId: string,
    lock = true,
  ): Promise<{
    request: LockedWarrantyRequestRow;
    warranty: WarrantyCoverageRow | null;
    unit: { id: string; product_id: string; frame_number: string; sku: string; name: string; status: string };
  }> {
    const reqRow = (
      await client.query<LockedWarrantyRequestRow>(
        `SELECT id::text AS id,
                code,
                warranty_id::text AS warranty_id,
                vehicle_unit_id::text AS vehicle_unit_id,
                customer_id::text AS customer_id,
                status,
                eligibility_status,
                eligibility_reason,
                examined_by::text AS examined_by,
                approval_id::text AS approval_id,
                description,
                evidence_url,
                received_at
         FROM warranty_requests
         WHERE id = $1
         ${lock ? 'FOR UPDATE' : ''}`,
        [warrantyRequestId],
      )
    ).rows[0];
    if (!reqRow) {
      throw new NotFoundException('Không tìm thấy yêu cầu bảo hành.');
    }

    const unitRow = (
      await client.query<{
        id: string;
        product_id: string;
        frame_number: string;
        sku: string;
        name: string;
        status: string;
      }>(
        `SELECT vu.id::text AS id,
                vu.product_id::text AS product_id,
                vu.frame_number,
                p.sku,
                p.name,
                vu.status
         FROM vehicle_units vu
         JOIN products p ON p.id = vu.product_id
         WHERE vu.id = $1
         ${lock ? 'FOR SHARE OF vu, p' : ''}`,
        [reqRow.vehicle_unit_id],
      )
    ).rows[0];

    let warranty: WarrantyCoverageRow | null = null;
    if (reqRow.warranty_id) {
      warranty =
        (
          await client.query<WarrantyCoverageRow>(
            `SELECT w.id::text AS id,
                    w.vehicle_unit_id::text AS vehicle_unit_id,
                    w.order_item_id::text AS order_item_id,
                    w.customer_id::text AS customer_id,
                    w.policy_version,
                    w.start_date::text AS start_date,
                    w.end_date::text AS end_date,
                    w.battery_warranty_end::text AS battery_warranty_end,
                    w.motor_warranty_end::text AS motor_warranty_end,
                    w.status,
                    wp.vehicle_months,
                    wp.battery_months,
                    wp.motor_months,
                    wp.terms,
                    wp.maintenance_schedule
             FROM warranties w
             JOIN warranty_policies wp ON wp.version_code = w.policy_version
             WHERE w.id = $1
             ${lock ? 'FOR SHARE OF w, wp' : ''}`,
            [reqRow.warranty_id],
          )
        ).rows[0] ?? null;
    }

    return { request: reqRow, warranty, unit: unitRow };
  }

  async evaluateCoverageOnDate(
    client: PoolClient,
    warranty: WarrantyCoverageRow | null,
    referenceAt: Date | null,
    componentScope: 'VEHICLE' | 'BATTERY' | 'MOTOR' | 'OTHER',
  ): Promise<{
    hasPolicy: boolean;
    statusActive: boolean;
    withinTerm: boolean;
    coverageEndDate: string | null;
    checkDate: string;
  }> {
    const checkDate = (
      await client.query<{ d: string }>(
        `SELECT ($1::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS d`,
        [(referenceAt ?? new Date()).toISOString()],
      )
    ).rows[0].d;

    if (!warranty) {
      return {
        hasPolicy: false,
        statusActive: false,
        withinTerm: false,
        coverageEndDate: null,
        checkDate,
      };
    }

    const statusActive = warranty.status === 'ACTIVE';
    if (componentScope === 'OTHER') {
      return {
        hasPolicy: true,
        statusActive,
        withinTerm: false,
        coverageEndDate: warranty.end_date,
        checkDate,
      };
    }

    let coverageEndDate: string | null = warranty.end_date;
    if (componentScope === 'BATTERY') {
      coverageEndDate = warranty.battery_warranty_end;
    } else if (componentScope === 'MOTOR') {
      coverageEndDate = warranty.motor_warranty_end;
    }

    const withinTerm =
      statusActive && coverageEndDate !== null && checkDate <= coverageEndDate;

    return {
      hasPolicy: true,
      statusActive,
      withinTerm,
      coverageEndDate,
      checkDate,
    };
  }
}
