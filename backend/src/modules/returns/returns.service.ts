import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { InventoryReturnService } from '../inventory/inventory-return.service';
import { OrderTrackingService } from '../orders/order-tracking.service';
import type {
  CreateReturnDto,
  EscalateReturnExceptionDto,
  ReceiveReturnDto,
  RecordReturnQcDto,
  StaffCreateReturnDto,
} from './returns.dto';
import {
  parsePositiveBigint,
  parseUuidKey,
  ReturnsPolicyService,
  type LockedOrderItemRow,
  type LockedOrderRow,
  type LockedReturnRow,
} from './returns-policy.service';

const STAFF_READ_PERMISSIONS = ['UC25', 'UC51', 'UC57', 'UC22', 'UC42', 'UC27', 'UC28'];

@Injectable()
export class ReturnsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly tracking: OrderTrackingService,
    private readonly policy: ReturnsPolicyService,
    private readonly inventoryReturn: InventoryReturnService,
  ) {}

  private async trySession(token: string | null) {
    if (!token) return null;
    try {
      const me = await this.sessions.me(token);
      return me;
    } catch (error) {
      if (error instanceof UnauthorizedException) return null;
      throw error;
    }
  }

  private async authorizeStaffOnClient(
    client: PoolClient,
    token: string | null,
    actor: string,
    allowedPermissions: string[],
  ) {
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

    const matched = allowedPermissions.find((perm) => effective.includes(perm));
    if (!matched) {
      throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ đổi trả này.');
    }
    const employeeId = await this.policy.resolveActiveEmployee(client, actor, false);
    return { employeeId, permissions: effective };
  }

  private async findOrderByCode(code: string) {
    const res = await this.db.query<{ id: string; code: string }>(
      'SELECT id::text AS id, code FROM orders WHERE code = $1',
      [code.trim()],
    );
    return res.rows[0] ?? null;
  }

  private async verifyPublicReturnCaller(
    orderCode: string,
    cookie: string | undefined,
    csrf: string | undefined,
    returnToken: string | undefined,
    requireWriteProof: boolean,
  ): Promise<{ actorUserId: string | null; orderId: string; isStaff: boolean }> {
    const token = this.sessions.tokenFromCookie(cookie);
    const session = await this.trySession(token);
    if (
      session &&
      session.sessionScope === 'FULL' &&
      session.permissions.includes('UC25')
    ) {
      const found = await this.findOrderByCode(orderCode);
      if (!found) throw new NotFoundException('Không tìm thấy đơn hàng.');
      if (requireWriteProof) {
        this.sessions.requireCsrf(token, csrf);
      }
      return { actorUserId: session.user.id, orderId: found.id, isStaff: true };
    }

    await this.tracking.detail(orderCode, cookie);
    if (requireWriteProof) {
      const proofToken = returnToken ?? csrf;
      if (session && session.sessionScope === 'FULL' && session.permissions.includes('UC15')) {
        if (csrf && csrf !== this.tracking.returnToken(orderCode, cookie)) {
          this.sessions.requireCsrf(token, csrf);
        } else {
          this.tracking.requireReturnToken(orderCode, cookie, proofToken);
        }
      } else {
        this.tracking.requireReturnToken(orderCode, cookie, proofToken);
      }
    }

    const found = await this.findOrderByCode(orderCode);
    if (!found) throw new NotFoundException('Không tìm thấy đơn hàng.');
    return {
      actorUserId:
        session && session.sessionScope === 'FULL' ? session.user.id : null,
      orderId: found.id,
      isStaff: false,
    };
  }

  async checkEligibility(
    orderCode: string,
    cookie: string | undefined,
    csrf: string | undefined,
  ) {
    const access = await this.verifyPublicReturnCaller(
      orderCode,
      cookie,
      csrf,
      undefined,
      false,
    );

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        access.orderId,
        false,
      );
      const orderEligible =
        ['DELIVERED', 'COMPLETED', 'RETURNED'].includes(order.status) &&
        order.effective_delivered_at !== null;

      return {
        orderId: order.id,
        orderCode: order.code,
        channel: order.channel,
        orderStatus: order.status,
        paymentStatus: order.payment_status,
        deliveredAt: order.effective_delivered_at,
        returnWindowDays: order.return_window_days,
        withinReturnWindow: order.within_window,
        orderEligible,
        returnToken: access.isStaff ? null : this.tracking.returnToken(order.code, cookie),
        items: items.map((item) => {
          const remainingQty = this.policy.remainingItemQty(item, returns);
          const preview =
            remainingQty > 0
              ? this.policy.calculateReturnAmounts(order, items, returns, item, 1, 'RESTOCKABLE')
              : { netReturnAmount: '0.00', taxReturnAmount: '0.00', cogsReversalAmount: '0.00' };
          return {
            orderItemId: item.id,
            productId: item.product_id,
            sku: item.sku_snapshot,
            name: item.name_snapshot,
            productKind: item.product_kind,
            orderedQty: item.quantity,
            remainingQty,
            unitPrice: item.unit_price,
            vehicleUnitId: item.vehicle_unit_id,
            frameNumber: item.frame_number,
            estimatedUnitNet: preview.netReturnAmount,
            estimatedUnitTax: preview.taxReturnAmount,
          };
        }),
        existingReturns: returns.map((r) => ({
          id: r.id,
          code: r.code,
          orderItemId: r.order_item_id,
          requestType: r.request_type,
          requestedQty: r.requested_qty,
          approvedQty: r.approved_qty,
          status: r.status,
          qcStatus: r.qc_status,
          receivedAt: r.received_at,
          completedAt: r.completed_at,
        })),
      };
    });
  }

  private validateEvidenceUrl(evidenceUrl: string | undefined): string | null {
    if (!evidenceUrl) return null;
    const trimmed = evidenceUrl.trim();
    if (!trimmed) return null;
    if (/[\x00-\x1f\x7f]/.test(trimmed)) {
      throw new BadRequestException('Đường dẫn bằng chứng không hợp lệ.');
    }
    return trimmed;
  }

  private async insertReturnOnClient(
    client: PoolClient,
    params: {
      order: LockedOrderRow;
      items: LockedOrderItemRow[];
      returns: LockedReturnRow[];
      orderItemId: string;
      quantity: number;
      requestType: 'RETURN' | 'EXCHANGE';
      reason: string;
      vehicleUnitId?: string;
      frameNumber?: string;
      evidenceUrl?: string;
      actorUserId: string | null;
      operationKey: string | null;
      fingerprint: string | null;
    },
  ) {
    const { order, items, returns } = params;
    if (
      !['DELIVERED', 'COMPLETED', 'RETURNED'].includes(order.status) ||
      order.effective_delivered_at === null
    ) {
      throw new ConflictException(
        'Đơn hàng chưa giao hoàn tất hoặc chưa bàn giao; không thể tạo yêu cầu đổi trả.',
      );
    }

    const item = items.find((i) => i.id === params.orderItemId);
    if (!item) {
      throw new ConflictException('Dòng sản phẩm không thuộc đơn hàng này.');
    }

    const remainingQty = this.policy.remainingItemQty(item, returns);
    if (params.quantity > remainingQty) {
      throw new ConflictException(
        `Số lượng yêu cầu (${params.quantity}) vượt phần đã giao chưa trả (${remainingQty}).`,
      );
    }

    if (item.product_kind === 'VEHICLE') {
      if (params.quantity !== 1 || !item.vehicle_unit_id) {
        throw new ConflictException('Mỗi dòng xe đổi trả phải có số lượng 1 và số khung hợp lệ.');
      }
      if (params.vehicleUnitId && params.vehicleUnitId !== item.vehicle_unit_id) {
        throw new ConflictException('ID số khung không khớp xe đã giao của dòng đơn hàng.');
      }
      if (
        params.frameNumber &&
        item.frame_number &&
        params.frameNumber.trim().toUpperCase() !== item.frame_number.trim().toUpperCase()
      ) {
        throw new ConflictException('Số khung nhập vào không khớp với xe đã giao.');
      }
      const alreadyClaimed = returns.some(
        (r) =>
          r.vehicle_unit_id === item.vehicle_unit_id &&
          !['REJECTED', 'CANCELED'].includes(r.status),
      );
      if (alreadyClaimed) {
        throw new ConflictException('Số khung này đang có yêu cầu đổi trả khác chưa kết thúc.');
      }
    } else if (params.vehicleUnitId || params.frameNumber) {
      throw new BadRequestException('Phụ kiện không dùng số khung.');
    }

    const evidence = this.validateEvidenceUrl(params.evidenceUrl);
    let returnId: string;
    let code: string;
    do {
      returnId = (
        await client.query<{ id: string }>(
          "SELECT nextval(pg_get_serial_sequence('return_requests','id'))::text AS id",
        )
      ).rows[0].id;
      code = `RET${returnId}`;
    } while ((await client.query('SELECT 1 FROM return_requests WHERE code = $1', [code])).rowCount);

    await client.query(
      `INSERT INTO return_requests(
         id, code, order_id, order_item_id, vehicle_unit_id, customer_id,
         request_type, requested_qty, approved_qty, status, qc_status,
         reason, evidence_url
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, 'REQUESTED', NULL, $9, $10)`,
      [
        returnId,
        code,
        order.id,
        item.id,
        item.vehicle_unit_id,
        order.customer_id,
        params.requestType,
        params.quantity,
        params.reason,
        evidence,
      ],
    );

    const preview = this.policy.calculateReturnAmounts(
      order,
      items,
      returns,
      item,
      params.quantity,
      'RESTOCKABLE',
    );
    const estimatedTotal = (
      Number(preview.netReturnAmount) + Number(preview.taxReturnAmount)
    ).toFixed(2);

    let approvalId: string | null = null;
    if (params.actorUserId !== null && order.within_window) {
      const approval = await client.query<{ id: string }>(
        `INSERT INTO approval_requests(
           approval_type, ref_type, ref_id, requested_by, requested_amount,
           status, requested_version, request_payload, expires_at
         ) VALUES (
           'RETURN_STANDARD', 'return_requests', $1, $2, $3,
           'SUBMITTED', 1, $4::jsonb,
           $5::timestamptz + ($6::int * interval '1 day')
         )
         RETURNING id::text AS id`,
        [
          returnId,
          params.actorUserId,
          estimatedTotal,
          JSON.stringify({
            returnCode: code,
            orderId: order.id,
            orderCode: order.code,
            orderItemId: item.id,
            requestedQty: params.quantity,
            requestType: params.requestType,
            estimatedNet: preview.netReturnAmount,
            estimatedTax: preview.taxReturnAmount,
          }),
          order.effective_delivered_at!.toISOString(),
          order.return_window_days,
        ],
      );
      approvalId = approval.rows[0].id;
      await client.query('UPDATE return_requests SET approval_id = $2 WHERE id = $1', [
        returnId,
        approvalId,
      ]);
    }

    const result = {
      id: returnId,
      code,
      orderId: order.id,
      orderCode: order.code,
      orderItemId: item.id,
      vehicleUnitId: item.vehicle_unit_id,
      frameNumber: item.frame_number,
      requestType: params.requestType,
      requestedQty: params.quantity,
      status: 'REQUESTED',
      withinReturnWindow: order.within_window,
      approvalId,
      estimatedNetAmount: preview.netReturnAmount,
      estimatedTaxAmount: preview.taxReturnAmount,
    };

    await client.query(
      `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
       VALUES ($1, 'RETURN_REQUESTED', 'return_requests', $2, $3::jsonb)`,
      [
        params.actorUserId,
        returnId,
        JSON.stringify({
          operationKey: params.operationKey,
          fingerprint: params.fingerprint,
          createdByUserId: params.actorUserId,
          result,
        }),
      ],
    );

    return result;
  }

  async createPublicReturn(
    input: CreateReturnDto,
    cookie: string | undefined,
    csrf: string | undefined,
    returnToken: string | undefined,
    idempotencyKeyHeader?: string,
  ) {
    if (input.verified === false) {
      throw new ForbiddenException('Chưa xác minh chứng từ mua hàng để gửi yêu cầu đổi trả.');
    }

    const caller = await this.verifyPublicReturnCaller(
      input.orderCode,
      cookie,
      csrf,
      returnToken,
      true,
    );
    const operationKey = idempotencyKeyHeader
      ? parseUuidKey(idempotencyKeyHeader, 'UC15_RETURN')
      : null;
    const fingerprint = operationKey
      ? createHash('sha256')
          .update(
            JSON.stringify({
              actor: caller.actorUserId,
              orderId: caller.orderId,
              orderItemId: input.orderItemId,
              quantity: input.quantity,
              requestType: input.requestType ?? 'RETURN',
              reason: input.reason,
              vehicleUnitId: input.vehicleUnitId ?? null,
              frameNumber: input.frameNumber ?? null,
            }),
          )
          .digest('hex')
      : null;

    return this.tx.run(async (client) => {
      if (operationKey) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          operationKey,
        ]);
        const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
          `SELECT after_json FROM audit_logs
           WHERE action = 'RETURN_REQUESTED' AND entity = 'return_requests'
             AND after_json->>'operationKey' = $1
           ORDER BY id DESC LIMIT 1`,
          [operationKey],
        );
        if (prior.rows[0]) {
          if (prior.rows[0].after_json.fingerprint !== fingerprint) {
            throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
          }
          return prior.rows[0].after_json.result;
        }
      }

      if (caller.isStaff && caller.actorUserId) {
        await this.policy.resolveActiveEmployee(client, caller.actorUserId, true);
      }

      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        caller.orderId,
        true,
      );

      return this.insertReturnOnClient(client, {
        order,
        items,
        returns,
        orderItemId: input.orderItemId,
        quantity: input.quantity,
        requestType: input.requestType ?? 'RETURN',
        reason: input.reason,
        vehicleUnitId: input.vehicleUnitId,
        frameNumber: input.frameNumber,
        evidenceUrl: input.evidenceUrl,
        actorUserId: caller.actorUserId,
        operationKey,
        fingerprint,
      });
    });
  }

  async createStaffReturn(
    token: string | null,
    actor: string,
    input: StaffCreateReturnDto,
    idempotencyKey: string,
  ) {
    const orderId = parsePositiveBigint(input.orderId, 'ID đơn hàng');
    const orderItemId = parsePositiveBigint(input.orderItemId, 'ID dòng đơn hàng');
    const operationKey = parseUuidKey(idempotencyKey, 'UC25_CREATE');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          orderId,
          orderItemId,
          quantity: input.quantity,
          requestType: input.requestType ?? 'RETURN',
          reason: input.reason,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC25']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'RETURN_REQUESTED' AND entity = 'return_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        orderId,
        true,
      );

      return this.insertReturnOnClient(client, {
        order,
        items,
        returns,
        orderItemId,
        quantity: input.quantity,
        requestType: input.requestType ?? 'RETURN',
        reason: input.reason,
        evidenceUrl: input.evidenceUrl,
        actorUserId: actor,
        operationKey,
        fingerprint,
      });
    });
  }

  async publicDetail(id: string, cookie: string | undefined, csrf: string | undefined) {
    const returnId = parsePositiveBigint(id, 'ID yêu cầu đổi trả');
    const lookup = await this.db.query<{ order_code: string }>(
      `SELECT o.code AS order_code
       FROM return_requests r
       JOIN orders o ON o.id = r.order_id
       WHERE r.id = $1`,
      [returnId],
    );
    if (!lookup.rows[0]) {
      throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
    }
    await this.verifyPublicReturnCaller(
      lookup.rows[0].order_code,
      cookie,
      csrf,
      undefined,
      false,
    );
    return this.loadDetailView(returnId);
  }

  async listStaff(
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
        STAFF_READ_PERMISSIONS,
      );

      const res = await client.query<{
        total: number;
        returns: unknown[];
      }>(
        `WITH filtered AS (
           SELECT r.id,
                  r.code,
                  r.order_id,
                  o.code AS order_code,
                  o.channel,
                  oi.sku_snapshot,
                  oi.name_snapshot,
                  r.request_type,
                  r.requested_qty,
                  r.approved_qty,
                  r.status,
                  r.qc_status,
                  r.received_at,
                  r.inspected_at,
                  r.completed_at,
                  r.net_return_amount,
                  r.tax_return_amount,
                  a.approval_type,
                  a.status AS approval_status
           FROM return_requests r
           JOIN orders o ON o.id = r.order_id
           JOIN order_items oi ON oi.id = r.order_item_id
           LEFT JOIN approval_requests a ON a.id = r.approval_id
           WHERE ($1::text = '' OR r.status = $1)
             AND ($2::text = '' OR strpos(lower(r.code), lower($2)) > 0
                  OR strpos(lower(o.code), lower($2)) > 0
                  OR strpos(lower(oi.sku_snapshot), lower($2)) > 0)
         )
         SELECT (SELECT count(*)::int FROM filtered) AS total,
                COALESCE(
                  (
                    SELECT json_agg(row ORDER BY row.id::bigint DESC)
                    FROM (
                      SELECT id::text AS id,
                             code,
                             order_id::text AS "orderId",
                             order_code AS "orderCode",
                             channel,
                             sku_snapshot AS sku,
                             name_snapshot AS "productName",
                             request_type AS "requestType",
                             requested_qty AS "requestedQty",
                             approved_qty AS "approvedQty",
                             status,
                             qc_status AS "qcStatus",
                             received_at AS "receivedAt",
                             inspected_at AS "inspectedAt",
                             completed_at AS "completedAt",
                             net_return_amount::text AS "netReturnAmount",
                             tax_return_amount::text AS "taxReturnAmount",
                             approval_type AS "approvalType",
                             approval_status AS "approvalStatus"
                      FROM filtered
                      ORDER BY filtered.id DESC
                      LIMIT 20 OFFSET $3
                    ) row
                  ),
                  '[]'::json
                ) AS returns`,
        [status, search, (page - 1) * 20],
      );

      return {
        page,
        pageSize: 20,
        total: res.rows[0]?.total ?? 0,
        returns: res.rows[0]?.returns ?? [],
        capabilities: {
          canReceive: permissions.includes('UC25'),
          canQc: permissions.some((p) => ['UC25', 'UC27', 'UC28'].includes(p)),
          canDecideStandard: permissions.includes('UC51'),
          canDecideException: permissions.includes('UC57'),
          canAdjustInvoice: permissions.includes('UC22'),
          canRefund: permissions.includes('UC42'),
        },
      };
    });
  }

  private async loadDetailView(returnId: string, permissions?: string[]) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const base = (
        await client.query<{ order_id: string }>(
          'SELECT order_id::text AS order_id FROM return_requests WHERE id = $1',
          [returnId],
        )
      ).rows[0];
      if (!base) {
        throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
      }

      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        base.order_id,
        false,
      );
      const r = returns.find((row) => row.id === returnId);
      const item = r ? items.find((i) => i.id === r.order_item_id) : undefined;
      if (!r || !item) {
        throw new NotFoundException('Không tìm thấy chi tiết đổi trả.');
      }

      const approvals = (
        await client.query<{
          id: string;
          approval_type: string;
          status: string;
          requested_by: string;
          requester_name: string;
          approver_id: string | null;
          approver_name: string | null;
          requested_amount: string | null;
          reason: string | null;
          decided_at: Date | null;
          expires_at: Date | null;
          request_payload: Record<string, unknown> | null;
        }>(
          `SELECT a.id::text AS id,
                  a.approval_type,
                  a.status,
                  a.requested_by::text AS requested_by,
                  u1.username AS requester_name,
                  a.approver_id::text AS approver_id,
                  u2.username AS approver_name,
                  a.requested_amount::text AS requested_amount,
                  a.reason,
                  a.decided_at,
                  a.expires_at,
                  a.request_payload
           FROM approval_requests a
           JOIN users u1 ON u1.id = a.requested_by
           LEFT JOIN users u2 ON u2.id = a.approver_id
           WHERE a.ref_type = 'return_requests' AND a.ref_id = $1
           ORDER BY a.id DESC`,
          [returnId],
        )
      ).rows;

      const payments = (
        await client.query<{ id: string; method: string; amount: string; status: string }>(
          `SELECT id::text AS id, method, amount::text AS amount, status
           FROM payments
           WHERE order_id = $1 AND status = 'SUCCESS'
           ORDER BY id ASC`,
          [order.id],
        )
      ).rows;

      const refunds = (
        await client.query<{ id: string; amount: string; status: string; completed_at: Date | null }>(
          `SELECT id::text AS id, amount::text AS amount, status, completed_at
           FROM refunds
           WHERE return_request_id = $1
           ORDER BY id DESC`,
          [returnId],
        )
      ).rows;

      const invoices = (
        await client.query<{
          id: string;
          code: string;
          invoice_type: string;
          total_amount: string;
          issued_at: Date | null;
        }>(
          `SELECT id::text AS id, code, invoice_type, total_amount::text AS total_amount, issued_at
           FROM invoices
           WHERE order_id = $1
             AND status = 'ISSUED'
             AND (invoice_type = 'ORIGINAL' OR snapshot->>'returnRequestId' = $2)
           ORDER BY id ASC`,
          [order.id, returnId],
        )
      ).rows;

      const preview = this.policy.calculateReturnAmounts(
        order,
        items,
        returns,
        item,
        r.approved_qty ?? r.requested_qty,
        'RESTOCKABLE',
      );

      const audits = (
        await client.query<{ id: string; action: string; actor: string | null; occurred_at: Date }>(
          `SELECT al.id::text AS id, al.action, u.username AS actor, al.occurred_at
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.user_id
           WHERE al.entity = 'return_requests' AND al.entity_id = $1
           ORDER BY al.id DESC`,
          [returnId],
        )
      ).rows;

      return {
        id: r.id,
        code: r.code,
        status: r.status,
        qcStatus: r.qc_status,
        requestType: r.request_type,
        requestedQty: r.requested_qty,
        approvedQty: r.approved_qty,
        reason: r.reason,
        evidenceUrl: r.evidence_url,
        receivedAt: r.received_at,
        inspectedAt: r.inspected_at,
        completedAt: r.completed_at,
        netReturnAmount: r.net_return_amount ?? preview.netReturnAmount,
        taxReturnAmount: r.tax_return_amount ?? preview.taxReturnAmount,
        cogsReversalAmount: r.cogs_reversal_amount ?? preview.cogsReversalAmount,
        order: {
          id: order.id,
          code: order.code,
          channel: order.channel,
          status: order.status,
          paymentStatus: order.payment_status,
          deliveredAt: order.effective_delivered_at,
          withinReturnWindow: order.within_window,
          returnWindowDays: order.return_window_days,
        },
        item: {
          orderItemId: item.id,
          productId: item.product_id,
          sku: item.sku_snapshot,
          name: item.name_snapshot,
          productKind: item.product_kind,
          orderedQty: item.quantity,
          unitPrice: item.unit_price,
          vehicleUnitId: r.vehicle_unit_id,
          frameNumber: item.frame_number,
        },
        approvalId: r.approval_id,
        approvals: approvals.map((a) => ({
          id: a.id,
          approvalType: a.approval_type,
          status: a.status,
          requestedBy: a.requested_by,
          requesterName: a.requester_name,
          approverId: a.approver_id,
          approverName: a.approver_name,
          requestedAmount: a.requested_amount,
          reason: a.reason,
          decidedAt: a.decided_at,
          expiresAt: a.expires_at,
          payload: a.request_payload,
        })),
        payments,
        refunds,
        invoices: invoices.map((inv) => ({
          id: inv.id,
          code: inv.code,
          invoiceType: inv.invoice_type,
          totalAmount: inv.total_amount,
          issuedAt: inv.issued_at,
        })),
        audits: audits.map((a) => ({
          id: a.id,
          action: a.action,
          actor: a.actor,
          occurredAt: a.occurred_at,
        })),
        ...(permissions
          ? {
              capabilities: {
                canReceive: permissions.includes('UC25'),
                canQc: permissions.some((p) => ['UC25', 'UC27', 'UC28'].includes(p)),
                canDecideStandard: permissions.includes('UC51'),
                canDecideException: permissions.includes('UC57'),
                canAdjustInvoice: permissions.includes('UC22'),
                canRefund: permissions.includes('UC42'),
              },
            }
          : {}),
      };
    });
  }

  async staffDetail(token: string | null, actor: string, id: string) {
    const returnId = parsePositiveBigint(id, 'ID yêu cầu đổi trả');
    const perms = await this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const auth = await this.authorizeStaffOnClient(
        client,
        token,
        actor,
        STAFF_READ_PERMISSIONS,
      );
      return auth.permissions;
    });
    return this.loadDetailView(returnId, perms);
  }

  async receiveReturn(
    token: string | null,
    actor: string,
    id: string,
    input: ReceiveReturnDto,
    idempotencyKey: string,
  ) {
    const returnId = parsePositiveBigint(id, 'ID yêu cầu đổi trả');
    const operationKey = parseUuidKey(idempotencyKey, 'UC25_RECEIVE');
    const conditionNote = input.conditionNote.trim();
    const evidenceUrl = this.validateEvidenceUrl(input.evidenceUrl);
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          returnId,
          proofValid: input.proofValid,
          frameNumber: input.frameNumber?.trim() ?? null,
          conditionNote,
          evidenceUrl,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC25']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'RETURN_RECEIVED' AND entity = 'return_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      if (!input.proofValid) {
        throw new ConflictException(
          'Chứng từ hoặc hàng thực nhận không khớp; không thể ghi nhận tiếp nhận.',
        );
      }

      const hint = (
        await client.query<{ order_id: string }>(
          'SELECT order_id::text AS order_id FROM return_requests WHERE id = $1',
          [returnId],
        )
      ).rows[0];
      if (!hint) {
        throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
      }

      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        hint.order_id,
        true,
      );
      const returnRow = returns.find((r) => r.id === returnId);
      const item = returnRow ? items.find((i) => i.id === returnRow.order_item_id) : undefined;
      if (!returnRow || !item) {
        throw new NotFoundException('Không tìm thấy dòng đổi trả.');
      }

      if (returnRow.received_at !== null) {
        throw new ConflictException('Hàng đổi trả cho yêu cầu này đã được tiếp nhận trước đó.');
      }
      if (!['REQUESTED', 'APPROVED'].includes(returnRow.status)) {
        throw new ConflictException(
          `Trạng thái ${returnRow.status} không cho phép tiếp nhận hàng đổi trả.`,
        );
      }
      if (item.product_kind === 'VEHICLE' && input.frameNumber !== undefined) {
        if (
          !item.frame_number ||
          input.frameNumber.trim().toUpperCase() !== item.frame_number.trim().toUpperCase()
        ) {
          throw new ConflictException('Số khung kiểm tra thực tế không khớp xe trên đơn hàng.');
        }
      }

      const qtyToQuarantine =
        returnRow.status === 'APPROVED' && returnRow.approved_qty
          ? returnRow.approved_qty
          : returnRow.requested_qty;
      const unitCost = this.policy.unitCogsForItem(item);

      await this.inventoryReturn.receiveReturnIntoQuarantineOnClient(client, {
        returnRequestId: returnId,
        orderId: order.id,
        orderItemId: item.id,
        productId: item.product_id,
        productKind: item.product_kind,
        quantity: qtyToQuarantine,
        vehicleUnitId: returnRow.vehicle_unit_id,
        unitCost,
        actorUserId: actor,
        operationKey: `return-receive:${returnId}`,
      });

      const nextStatus =
        returnRow.status === 'REQUESTED' ? 'RECEIVED_PENDING_APPROVAL' : returnRow.status;

      let approvalId = returnRow.approval_id;
      if (nextStatus === 'RECEIVED_PENDING_APPROVAL' && !approvalId && order.within_window) {
        const preview = this.policy.calculateReturnAmounts(
          order,
          items,
          returns,
          item,
          returnRow.requested_qty,
          'RESTOCKABLE',
        );
        const approval = await client.query<{ id: string }>(
          `INSERT INTO approval_requests(
             approval_type, ref_type, ref_id, requested_by, requested_amount,
             status, requested_version, request_payload, expires_at
           ) VALUES (
             'RETURN_STANDARD', 'return_requests', $1, $2, $3,
             'SUBMITTED', 1, $4::jsonb,
             $5::timestamptz + ($6::int * interval '1 day')
           )
           RETURNING id::text AS id`,
          [
            returnId,
            actor,
            (Number(preview.netReturnAmount) + Number(preview.taxReturnAmount)).toFixed(2),
            JSON.stringify({
              returnCode: returnRow.code,
              orderId: order.id,
              orderCode: order.code,
              orderItemId: item.id,
              requestedQty: returnRow.requested_qty,
              conditionNote,
            }),
            order.effective_delivered_at!.toISOString(),
            order.return_window_days,
          ],
        );
        approvalId = approval.rows[0].id;
      }

      await client.query(
        `UPDATE return_requests
         SET status = $2,
             qc_status = 'PENDING',
             received_at = now(),
             evidence_url = COALESCE($3, evidence_url),
             approval_id = COALESCE($4, approval_id)
         WHERE id = $1`,
        [returnId, nextStatus, evidenceUrl, approvalId],
      );

      const result = {
        returnRequestId: returnId,
        code: returnRow.code,
        status: nextStatus,
        qcStatus: 'PENDING',
        quarantinedQty: qtyToQuarantine,
        approvalId,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'RETURN_RECEIVED', 'return_requests', $2, $3::jsonb)`,
        [
          actor,
          returnId,
          JSON.stringify({ operationKey, fingerprint, conditionNote, result }),
        ],
      );

      return result;
    });
  }

  async escalateException(
    token: string | null,
    actor: string,
    id: string,
    input: EscalateReturnExceptionDto,
    idempotencyKey: string,
  ) {
    const returnId = parsePositiveBigint(id, 'ID yêu cầu đổi trả');
    const operationKey = parseUuidKey(idempotencyKey, 'UC25_RETURN_EXCEPTION');
    const evidenceUrl = this.validateEvidenceUrl(input.evidenceUrl);
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          returnId,
          reason: input.reason,
          evidenceUrl,
          costResponsibility: input.costResponsibility ?? 'STORE_ABSORBED',
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC25', 'UC51']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'RETURN_EXCEPTION_REQUESTED' AND entity = 'return_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const hint = (
        await client.query<{ order_id: string }>(
          'SELECT order_id::text AS order_id FROM return_requests WHERE id = $1',
          [returnId],
        )
      ).rows[0];
      if (!hint) {
        throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
      }

      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        hint.order_id,
        true,
      );
      const returnRow = returns.find((r) => r.id === returnId);
      const item = returnRow ? items.find((i) => i.id === returnRow.order_item_id) : undefined;
      if (!returnRow || !item) {
        throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
      }
      if (!['REQUESTED', 'RECEIVED_PENDING_APPROVAL'].includes(returnRow.status)) {
        throw new ConflictException(
          'Chỉ được trình duyệt ngoại lệ UC57 khi yêu cầu đổi trả chưa hoàn tất phê duyệt.',
        );
      }

      const existingApprovals = (
        await client.query<{ id: string; approval_type: string; status: string }>(
          `SELECT id::text AS id, approval_type, status
           FROM approval_requests
           WHERE ref_type = 'return_requests' AND ref_id = $1
           ORDER BY id ASC
           FOR UPDATE`,
          [returnId],
        )
      ).rows;

      if (
        existingApprovals.some(
          (a) => a.approval_type === 'RETURN_EXCEPTION' && a.status === 'SUBMITTED',
        )
      ) {
        throw new ConflictException('Yêu cầu này đã trình ngoại lệ cho Owner chờ xử lý.');
      }

      const pendingStandardIds = existingApprovals
        .filter((a) => a.approval_type === 'RETURN_STANDARD' && a.status === 'SUBMITTED')
        .map((a) => a.id);
      if (pendingStandardIds.length) {
        await client.query(
          `UPDATE approval_requests
           SET status = 'SUPERSEDED',
               reason = 'Chuyển Owner duyệt ngoại lệ UC57.'
           WHERE id = ANY($1::bigint[])`,
          [pendingStandardIds],
        );
      }

      const preview = this.policy.calculateReturnAmounts(
        order,
        items,
        returns,
        item,
        returnRow.requested_qty,
        'RESTOCKABLE',
      );
      const estimatedTotal = (
        Number(preview.netReturnAmount) + Number(preview.taxReturnAmount)
      ).toFixed(2);

      const approval = await client.query<{ id: string }>(
        `INSERT INTO approval_requests(
           approval_type, ref_type, ref_id, requested_by, requested_amount,
           status, requested_version, request_payload, expires_at
         ) VALUES (
           'RETURN_EXCEPTION', 'return_requests', $1, $2, $3,
           'SUBMITTED', 1, $4::jsonb, now() + interval '14 days'
         )
         RETURNING id::text AS id`,
        [
          returnId,
          actor,
          estimatedTotal,
          JSON.stringify({
            returnCode: returnRow.code,
            orderId: order.id,
            orderCode: order.code,
            orderItemId: item.id,
            requestedQty: returnRow.requested_qty,
            withinReturnWindow: order.within_window,
            returnWindowDays: order.return_window_days,
            outOfPolicyReason: input.reason,
            costResponsibility: input.costResponsibility ?? 'STORE_ABSORBED',
            evidenceUrl: evidenceUrl ?? returnRow.evidence_url,
          }),
        ],
      );
      const approvalId = approval.rows[0].id;

      await client.query(
        `UPDATE return_requests
         SET approval_id = $2,
             evidence_url = COALESCE($3, evidence_url)
         WHERE id = $1`,
        [returnId, approvalId, evidenceUrl],
      );

      const result = {
        returnRequestId: returnId,
        approvalId,
        approvalType: 'RETURN_EXCEPTION',
        status: 'SUBMITTED',
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'RETURN_EXCEPTION_REQUESTED', 'return_requests', $2, $3::jsonb)`,
        [actor, returnId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async recordQc(
    token: string | null,
    actor: string,
    id: string,
    input: RecordReturnQcDto,
    idempotencyKey: string,
  ) {
    const returnId = parsePositiveBigint(id, 'ID yêu cầu đổi trả');
    const operationKey = parseUuidKey(idempotencyKey, 'UC25_QC');
    const qcNote = input.qcNote.trim();
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ actor, returnId, disposition: input.disposition, qcNote }))
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC25', 'UC27', 'UC28']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'RETURN_QC_COMPLETED' AND entity = 'return_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const hint = (
        await client.query<{ order_id: string }>(
          'SELECT order_id::text AS order_id FROM return_requests WHERE id = $1',
          [returnId],
        )
      ).rows[0];
      if (!hint) {
        throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
      }

      const { order, items, returns } = await this.policy.lockOrderTreeForReturn(
        client,
        hint.order_id,
        true,
      );
      const returnRow = returns.find((r) => r.id === returnId);
      const item = returnRow ? items.find((i) => i.id === returnRow.order_item_id) : undefined;
      if (!returnRow || !item) {
        throw new NotFoundException('Không tìm thấy yêu cầu đổi trả.');
      }

      if (
        returnRow.status !== 'APPROVED' ||
        returnRow.received_at === null ||
        returnRow.qc_status !== 'PENDING' ||
        !returnRow.approved_qty
      ) {
        throw new ConflictException(
          'Yêu cầu đổi trả phải đã được duyệt, đã tiếp nhận vật lý và đang chờ QC.',
        );
      }

      if (!returnRow.approval_id) {
        throw new ConflictException('Thiếu quyết định phê duyệt hợp lệ trước khi kết luận QC.');
      }

      const approval = (
        await client.query<{
          id: string;
          approval_type: string;
          status: string;
          approver_id: string | null;
          requested_by: string;
        }>(
          `SELECT id::text AS id,
                  approval_type,
                  status,
                  approver_id::text AS approver_id,
                  requested_by::text AS requested_by
           FROM approval_requests
           WHERE id = $1
           FOR UPDATE`,
          [returnRow.approval_id],
        )
      ).rows[0];

      if (
        !approval ||
        approval.status !== 'APPROVED' ||
        !approval.approver_id ||
        approval.approver_id === approval.requested_by
      ) {
        throw new ConflictException('Chứng từ phê duyệt đổi trả không hợp lệ.');
      }

      const approvedQty = returnRow.approved_qty;
      let result: Record<string, unknown>;

      if (input.disposition === 'REJECT_RETURN') {
        await this.inventoryReturn.releaseReturnQuarantineOutOnClient(client, {
          returnRequestId: returnId,
          orderItemId: item.id,
          productId: item.product_id,
          productKind: item.product_kind,
          quantity: approvedQty,
          vehicleUnitId: returnRow.vehicle_unit_id,
          unitCost: this.policy.unitCogsForItem(item),
          actorUserId: actor,
          operationKey: `return-qc-reject:${returnId}`,
        });

        await client.query(
          `UPDATE return_requests
           SET status = 'REJECTED',
               qc_status = 'FAILED',
               approved_qty = 0,
               inspected_at = now()
           WHERE id = $1`,
          [returnId],
        );

        result = {
          returnRequestId: returnId,
          code: returnRow.code,
          status: 'REJECTED',
          qcStatus: 'FAILED',
          disposition: input.disposition,
        };
      } else {
        if (
          input.disposition === 'UNSELLABLE' &&
          approval.approval_type !== 'RETURN_EXCEPTION'
        ) {
          throw new ConflictException(
            'Hàng đổi trả hư hỏng / không đạt chuẩn bán lại cần có phê duyệt ngoại lệ Owner UC57.',
          );
        }

        const amounts = this.policy.calculateReturnAmounts(
          order,
          items,
          returns,
          item,
          approvedQty,
          input.disposition,
        );

        await this.inventoryReturn.completeReturnQcOnClient(client, {
          productId: item.product_id,
          productKind: item.product_kind,
          quantity: approvedQty,
          vehicleUnitId: returnRow.vehicle_unit_id,
          unitCost: amounts.unitCost,
          disposition: input.disposition,
        });

        await client.query(
          `UPDATE return_requests
           SET status = 'COMPLETED',
               qc_status = 'PASSED',
               inspected_at = now(),
               completed_at = GREATEST(clock_timestamp(), $5::timestamptz),
               net_return_amount = $2,
               tax_return_amount = $3,
               cogs_reversal_amount = $4
           WHERE id = $1`,
          [
            returnId,
            amounts.netReturnAmount,
            amounts.taxReturnAmount,
            amounts.cogsReversalAmount,
            order.effective_delivered_at!.toISOString(),
          ],
        );

        await this.policy.voidActiveWarrantiesOnReturnClient(
          client,
          item.id,
          returnRow.vehicle_unit_id,
        );

        const totalOrderedQty = items.reduce((sum, it) => sum + it.quantity, 0);
        const totalCompletedReturnQty = returns.reduce(
          (sum, r) => sum + (r.id === returnId ? approvedQty : r.status === 'COMPLETED' ? (r.approved_qty ?? 0) : 0),
          0,
        );

        if (totalCompletedReturnQty >= totalOrderedQty) {
          await client.query(
            `UPDATE orders
             SET status = 'RETURNED', version = version + 1
             WHERE id = $1`,
            [order.id],
          );
        } else {
          await client.query('UPDATE orders SET version = version + 1 WHERE id = $1', [
            order.id,
          ]);
        }

        result = {
          returnRequestId: returnId,
          code: returnRow.code,
          status: 'COMPLETED',
          qcStatus: 'PASSED',
          disposition: input.disposition,
          approvedQty,
          netReturnAmount: amounts.netReturnAmount,
          taxReturnAmount: amounts.taxReturnAmount,
          cogsReversalAmount: amounts.cogsReversalAmount,
        };
      }

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'RETURN_QC_COMPLETED', 'return_requests', $2, $3::jsonb)`,
        [actor, returnId, JSON.stringify({ operationKey, fingerprint, qcNote, result })],
      );

      return result;
    });
  }
}
