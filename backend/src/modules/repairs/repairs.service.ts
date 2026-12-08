import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { encryptNotification } from '../auth/otp-crypto';
import { InventoryRepairService } from '../inventory/inventory-repair.service';
import {
  parsePositiveBigint,
  parseUuidKey,
  WarrantiesPolicyService,
} from '../warranties/warranties-policy.service';
import type {
  CreateRepairTicketDto,
  IssueRepairPartDto,
  QuoteRepairDto,
  RecordRepairProgressDto,
  RepairConsentDto,
  ReturnRepairPartDto,
  UpdateRepairStatusDto,
} from './repairs.dto';
import {
  RepairsPolicyService,
  type RepairTicketLockRow,
} from './repairs-policy.service';

const REPAIR_PERMISSIONS = ['UC35', 'UC36', 'UC37'];

@Injectable()
export class RepairsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly policy: RepairsPolicyService,
    private readonly warrantiesPolicy: WarrantiesPolicyService,
    private readonly inventoryRepair: InventoryRepairService,
  ) {}

  private async authorizeStaffOnClient(
    client: PoolClient,
    token: string | null,
    actor: string,
    allowedPermissions: string[],
  ): Promise<{ employeeId: string; permissions: string[] }> {
    const session = await this.sessions.requireFullSessionOnClient(client, token, actor);
    const effective = (
      await client.query<{ code: string }>(
        `WITH RECURSIVE role_tree(id) AS (
           SELECT $1::bigint
           UNION
           SELECT ri.parent_role_id
           FROM role_inheritance ri
           JOIN role_tree rt ON ri.role_id = rt.id
         )
         SELECT DISTINCT p.code
         FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
         JOIN role_tree rt ON rt.id = rp.role_id`,
        [session.role_id],
      )
    ).rows.map((r) => r.code);

    if (!allowedPermissions.some((perm) => effective.includes(perm))) {
      throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ sửa chữa này.');
    }
    const employeeId = await this.warrantiesPolicy.resolveActiveEmployee(client, actor, false);
    return { employeeId, permissions: effective };
  }

  private async lockTicketOnClient(client: PoolClient, ticketId: string): Promise<RepairTicketLockRow> {
    const row = (
      await client.query<RepairTicketLockRow>(
        `SELECT id::text AS id,
                code,
                warranty_request_id::text AS warranty_request_id,
                vehicle_unit_id::text AS vehicle_unit_id,
                customer_id::text AS customer_id,
                technician_id::text AS technician_id,
                is_warranty,
                status,
                diagnosis,
                quoted_cost::text AS quoted_cost,
                approved_at,
                total_cost::text AS total_cost,
                received_at,
                delivered_at,
                intake_note,
                customer_approval_ref,
                quote_version,
                approved_quote_version
         FROM repair_tickets
         WHERE id = $1
         FOR UPDATE`,
        [ticketId],
      )
    ).rows[0];
    if (!row) {
      throw new NotFoundException('Không tìm thấy phiếu sửa chữa.');
    }
    return row;
  }

  private async sendCustomerNotificationOnClient(
    client: PoolClient,
    customerId: string | null,
    vehicleUnitId: string,
    eventKey: string,
    title: string,
    body: string,
  ) {
    let recipient: string | null = null;
    if (customerId) {
      const cust = (
        await client.query<{ email: string | null }>(
          `SELECT COALESCE(c.email, u.email) AS email
           FROM customers c
           LEFT JOIN users u ON u.id = c.user_id
           WHERE c.id = $1`,
          [customerId],
        )
      ).rows[0];
      recipient = cust?.email ?? null;
    }
    if (!recipient) {
      const ord = (
        await client.query<{ email: string | null }>(
          `SELECT COALESCE(o.receiver_email, c.email, u.email) AS email
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           LEFT JOIN customers c ON c.id = o.customer_id
           LEFT JOIN users u ON u.id = c.user_id
           WHERE oi.vehicle_unit_id = $1 AND o.status NOT IN ('DRAFT', 'CANCELED')
           ORDER BY o.id DESC
           LIMIT 1`,
          [vehicleUnitId],
        )
      ).rows[0];
      recipient = ord?.email ?? null;
    }
    if (!recipient) return;

    await client.query(
      `INSERT INTO notifications(recipient, channel, title, status, event_key, body)
       VALUES ($1, 'EMAIL', $2, 'PENDING', $3, $4)
       ON CONFLICT (event_key) DO NOTHING`,
      [recipient, title, eventKey, encryptNotification(body)],
    );
  }

  async options(token: string | null, actor: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.authorizeStaffOnClient(client, token, actor, REPAIR_PERMISSIONS);

      const accessories = (
        await client.query<{
          id: string;
          sku: string;
          name: string;
          available_qty: number;
          average_unit_cost: string | null;
        }>(
          `SELECT p.id::text AS id,
                  p.sku,
                  p.name,
                  GREATEST(0, COALESCE(i.quantity_on_hand - i.reserved_quantity - i.quarantine_quantity, 0))::int AS available_qty,
                  i.average_unit_cost::text AS average_unit_cost
           FROM products p
           JOIN inventories i ON i.product_id = p.id
           WHERE p.product_kind = 'ACCESSORY'
             AND p.status = 'ACTIVE'
             AND i.average_unit_cost IS NOT NULL
           ORDER BY p.id DESC`,
        )
      ).rows;

      const assessedClaims = (
        await client.query<{
          id: string;
          code: string;
          frame_number: string;
          product_name: string;
          eligibility_status: string | null;
          exception_status: string | null;
        }>(
          `SELECT wr.id::text AS id,
                  wr.code,
                  vu.frame_number,
                  p.name AS product_name,
                  wr.eligibility_status,
                  a.status AS exception_status
           FROM warranty_requests wr
           JOIN vehicle_units vu ON vu.id = wr.vehicle_unit_id
           JOIN products p ON p.id = vu.product_id
           LEFT JOIN approval_requests a
             ON a.id = wr.approval_id AND a.approval_type = 'WARRANTY_EXCEPTION'
           WHERE wr.status = 'ASSESSED'
             AND NOT EXISTS (
               SELECT 1 FROM repair_tickets rt
               WHERE rt.warranty_request_id = wr.id AND rt.status <> 'DELIVERED'
             )
           ORDER BY wr.id DESC
           LIMIT 30`,
        )
      ).rows;

      return {
        accessories: accessories.map((a) => ({
          id: a.id,
          sku: a.sku,
          name: a.name,
          availableQty: a.available_qty,
          averageUnitCost: a.average_unit_cost,
        })),
        assessedClaims: assessedClaims.map((c) => ({
          id: c.id,
          code: c.code,
          frameNumber: c.frame_number,
          productName: c.product_name,
          eligibilityStatus: c.eligibility_status,
          exceptionStatus: c.exception_status,
        })),
      };
    });
  }

  async list(
    token: string | null,
    actor: string,
    page: number,
    status: string,
    search: string,
  ) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { permissions } = await this.authorizeStaffOnClient(
        client,
        token,
        actor,
        REPAIR_PERMISSIONS,
      );

      const res = await client.query<{ total: number; tickets: unknown[] }>(
        `WITH filtered AS (
           SELECT rt.id,
                  rt.code,
                  rt.warranty_request_id,
                  wr.code AS warranty_request_code,
                  rt.vehicle_unit_id,
                  vu.frame_number,
                  p.sku,
                  p.name AS product_name,
                  rt.is_warranty,
                  rt.status,
                  rt.quoted_cost,
                  rt.total_cost,
                  rt.quote_version,
                  rt.approved_quote_version,
                  rt.received_at,
                  rt.delivered_at
           FROM repair_tickets rt
           JOIN vehicle_units vu ON vu.id = rt.vehicle_unit_id
           JOIN products p ON p.id = vu.product_id
           LEFT JOIN warranty_requests wr ON wr.id = rt.warranty_request_id
           WHERE ($1::text = '' OR rt.status = $1)
             AND ($2::text = ''
                  OR strpos(lower(rt.code), lower($2)) > 0
                  OR strpos(lower(vu.frame_number), lower($2)) > 0
                  OR strpos(lower(COALESCE(wr.code, '')), lower($2)) > 0)
         )
         SELECT (SELECT count(*)::int FROM filtered) AS total,
                COALESCE(
                  (
                    SELECT json_agg(row ORDER BY row.sort_id DESC)
                    FROM (
                      SELECT id AS sort_id,
                             id::text AS id,
                             code,
                             warranty_request_id::text AS "warrantyRequestId",
                             warranty_request_code AS "warrantyRequestCode",
                             vehicle_unit_id::text AS "vehicleUnitId",
                             frame_number AS "frameNumber",
                             sku,
                             product_name AS "productName",
                             is_warranty AS "isWarranty",
                             status,
                             quoted_cost::text AS "quotedCost",
                             total_cost::text AS "totalCost",
                             quote_version AS "quoteVersion",
                             approved_quote_version AS "approvedQuoteVersion",
                             received_at AS "receivedAt",
                             delivered_at AS "deliveredAt"
                      FROM filtered
                      ORDER BY filtered.id DESC
                      LIMIT 20 OFFSET $3
                    ) row
                  ),
                  '[]'::json
                ) AS tickets`,
        [status, search, (page - 1) * 20],
      );

      return {
        page,
        pageSize: 20,
        total: res.rows[0]?.total ?? 0,
        tickets: res.rows[0]?.tickets ?? [],
        capabilities: {
          canManageRepair: permissions.includes('UC35'),
          canManageParts: permissions.includes('UC36'),
          canUpdateProgress: permissions.includes('UC37'),
        },
      };
    });
  }

  async detail(token: string | null, actor: string, id: string) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { permissions } = await this.authorizeStaffOnClient(
        client,
        token,
        actor,
        REPAIR_PERMISSIONS,
      );

      const ticket = (
        await client.query<{
          id: string;
          code: string;
          warranty_request_id: string | null;
          warranty_request_code: string | null;
          eligibility_status: string | null;
          eligibility_reason: string | null;
          approval_id: string | null;
          approval_status: string | null;
          vehicle_unit_id: string;
          frame_number: string;
          sku: string;
          product_name: string;
          unit_status: string;
          technician_id: string | null;
          technician_code: string | null;
          is_warranty: boolean;
          status: string;
          diagnosis: string | null;
          quoted_cost: string | null;
          approved_at: Date | null;
          total_cost: string | null;
          received_at: Date | null;
          delivered_at: Date | null;
          intake_note: string | null;
          customer_approval_ref: string | null;
          quote_version: number;
          approved_quote_version: number | null;
        }>(
          `SELECT rt.id::text AS id,
                  rt.code,
                  rt.warranty_request_id::text AS warranty_request_id,
                  wr.code AS warranty_request_code,
                  wr.eligibility_status,
                  wr.eligibility_reason,
                  wr.approval_id::text AS approval_id,
                  a.status AS approval_status,
                  rt.vehicle_unit_id::text AS vehicle_unit_id,
                  vu.frame_number,
                  p.sku,
                  p.name AS product_name,
                  vu.status AS unit_status,
                  rt.technician_id::text AS technician_id,
                  e.employee_code AS technician_code,
                  rt.is_warranty,
                  rt.status,
                  rt.diagnosis,
                  rt.quoted_cost::text AS quoted_cost,
                  rt.approved_at,
                  rt.total_cost::text AS total_cost,
                  rt.received_at,
                  rt.delivered_at,
                  rt.intake_note,
                  rt.customer_approval_ref,
                  rt.quote_version,
                  rt.approved_quote_version
           FROM repair_tickets rt
           JOIN vehicle_units vu ON vu.id = rt.vehicle_unit_id
           JOIN products p ON p.id = vu.product_id
           LEFT JOIN warranty_requests wr ON wr.id = rt.warranty_request_id
           LEFT JOIN approval_requests a ON a.id = wr.approval_id
           LEFT JOIN employees e ON e.id = rt.technician_id
           WHERE rt.id = $1`,
          [ticketId],
        )
      ).rows[0];
      if (!ticket) {
        throw new NotFoundException('Không tìm thấy phiếu sửa chữa.');
      }

      const partLines = (
        await client.query<{
          id: string;
          product_id: string;
          sku: string;
          name: string;
          quantity: number;
          stock_movement_id: string | null;
          cost_snapshot: string | null;
          charge_party: string | null;
        }>(
          `SELECT rp.id::text AS id,
                  rp.product_id::text AS product_id,
                  p.sku,
                  p.name,
                  rp.quantity,
                  rp.stock_movement_id::text AS stock_movement_id,
                  rp.cost_snapshot::text AS cost_snapshot,
                  rp.charge_party
           FROM repair_parts rp
           JOIN products p ON p.id = rp.product_id
           WHERE rp.repair_ticket_id = $1
           ORDER BY rp.id ASC`,
          [ticketId],
        )
      ).rows;

      const partMovements = (
        await client.query<{
          id: string;
          product_id: string;
          sku: string;
          name: string;
          movement_type: string;
          signed_qty: number;
          unit_cost: string | null;
          source_line_id: string | null;
          occurred_at: Date;
        }>(
          `SELECT sm.id::text AS id,
                  sm.product_id::text AS product_id,
                  p.sku,
                  p.name,
                  sm.movement_type,
                  sm.signed_qty,
                  sm.unit_cost::text AS unit_cost,
                  sm.source_line_id::text AS source_line_id,
                  sm.occurred_at
           FROM stock_movements sm
           JOIN products p ON p.id = sm.product_id
           WHERE sm.source_type = 'REPAIR'
             AND sm.source_id = $1
           ORDER BY sm.id ASC`,
          [ticketId],
        )
      ).rows;

      const netMap = new Map<
        string,
        {
          productId: string;
          sku: string;
          name: string;
          issuedQty: number;
          returnedQty: number;
          netQty: number;
          latestUnitCost: string | null;
        }
      >();
      for (const m of partMovements) {
        const entry = netMap.get(m.product_id) ?? {
          productId: m.product_id,
          sku: m.sku,
          name: m.name,
          issuedQty: 0,
          returnedQty: 0,
          netQty: 0,
          latestUnitCost: m.unit_cost,
        };
        if (m.movement_type === 'REPAIR_ISSUE') {
          entry.issuedQty += Math.abs(m.signed_qty);
        } else if (m.movement_type === 'REPAIR_RETURN') {
          entry.returnedQty += Math.abs(m.signed_qty);
        }
        entry.netQty = entry.issuedQty - entry.returnedQty;
        if (m.unit_cost) entry.latestUnitCost = m.unit_cost;
        netMap.set(m.product_id, entry);
      }

      const progress = (
        await client.query<{
          id: string;
          status: string;
          note: string | null;
          actor: string | null;
          occurred_at: Date;
          old_component_serial: string | null;
          new_component_serial: string | null;
        }>(
          `SELECT rp.id::text AS id,
                  rp.status,
                  rp.note,
                  u.username AS actor,
                  rp.occurred_at,
                  rp.old_component_serial,
                  rp.new_component_serial
           FROM repair_progress rp
           LEFT JOIN users u ON u.id = rp.actor_id
           WHERE rp.repair_ticket_id = $1
           ORDER BY rp.id ASC`,
          [ticketId],
        )
      ).rows;

      return {
        id: ticket.id,
        code: ticket.code,
        status: ticket.status,
        isWarranty: ticket.is_warranty,
        diagnosis: ticket.diagnosis,
        intakeNote: ticket.intake_note,
        quotedCost: ticket.quoted_cost,
        totalCost: ticket.total_cost,
        approvedAt: ticket.approved_at,
        customerApprovalRef: ticket.customer_approval_ref,
        quoteVersion: ticket.quote_version,
        approvedQuoteVersion: ticket.approved_quote_version,
        receivedAt: ticket.received_at,
        deliveredAt: ticket.delivered_at,
        technicianCode: ticket.technician_code,
        vehicle: {
          vehicleUnitId: ticket.vehicle_unit_id,
          frameNumber: ticket.frame_number,
          sku: ticket.sku,
          productName: ticket.product_name,
          unitStatus: ticket.unit_status,
        },
        warrantyRequest: ticket.warranty_request_id
          ? {
              id: ticket.warranty_request_id,
              code: ticket.warranty_request_code,
              eligibilityStatus: ticket.eligibility_status,
              eligibilityReason: ticket.eligibility_reason,
              approvalId: ticket.approval_id,
              approvalStatus: ticket.approval_status,
            }
          : null,
        parts: partLines.map((pl) => ({
          id: pl.id,
          productId: pl.product_id,
          sku: pl.sku,
          name: pl.name,
          quantity: pl.quantity,
          stockMovementId: pl.stock_movement_id,
          costSnapshot: pl.cost_snapshot,
          chargeParty: pl.charge_party,
        })),
        partSummary: Array.from(netMap.values()),
        partMovements: partMovements.map((pm) => ({
          id: pm.id,
          productId: pm.product_id,
          sku: pm.sku,
          name: pm.name,
          movementType: pm.movement_type,
          signedQty: pm.signed_qty,
          unitCost: pm.unit_cost,
          sourceLineId: pm.source_line_id,
          occurredAt: pm.occurred_at,
        })),
        progress: progress.map((pg) => ({
          id: pg.id,
          status: pg.status,
          note: pg.note,
          actor: pg.actor,
          occurredAt: pg.occurred_at,
          oldComponentSerial: pg.old_component_serial,
          newComponentSerial: pg.new_component_serial,
        })),
        capabilities: {
          canManageRepair: permissions.includes('UC35'),
          canManageParts: permissions.includes('UC36'),
          canUpdateProgress: permissions.includes('UC37'),
        },
      };
    });
  }

  async progressList(token: string | null, actor: string, id: string) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.authorizeStaffOnClient(client, token, actor, REPAIR_PERMISSIONS);

      const exists = await client.query('SELECT status FROM repair_tickets WHERE id = $1', [ticketId]);
      if (!exists.rowCount) {
        throw new NotFoundException('Không tìm thấy phiếu sửa chữa.');
      }

      const rows = (
        await client.query<{
          id: string;
          status: string;
          note: string | null;
          actor: string | null;
          occurred_at: Date;
          old_component_serial: string | null;
          new_component_serial: string | null;
        }>(
          `SELECT rp.id::text AS id,
                  rp.status,
                  rp.note,
                  u.username AS actor,
                  rp.occurred_at,
                  rp.old_component_serial,
                  rp.new_component_serial
           FROM repair_progress rp
           LEFT JOIN users u ON u.id = rp.actor_id
           WHERE rp.repair_ticket_id = $1
           ORDER BY rp.id ASC`,
          [ticketId],
        )
      ).rows;

      return {
        repairTicketId: ticketId,
        currentStatus: exists.rows[0].status,
        progress: rows.map((r) => ({
          id: r.id,
          status: r.status,
          note: r.note,
          actor: r.actor,
          occurredAt: r.occurred_at,
          oldComponentSerial: r.old_component_serial,
          newComponentSerial: r.new_component_serial,
        })),
      };
    });
  }

  async createTicket(
    token: string | null,
    actor: string,
    input: CreateRepairTicketDto,
    idempotencyKey: string,
  ) {
    const operationKey = parseUuidKey(idempotencyKey, 'UC35_CREATE');
    const diagnosis = input.diagnosis.trim();
    const intakeNote = input.intakeNote?.trim() || null;
    const quotedCost = input.isWarranty ? '0.00' : (input.quotedCost ?? '0.00');

    if (!input.warrantyRequestId && !input.vehicleUnitId && !input.frameNumber) {
      throw new BadRequestException('Cần chọn yêu cầu bảo hành hoặc số khung xe cần sửa chữa.');
    }

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          warrantyRequestId: input.warrantyRequestId ?? null,
          vehicleUnitId: input.vehicleUnitId ?? null,
          frameNumber: input.frameNumber?.trim() ?? null,
          isWarranty: input.isWarranty,
          diagnosis,
          intakeNote,
          quotedCost,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      const { employeeId } = await this.authorizeStaffOnClient(client, token, actor, ['UC35']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_TICKET_CREATED' AND entity = 'repair_tickets'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu tạo phiếu sửa khác.');
        }
        return prior.rows[0].after_json.result;
      }

      let vehicleUnitId: string;
      let frameNumber: string;
      let customerId: string | null = null;
      let warrantyRequestId: string | null = null;

      if (input.warrantyRequestId) {
        const wrTree = await this.warrantiesPolicy.lockWarrantyClaimTree(
          client,
          input.warrantyRequestId,
          true,
        );
        const reqRow = wrTree.request;
        if (reqRow.status !== 'ASSESSED') {
          throw new ConflictException(
            'Chỉ được lập phiếu sửa từ yêu cầu bảo hành đã hoàn tất kiểm tra điều kiện UC34 (ASSESSED).',
          );
        }
        const activeTicket = await client.query(
          `SELECT 1 FROM repair_tickets
           WHERE warranty_request_id = $1 AND status <> 'DELIVERED'
           LIMIT 1`,
          [reqRow.id],
        );
        if (activeTicket.rowCount) {
          throw new ConflictException('Yêu cầu bảo hành này đã có phiếu sửa chữa đang xử lý.');
        }

        if (input.isWarranty) {
          let approvedException = false;
          if (reqRow.approval_id) {
            const appRow = (
              await client.query<{ status: string }>(
                `SELECT status FROM approval_requests
                 WHERE id = $1 AND approval_type = 'WARRANTY_EXCEPTION'`,
                [reqRow.approval_id],
              )
            ).rows[0];
            approvedException = appRow?.status === 'APPROVED';
          }
          if (reqRow.eligibility_status !== 'ELIGIBLE' && !approvedException) {
            throw new ConflictException(
              'Yêu cầu bảo hành ngoài chính sách cần được Owner duyệt ngoại lệ UC57 trước khi lập phiếu bảo hành miễn phí, hoặc lập phiếu sửa dịch vụ có phí.',
            );
          }
        }

        warrantyRequestId = reqRow.id;
        vehicleUnitId = wrTree.unit.id;
        frameNumber = wrTree.unit.frame_number;
        customerId = reqRow.customer_id;
      } else {
        if (input.isWarranty) {
          throw new ConflictException(
            'Phiếu sửa chữa bảo hành miễn phí bắt buộc phải liên kết từ yêu cầu bảo hành đã đánh giá UC34/UC57.',
          );
        }
        const unitRow = (
          await client.query<{ id: string; frame_number: string; customer_id: string | null }>(
            `SELECT vu.id::text AS id,
                    vu.frame_number,
                    ord.customer_id::text AS customer_id
             FROM vehicle_units vu
             LEFT JOIN LATERAL (
               SELECT o.customer_id
               FROM order_items oi
               JOIN orders o ON o.id = oi.order_id
               WHERE oi.vehicle_unit_id = vu.id AND o.status NOT IN ('DRAFT', 'CANCELED')
               ORDER BY o.id DESC
               LIMIT 1
             ) ord ON true
             WHERE ($1::bigint IS NULL OR vu.id = $1::bigint)
               AND ($2::text IS NULL OR upper(vu.frame_number) = upper($2::text))
             ORDER BY vu.id DESC
             LIMIT 1
             FOR SHARE OF vu`,
            [input.vehicleUnitId ?? null, input.frameNumber?.trim() ?? null],
          )
        ).rows[0];
        if (!unitRow) {
          throw new NotFoundException('Không tìm thấy xe theo ID hoặc số khung.');
        }
        vehicleUnitId = unitRow.id;
        frameNumber = unitRow.frame_number;
        customerId = unitRow.customer_id;
      }

      const nextRow = (
        await client.query<{ id: string }>(
          "SELECT nextval(pg_get_serial_sequence('repair_tickets', 'id'))::text AS id",
        )
      ).rows[0];
      const ticketId = nextRow.id;
      let suffix = 0;
      let code = '';
      do {
        code = suffix === 0 ? `REP${ticketId.padStart(3, '0')}` : `REP${ticketId}-${suffix}`;
        suffix += 1;
      } while (
        (await client.query('SELECT 1 FROM repair_tickets WHERE code = $1', [code])).rowCount
      );

      const initialStatus = input.isWarranty ? 'IN_PROGRESS' : 'WAITING_APPROVAL';
      await client.query(
        `INSERT INTO repair_tickets(
           id, code, warranty_request_id, vehicle_unit_id, customer_id, technician_id,
           is_warranty, status, diagnosis, quoted_cost, total_cost, received_at,
           intake_note, quote_version
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, now(), $11, 1)`,
        [
          ticketId,
          code,
          warrantyRequestId,
          vehicleUnitId,
          customerId,
          employeeId,
          input.isWarranty,
          initialStatus,
          diagnosis,
          quotedCost,
          intakeNote,
        ],
      );

      await client.query(
        `INSERT INTO repair_progress(repair_ticket_id, status, note, actor_id)
         VALUES ($1, $2, $3, $4)`,
        [
          ticketId,
          initialStatus,
          intakeNote ?? (input.isWarranty ? 'Tiếp nhận sửa bảo hành' : `Lập báo giá chờ khách duyệt (${quotedCost})`),
          actor,
        ],
      );

      const result = {
        id: ticketId,
        code,
        warrantyRequestId,
        vehicleUnitId,
        frameNumber,
        isWarranty: input.isWarranty,
        status: initialStatus,
        quotedCost,
        quoteVersion: 1,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_TICKET_CREATED', 'repair_tickets', $2, $3::jsonb)`,
        [actor, ticketId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async quoteRepair(
    token: string | null,
    actor: string,
    id: string,
    input: QuoteRepairDto,
    idempotencyKey: string,
  ) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    const operationKey = parseUuidKey(idempotencyKey, 'UC35_QUOTE');
    const diagnosis = input.diagnosis?.trim() || null;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ actor, ticketId, quotedCost: input.quotedCost, diagnosis }))
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC35']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_QUOTE_UPDATED' AND entity = 'repair_tickets'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu báo giá khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const ticket = await this.lockTicketOnClient(client, ticketId);
      if (ticket.is_warranty) {
        throw new ConflictException('Phiếu sửa chữa bảo hành miễn phí không dùng quy trình báo giá tính phí.');
      }
      if (['READY', 'DELIVERED'].includes(ticket.status)) {
        throw new ConflictException(`Phiếu đang ở trạng thái ${ticket.status}, không thể lập lại báo giá.`);
      }

      const nextQuoteVersion =
        ticket.approved_at === null && Number(ticket.quoted_cost ?? 0) === 0
          ? ticket.quote_version
          : ticket.quote_version + 1;

      await client.query(
        `UPDATE repair_tickets
         SET status = 'WAITING_APPROVAL',
             quoted_cost = $2,
             diagnosis = COALESCE($3, diagnosis),
             quote_version = $4,
             approved_at = NULL,
             customer_approval_ref = NULL,
             approved_quote_version = NULL
         WHERE id = $1`,
        [ticketId, input.quotedCost, diagnosis, nextQuoteVersion],
      );

      await client.query(
        `INSERT INTO repair_progress(repair_ticket_id, status, note, actor_id)
         VALUES ($1, 'WAITING_APPROVAL', $2, $3)`,
        [
          ticketId,
          `Cập nhật báo giá v${nextQuoteVersion}: ${input.quotedCost} VND. Chờ khách xác nhận.`,
          actor,
        ],
      );

      await this.sendCustomerNotificationOnClient(
        client,
        ticket.customer_id,
        ticket.vehicle_unit_id,
        `repair-quote:${ticketId}:v${nextQuoteVersion}`,
        `Báo giá sửa chữa phiếu ${ticket.code}`,
        `Phiếu sửa chữa ${ticket.code} đã cập nhật báo giá phiên bản v${nextQuoteVersion}: ${input.quotedCost} VND. Vui lòng xác nhận trước khi kỹ thuật viên tiến hành sửa.`,
      );

      const result = {
        repairTicketId: ticketId,
        code: ticket.code,
        status: 'WAITING_APPROVAL',
        quotedCost: input.quotedCost,
        quoteVersion: nextQuoteVersion,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_QUOTE_UPDATED', 'repair_tickets', $2, $3::jsonb)`,
        [actor, ticketId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async recordConsent(
    token: string | null,
    actor: string,
    id: string,
    input: RepairConsentDto,
    idempotencyKey: string,
  ) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    const operationKey = parseUuidKey(idempotencyKey, 'UC35_CONSENT');
    const ref = input.customerApprovalRef.trim();
    const note = input.note?.trim() || null;

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          ticketId,
          customerApprovalRef: ref,
          expectedQuoteVersion: input.expectedQuoteVersion ?? null,
          note,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC35']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_CONSENT_RECORDED' AND entity = 'repair_tickets'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu xác nhận báo giá khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const ticket = await this.lockTicketOnClient(client, ticketId);
      if (ticket.is_warranty) {
        throw new ConflictException('Phiếu sửa chữa bảo hành miễn phí không yêu cầu xác nhận báo giá.');
      }
      if (ticket.status !== 'WAITING_APPROVAL') {
        throw new ConflictException(
          `Trạng thái phiếu (${ticket.status}) không còn ở bước chờ xác nhận báo giá.`,
        );
      }
      if (ticket.quoted_cost === null) {
        throw new ConflictException('Cần lập báo giá trước khi ghi nhận đồng ý của khách hàng.');
      }
      if (
        input.expectedQuoteVersion !== undefined &&
        input.expectedQuoteVersion !== ticket.quote_version
      ) {
        throw new ConflictException(
          `Phiên bản báo giá hiện tại là v${ticket.quote_version} (khác v${input.expectedQuoteVersion}); vui lòng kiểm tra lại báo giá mới nhất.`,
        );
      }

      const upd = (
        await client.query<{ approved_at: Date }>(
          `UPDATE repair_tickets
           SET approved_at = now(),
               customer_approval_ref = $2,
               approved_quote_version = quote_version
           WHERE id = $1
           RETURNING approved_at`,
          [ticketId, ref],
        )
      ).rows[0];

      await client.query(
        `INSERT INTO repair_progress(repair_ticket_id, status, note, actor_id)
         VALUES ($1, 'WAITING_APPROVAL', $2, $3)`,
        [
          ticketId,
          `Khách hàng xác nhận báo giá v${ticket.quote_version} (${ticket.quoted_cost} VND). Mã xác nhận: ${ref}${note ? ` — ${note}` : ''}`,
          actor,
        ],
      );

      const result = {
        repairTicketId: ticketId,
        code: ticket.code,
        status: ticket.status,
        quoteVersion: ticket.quote_version,
        approvedQuoteVersion: ticket.quote_version,
        customerApprovalRef: ref,
        approvedAt: upd.approved_at,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_CONSENT_RECORDED', 'repair_tickets', $2, $3::jsonb)`,
        [actor, ticketId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async updateStatus(
    token: string | null,
    actor: string,
    id: string,
    input: UpdateRepairStatusDto,
    idempotencyKey: string,
  ) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    const operationKey = parseUuidKey(idempotencyKey, 'UC35_STATUS');
    const note = input.note?.trim() || null;
    const oldSerial = input.oldComponentSerial?.trim() || null;
    const newSerial = input.newComponentSerial?.trim() || null;

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          ticketId,
          status: input.status,
          note,
          oldSerial,
          newSerial,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC35']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_STATUS_UPDATED' AND entity = 'repair_tickets'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu trạng thái khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const ticket = await this.lockTicketOnClient(client, ticketId);
      if (ticket.status === input.status) {
        throw new ConflictException(`Phiếu sửa chữa đã ở trạng thái ${input.status}.`);
      }

      this.policy.ensureTransitionAllowed(ticket.status, input.status);
      this.policy.ensureConsentSatisfiedForWork(ticket);

      await client.query(
        `UPDATE repair_tickets
         SET status = $2::varchar(30),
             delivered_at = CASE WHEN $2::text = 'DELIVERED' THEN now() ELSE delivered_at END
         WHERE id = $1`,
        [ticketId, input.status],
      );

      const defaultNotes: Record<string, string> = {
        IN_PROGRESS: 'Bắt đầu thực hiện sửa chữa',
        QC_DONE: 'Hoàn tất kiểm tra chất lượng (QC)',
        READY: 'Xe đã sửa xong, sẵn sàng bàn giao cho khách',
        DELIVERED: 'Đã bàn giao xe sau sửa chữa cho khách hàng',
      };

      const progressRow = (
        await client.query<{ id: string }>(
          `INSERT INTO repair_progress(
             repair_ticket_id, status, note, actor_id, old_component_serial, new_component_serial
           ) VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id::text AS id`,
          [ticketId, input.status, note ?? defaultNotes[input.status], actor, oldSerial, newSerial],
        )
      ).rows[0];

      if (input.status === 'READY') {
        await this.sendCustomerNotificationOnClient(
          client,
          ticket.customer_id,
          ticket.vehicle_unit_id,
          `repair-ready:${ticketId}:${progressRow.id}`,
          `Xe thuộc phiếu ${ticket.code} đã sẵn sàng bàn giao`,
          `Xe của bạn trên phiếu sửa chữa ${ticket.code} đã kiểm tra QC đạt và sẵn sàng nhận lại tại cửa hàng.`,
        );
      }

      const result = {
        repairTicketId: ticketId,
        code: ticket.code,
        status: input.status,
        progressId: progressRow.id,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_STATUS_UPDATED', 'repair_tickets', $2, $3::jsonb)`,
        [actor, ticketId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async issuePart(
    token: string | null,
    actor: string,
    id: string,
    input: IssueRepairPartDto,
    idempotencyKey: string,
  ) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    const operationKey = parseUuidKey(idempotencyKey, 'UC36_PART_ISSUE');

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          ticketId,
          productId: input.productId,
          quantity: input.quantity,
          chargeParty: input.chargeParty ?? null,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC36']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_PART_ISSUED' AND entity = 'repair_parts'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng cho lần xuất phụ tùng khác.');
        }
        return prior.rows[0].after_json.result;
      }

      // Lock ticket before inventory -> stock_movements to avoid lock inversions.
      const ticket = await this.lockTicketOnClient(client, ticketId);
      if (ticket.status !== 'IN_PROGRESS') {
        throw new ConflictException(
          `Chỉ được xuất phụ tùng khi phiếu đang IN_PROGRESS (trạng thái hiện tại: ${ticket.status}).`,
        );
      }
      this.policy.ensureConsentSatisfiedForWork(ticket);

      const moveResult = await this.inventoryRepair.issueRepairPartOnClient(client, {
        repairTicketId: ticketId,
        productId: input.productId,
        quantity: input.quantity,
        actorUserId: actor,
        operationKey,
      });

      const chargeParty = input.chargeParty ?? (ticket.is_warranty ? 'STORE' : 'CUSTOMER');
      const partRow = (
        await client.query<{ id: string }>(
          `INSERT INTO repair_parts(
             repair_ticket_id, product_id, quantity, stock_movement_id, cost_snapshot, charge_party
           ) VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id::text AS id`,
          [
            ticketId,
            input.productId,
            input.quantity,
            moveResult.stockMovementId,
            moveResult.unitCost,
            chargeParty,
          ],
        )
      ).rows[0];

      const deltaCost = (Number(moveResult.unitCost) * input.quantity).toFixed(2);
      const updatedTicket = (
        await client.query<{ total_cost: string }>(
          `UPDATE repair_tickets
           SET total_cost = COALESCE(total_cost, 0) + $2::numeric
           WHERE id = $1
           RETURNING total_cost::text AS total_cost`,
          [ticketId, deltaCost],
        )
      ).rows[0];

      const result = {
        repairTicketId: ticketId,
        repairPartId: partRow.id,
        stockMovementId: moveResult.stockMovementId,
        productId: input.productId,
        sku: moveResult.sku,
        name: moveResult.name,
        quantity: input.quantity,
        unitCost: moveResult.unitCost,
        chargeParty,
        ticketTotalCost: updatedTicket.total_cost,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_PART_ISSUED', 'repair_parts', $2, $3::jsonb)`,
        [actor, partRow.id, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async returnPart(
    token: string | null,
    actor: string,
    id: string,
    input: ReturnRepairPartDto,
    idempotencyKey: string,
  ) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    const operationKey = parseUuidKey(idempotencyKey, 'UC36_PART_RETURN');
    const note = input.note?.trim() || null;

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          ticketId,
          productId: input.productId,
          quantity: input.quantity,
          note,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC36']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_PART_RETURNED' AND entity = 'repair_parts'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng cho lần hoàn phụ tùng khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const ticket = await this.lockTicketOnClient(client, ticketId);
      if (!['IN_PROGRESS', 'QC_DONE'].includes(ticket.status)) {
        throw new ConflictException(
          `Không thể hoàn phụ tùng khi phiếu đã chuyển sang trạng thái ${ticket.status}.`,
        );
      }

      const issuedRows = (
        await client.query<{ id: string; quantity: number; cost_snapshot: string | null }>(
          `SELECT id::text AS id, quantity, cost_snapshot::text AS cost_snapshot
           FROM repair_parts
           WHERE repair_ticket_id = $1 AND product_id = $2
           ORDER BY id DESC
           FOR UPDATE`,
          [ticketId, input.productId],
        )
      ).rows;
      if (!issuedRows.length) {
        throw new ConflictException('Phụ tùng này chưa từng được xuất cho phiếu sửa chữa.');
      }

      const moveTotals = (
        await client.query<{ issued: number; returned: number }>(
          `SELECT COALESCE(SUM(CASE WHEN movement_type = 'REPAIR_ISSUE' THEN -signed_qty ELSE 0 END), 0)::int AS issued,
                  COALESCE(SUM(CASE WHEN movement_type = 'REPAIR_RETURN' THEN signed_qty ELSE 0 END), 0)::int AS returned
           FROM stock_movements
           WHERE source_type = 'REPAIR'
             AND source_id = $1
             AND product_id = $2`,
          [ticketId, input.productId],
        )
      ).rows[0];
      const netRemaining = moveTotals.issued - moveTotals.returned;
      if (input.quantity > netRemaining) {
        throw new ConflictException(
          `Số lượng hoàn (${input.quantity}) vượt quá số phụ tùng thực tế đang giữ trên phiếu (${netRemaining}).`,
        );
      }

      const latestPart = issuedRows[0];
      const unitCost = latestPart.cost_snapshot ?? '0.00';

      const moveResult = await this.inventoryRepair.returnRepairPartOnClient(client, {
        repairTicketId: ticketId,
        repairPartId: latestPart.id,
        productId: input.productId,
        quantity: input.quantity,
        unitCost,
        actorUserId: actor,
        operationKey,
      });

      const deltaCost = (Number(unitCost) * input.quantity).toFixed(2);
      const updatedTicket = (
        await client.query<{ total_cost: string }>(
          `UPDATE repair_tickets
           SET total_cost = GREATEST(0, COALESCE(total_cost, 0) - $2::numeric)
           WHERE id = $1
           RETURNING total_cost::text AS total_cost`,
          [ticketId, deltaCost],
        )
      ).rows[0];

      const result = {
        repairTicketId: ticketId,
        repairPartId: latestPart.id,
        stockMovementId: moveResult.stockMovementId,
        productId: input.productId,
        sku: moveResult.sku,
        name: moveResult.name,
        returnedQuantity: input.quantity,
        unitCost,
        netRemainingAfterReturn: netRemaining - input.quantity,
        ticketTotalCost: updatedTicket.total_cost,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_PART_RETURNED', 'repair_parts', $2, $3::jsonb)`,
        [actor, latestPart.id, JSON.stringify({ operationKey, fingerprint, note, result })],
      );

      return result;
    });
  }

  async recordProgress(
    token: string | null,
    actor: string,
    id: string,
    input: RecordRepairProgressDto,
    idempotencyKey: string,
  ) {
    const ticketId = parsePositiveBigint(id, 'ID phiếu sửa chữa');
    const operationKey = parseUuidKey(idempotencyKey, 'UC37_PROGRESS');
    const note = input.note.trim();
    const oldSerial = input.oldComponentSerial?.trim() || null;
    const newSerial = input.newComponentSerial?.trim() || null;

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          ticketId,
          status: input.status,
          note,
          oldSerial,
          newSerial,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC37']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'REPAIR_PROGRESS_RECORDED' AND entity = 'repair_progress'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng cho mốc tiến độ khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const ticket = await this.lockTicketOnClient(client, ticketId);
      if (ticket.status === 'DELIVERED' && input.status !== 'DELIVERED') {
        throw new ConflictException('Phiếu sửa chữa đã bàn giao; không thể quay lùi trạng thái.');
      }

      this.policy.ensureTransitionAllowed(ticket.status, input.status);
      if (input.status !== 'WAITING_APPROVAL' && input.status !== 'RECEIVED') {
        this.policy.ensureConsentSatisfiedForWork(ticket);
      }

      if (ticket.status !== input.status) {
        await client.query(
          `UPDATE repair_tickets
           SET status = $2::varchar(30),
               delivered_at = CASE WHEN $2::text = 'DELIVERED' THEN now() ELSE delivered_at END
           WHERE id = $1`,
          [ticketId, input.status],
        );
      }

      const row = (
        await client.query<{ id: string; occurred_at: Date }>(
          `INSERT INTO repair_progress(
             repair_ticket_id, status, note, actor_id, old_component_serial, new_component_serial
           ) VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id::text AS id, occurred_at`,
          [ticketId, input.status, note, actor, oldSerial, newSerial],
        )
      ).rows[0];

      if (input.status === 'READY' && ticket.status !== 'READY') {
        await this.sendCustomerNotificationOnClient(
          client,
          ticket.customer_id,
          ticket.vehicle_unit_id,
          `repair-ready:${ticketId}:${row.id}`,
          `Xe thuộc phiếu ${ticket.code} đã sẵn sàng bàn giao`,
          `Xe trên phiếu sửa chữa ${ticket.code} đã kiểm tra xong và sẵn sàng bàn giao (${note}).`,
        );
      }

      const result = {
        progressId: row.id,
        repairTicketId: ticketId,
        code: ticket.code,
        status: input.status,
        note,
        oldComponentSerial: oldSerial,
        newComponentSerial: newSerial,
        occurredAt: row.occurred_at,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'REPAIR_PROGRESS_RECORDED', 'repair_progress', $2, $3::jsonb)`,
        [actor, row.id, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }
}
