import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { RbacService } from '../rbac/rbac.service';
import { PosDraftsService, parsePositiveBigint, parseUuidKey } from '../orders/pos-drafts.service';
import { centsToMoney, moneyToCents } from '../promotions/promotion-quote.service';
import {
  ConfigureDiscountPolicyDto,
  CreateDiscountExceptionDto,
  DecideDiscountExceptionDto,
} from './discount-exception.dto';

interface ApprovalRequestRow {
  id: string;
  ref_id: string;
  requested_by: string;
  requester_username: string;
  approver_id: string | null;
  approver_username: string | null;
  requested_amount: string | null;
  status: string;
  reason: string | null;
  decided_at: Date | null;
  requested_version: number;
  request_payload: Record<string, unknown> | null;
  created_at: Date;
  expires_at: Date | null;
  expired: boolean;
}

@Injectable()
export class DiscountExceptionService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly rbac: RbacService,
    private readonly drafts: PosDraftsService,
  ) {}

  private async verifyOwner(client: PoolClient, token: string | null, actor: string) {
    await this.sessions.requirePermissionOnClient(client, token, actor, 'UC56');
    const roleCheck = await client.query(
      `SELECT u.id
       FROM users u
       JOIN roles r ON r.id = u.role_id
       JOIN employees e ON e.user_id = u.id
       WHERE u.id = $1
         AND u.status = 'ACTIVE'
         AND NOT u.must_change_password
         AND r.code = 'OWNER'
         AND NOT r.is_abstract
         AND e.status = 'ACTIVE'`,
      [actor],
    );
    if (!roleCheck.rowCount) {
      throw new ForbiddenException('Chỉ Owner đang hoạt động với phiên đầy đủ mới có quyền UC56.');
    }
  }

  private async verifyReadAccess(client: PoolClient, token: string | null, actor: string): Promise<{ isOwner: boolean }> {
    const session = await this.sessions.requireFullSessionOnClient(client, token, actor);
    const permissions = await this.rbac.effectivePermissions(session.role_id, client);
    const emp = await client.query("SELECT id FROM employees WHERE user_id = $1 AND status = 'ACTIVE'", [actor]);
    if (!emp.rowCount) {
      throw new ForbiddenException('Nhân viên không còn hoạt động.');
    }
    if (permissions.includes('UC56')) {
      const ownerRow = await client.query(
        `SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.id = $1 AND u.status = 'ACTIVE' AND NOT u.must_change_password AND r.code = 'OWNER' AND NOT r.is_abstract`,
        [actor],
      );
      if (ownerRow.rowCount) {
        return { isOwner: true };
      }
    }
    if (permissions.includes('UC21') || permissions.includes('UC23')) {
      return { isOwner: false };
    }
    throw new ForbiddenException('Bạn không có quyền truy cập ngoại lệ giảm giá.');
  }

  private computeRevision(row: ApprovalRequestRow, draftVersion: number, draftStatus: string, draftOrderId: string | null, quoteHash: string) {
    return createHash('sha256')
      .update(
        JSON.stringify({
          id: row.id,
          status: row.status,
          requestedAmount: row.requested_amount,
          requestedVersion: row.requested_version,
          expiresAt: row.expires_at,
          draftVersion,
          draftStatus,
          draftOrderId,
          quoteHash,
        }),
      )
      .digest('hex');
  }

  private async loadRequest(client: PoolClient, id: string, lock = false): Promise<ApprovalRequestRow> {
    const res = await client.query<ApprovalRequestRow>(
      `SELECT a.id::text AS id,
              a.ref_id::text AS ref_id,
              a.requested_by::text AS requested_by,
              ru.username AS requester_username,
              a.approver_id::text AS approver_id,
              au.username AS approver_username,
              a.requested_amount::text AS requested_amount,
              a.status,
              a.reason,
              a.decided_at,
              a.requested_version,
              a.request_payload,
              a.created_at,
              a.expires_at,
              (a.expires_at IS NOT NULL AND a.expires_at <= clock_timestamp()) AS expired
       FROM approval_requests a
       JOIN users ru ON ru.id = a.requested_by
       LEFT JOIN users au ON au.id = a.approver_id
       WHERE a.id = $1
         AND a.approval_type = 'DISCOUNT_EXCEPTION'
         AND a.ref_type = 'pos_drafts'
       ${lock ? 'FOR UPDATE OF a' : ''}`,
      [id],
    );
    if (!res.rows[0]) {
      throw new NotFoundException('Không tìm thấy yêu cầu duyệt giảm giá.');
    }
    return res.rows[0];
  }

  async readPolicy(token: string | null, actor: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.verifyReadAccess(client, token, actor);
      return this.drafts.readDiscountPolicy(client);
    });
  }

  async configurePolicy(
    token: string | null,
    actor: string,
    input: ConfigureDiscountPolicyDto,
    key: string,
  ) {
    const operationKey = parseUuidKey(key, 'UC56_POLICY');
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 1000 || /[\x00-\x1f\x7f]/.test(reason)) {
      throw new BadRequestException('Cần lý do cấu hình hợp lệ (5-1000 ký tự).');
    }

    const nextAmount =
      input.maxAmount === undefined || input.maxAmount === null || input.maxAmount === ''
        ? null
        : centsToMoney(moneyToCents(input.maxAmount));
    const nextPercent =
      input.maxPercent === undefined || input.maxPercent === null || input.maxPercent === ''
        ? null
        : centsToMoney(moneyToCents(input.maxPercent));
    if (nextPercent !== null && moneyToCents(nextPercent) > 10000n) {
      throw new BadRequestException('Hạn mức phần trăm không được vượt quá 100%.');
    }

    const payload = {
      actor,
      maxAmount: nextAmount,
      maxPercent: nextPercent,
      expectedMaxAmount: input.expectedMaxAmount ?? null,
      expectedMaxPercent: input.expectedMaxPercent ?? null,
      reason,
    };
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.verifyOwner(client, token, actor);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'DISCOUNT_POLICY_CONFIGURED' AND entity = 'system_settings' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('pos-discount-policy', 0))");
      const current = await this.drafts.readDiscountPolicy(client, true);
      const expAmt =
        input.expectedMaxAmount === undefined || input.expectedMaxAmount === null || input.expectedMaxAmount === ''
          ? null
          : centsToMoney(moneyToCents(input.expectedMaxAmount));
      const expPct =
        input.expectedMaxPercent === undefined || input.expectedMaxPercent === null || input.expectedMaxPercent === ''
          ? null
          : centsToMoney(moneyToCents(input.expectedMaxPercent));
      if (current.maxAmount !== expAmt || current.maxPercent !== expPct) {
        throw new ConflictException('Chính sách hạn mức giảm giá đã thay đổi; tải lại trước khi lưu.');
      }

      const settings: Array<[string, string | null]> = [
        ['POS_DISCOUNT_LIMIT_AMOUNT', nextAmount],
        ['POS_DISCOUNT_LIMIT_PERCENT', nextPercent],
      ];
      for (const [settingKey, settingVal] of settings) {
        if (settingVal === null) {
          await client.query('DELETE FROM system_settings WHERE setting_key = $1', [settingKey]);
        } else {
          await client.query(
            `INSERT INTO system_settings(setting_key, setting_value, updated_by, updated_at)
             VALUES ($1, $2, $3, now())
             ON CONFLICT(setting_key) DO UPDATE
             SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
            [settingKey, settingVal, actor],
          );
        }
      }

      const result = await this.drafts.readDiscountPolicy(client);
      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, before_json, after_json)
         VALUES ($1, 'DISCOUNT_POLICY_CONFIGURED', 'system_settings', $2::jsonb, $3::jsonb)`,
        [actor, JSON.stringify(current), JSON.stringify({ operationKey, fingerprint, payload, result })],
      );
      return result;
    });
  }

  async create(token: string | null, actor: string, input: CreateDiscountExceptionDto, key: string) {
    const operationKey = parseUuidKey(key, 'UC56_REQ');
    const draftId = parsePositiveBigint(input.draftId, 'Mã đơn nháp');
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 1000 || /[\x00-\x1f\x7f]/.test(reason)) {
      throw new BadRequestException('Cần lý do đề xuất hợp lệ (5-1000 ký tự).');
    }
    const validHours = input.validHours ?? 24;
    const payload = {
      actor,
      draftId,
      expectedVersion: input.expectedVersion,
      quoteHash: input.quoteHash,
      reason,
      validHours,
    };
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'DISCOUNT_EXCEPTION_REQUESTED' AND entity = 'approval_requests' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      // Lock pos_drafts BEFORE checking/inserting approval_requests to match UC56 global lock order.
      const draftRow = await this.drafts.loadDraftRow(client, draftId, true);
      if (draftRow.employee_id !== employeeId) {
        throw new ForbiddenException('Chỉ được trình duyệt ngoại lệ cho đơn nháp của chính bạn.');
      }
      if (draftRow.status !== 'OPEN' || draftRow.order_id !== null) {
        throw new ConflictException('Đơn nháp đã chốt hoặc không còn mở để trình duyệt.');
      }
      if (draftRow.version !== input.expectedVersion) {
        throw new ConflictException('Đơn nháp đã thay đổi phiên bản; tải lại trước khi trình duyệt.');
      }

      const evaluation = await this.drafts.evaluateDraftOnClient(client, draftRow, {
        lockProducts: true,
        strictPromotion: true,
      });
      if (evaluation.expired) {
        throw new ConflictException('Đơn nháp POS đã hết hạn.');
      }
      if (evaluation.items.length === 0) {
        throw new BadRequestException('Đơn nháp chưa có sản phẩm.');
      }
      if (evaluation.quoteHash !== input.quoteHash) {
        throw new ConflictException('Báo giá đơn nháp đã thay đổi; tải lại trước khi trình duyệt.');
      }
      if (!evaluation.requiresApproval) {
        throw new ConflictException('Mức giảm giá nằm trong thẩm quyền nhân viên, không cần trình duyệt ngoại lệ.');
      }

      const existing = await client.query<{ id: string; status: string; requested_version: number; request_payload: { quoteHash?: string } | null; expires_at: Date | null }>(
        `SELECT id::text AS id, status, requested_version, request_payload, expires_at
         FROM approval_requests
         WHERE approval_type = 'DISCOUNT_EXCEPTION'
           AND ref_type = 'pos_drafts'
           AND ref_id = $1
           AND (
             status IN ('SUBMITTED', 'PENDING')
             OR (status = 'APPROVED' AND (expires_at IS NULL OR expires_at > clock_timestamp()))
           )
         ORDER BY id DESC
         FOR UPDATE`,
        [draftId],
      );
      const blocking = existing.rows.find(
        (r) =>
          (r.status === 'SUBMITTED' || r.status === 'PENDING' || r.status === 'APPROVED') &&
          r.requested_version === draftRow.version &&
          r.request_payload?.quoteHash === evaluation.quoteHash,
      );
      if (blocking) {
        throw new ConflictException('Đơn nháp đã có yêu cầu duyệt đang chờ hoặc đã được duyệt cho phiên bản báo giá này.');
      }

      const requestPayload = {
        draftId: draftRow.id,
        draftVersion: draftRow.version,
        quoteHash: evaluation.quoteHash,
        subtotal: evaluation.subtotal,
        promotionId: evaluation.promotionId,
        promotionCode: evaluation.promotionCode,
        promoDiscountAmount: evaluation.promoDiscountAmount,
        manualDiscountAmount: evaluation.manualDiscountAmount,
        totalDiscountAmount: evaluation.totalDiscountAmount,
        taxAmount: evaluation.taxAmount,
        total: evaluation.total,
        items: evaluation.items.map((i) => ({
          productId: i.productId,
          sku: i.sku,
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        })),
        reason,
      };

      const inserted = await client.query<{ id: string; expires_at: Date }>(
        `INSERT INTO approval_requests(
           approval_type, ref_type, ref_id, requested_by, requested_amount,
           status, requested_version, request_payload, expires_at
         ) VALUES (
           'DISCOUNT_EXCEPTION', 'pos_drafts', $1, $2, $3,
           'SUBMITTED', $4, $5::jsonb,
           LEAST(clock_timestamp() + ($6::int * interval '1 hour'), COALESCE($7::timestamptz, clock_timestamp() + interval '7 days'))
         )
         RETURNING id::text AS id, expires_at`,
        [
          draftId,
          actor,
          evaluation.totalDiscountAmount,
          draftRow.version,
          JSON.stringify(requestPayload),
          validHours,
          draftRow.expires_at,
        ],
      );

      const result = {
        id: inserted.rows[0].id,
        draftId,
        status: 'SUBMITTED',
        requestedVersion: draftRow.version,
        requestedAmount: evaluation.totalDiscountAmount,
        quoteHash: evaluation.quoteHash,
        expiresAt: inserted.rows[0].expires_at,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'DISCOUNT_EXCEPTION_REQUESTED', 'approval_requests', $2, $3::jsonb)`,
        [actor, result.id, JSON.stringify({ operationKey, fingerprint, payload, result })],
      );
      return result;
    });
  }

  async list(token: string | null, actor: string, status: string, page: number) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { isOwner } = await this.verifyReadAccess(client, token, actor);
      const offset = (page - 1) * 20;

      const countRes = await client.query<{ total: number }>(
        `SELECT count(*)::int AS total
         FROM approval_requests a
         WHERE a.approval_type = 'DISCOUNT_EXCEPTION'
           AND a.ref_type = 'pos_drafts'
           AND ($1::boolean OR a.requested_by = $2)
           AND ($3::text = '' OR a.status = $3)`,
        [isOwner, actor, status],
      );
      const rowsRes = await client.query<{
        id: string;
        draftId: string;
        status: string;
        requestedAmount: string | null;
        requestedVersion: number;
        createdAt: Date;
        expiresAt: Date | null;
        expired: boolean;
        requester: string;
        approver: string | null;
        decidedAt: Date | null;
        draftStatus: string;
        draftVersion: number;
        draftOrderId: string | null;
        promotionCode: string | null;
        subtotal: string | null;
        total: string | null;
      }>(
        `SELECT a.id::text AS id,
                a.ref_id::text AS "draftId",
                a.status,
                a.requested_amount::text AS "requestedAmount",
                a.requested_version AS "requestedVersion",
                a.created_at AS "createdAt",
                a.expires_at AS "expiresAt",
                (a.expires_at IS NOT NULL AND a.expires_at <= clock_timestamp()) AS expired,
                ru.username AS requester,
                au.username AS approver,
                a.decided_at AS "decidedAt",
                d.status AS "draftStatus",
                d.version AS "draftVersion",
                d.order_id::text AS "draftOrderId",
                a.request_payload->>'promotionCode' AS "promotionCode",
                a.request_payload->>'subtotal' AS subtotal,
                a.request_payload->>'total' AS total
         FROM approval_requests a
         JOIN pos_drafts d ON d.id = a.ref_id
         JOIN users ru ON ru.id = a.requested_by
         LEFT JOIN users au ON au.id = a.approver_id
         WHERE a.approval_type = 'DISCOUNT_EXCEPTION'
           AND a.ref_type = 'pos_drafts'
           AND ($1::boolean OR a.requested_by = $2)
           AND ($3::text = '' OR a.status = $3)
         ORDER BY a.id DESC
         LIMIT 20 OFFSET $4`,
        [isOwner, actor, status, offset],
      );
      return {
        total: countRes.rows[0].total,
        page,
        pageSize: 20,
        isOwner,
        requests: rowsRes.rows,
      };
    });
  }

  async detail(token: string | null, actor: string, id: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { isOwner } = await this.verifyReadAccess(client, token, actor);
      const req = await this.loadRequest(client, id, false);
      if (!isOwner && req.requested_by !== actor) {
        throw new ForbiddenException('Bạn không có quyền xem yêu cầu duyệt này.');
      }
      const draftRow = await this.drafts.loadDraftRow(client, req.ref_id, false);
      const liveEval = await this.drafts.evaluateDraftOnClient(client, draftRow, {
        strictPromotion: false,
      });
      const payloadHash = typeof req.request_payload?.quoteHash === 'string' ? req.request_payload.quoteHash : '';
      const quoteChanged =
        draftRow.version !== req.requested_version || liveEval.quoteHash !== payloadHash;
      const revision = this.computeRevision(req, draftRow.version, draftRow.status, draftRow.order_id, liveEval.quoteHash);

      return {
        id: req.id,
        status: req.status,
        requestedVersion: req.requested_version,
        requestedAmount: req.requested_amount,
        requester: req.requester_username,
        approver: req.approver_username,
        decidedAt: req.decided_at,
        reason: req.reason,
        createdAt: req.created_at,
        expiresAt: req.expires_at,
        expired: req.expired,
        selfRequested: req.requested_by === actor,
        canDecide: isOwner && req.requested_by !== actor && req.status === 'SUBMITTED' && !req.expired,
        quoteChanged,
        revision,
        snapshot: req.request_payload,
        draft: {
          id: draftRow.id,
          status: draftRow.status,
          version: draftRow.version,
          orderId: draftRow.order_id,
          expired: liveEval.expired,
          subtotal: liveEval.subtotal,
          totalDiscountAmount: liveEval.totalDiscountAmount,
          total: liveEval.total,
          quoteHash: liveEval.quoteHash,
          items: liveEval.items,
        },
      };
    });
  }

  async decide(
    token: string | null,
    actor: string,
    id: string,
    input: DecideDiscountExceptionDto,
    key: string,
  ) {
    const operationKey = parseUuidKey(key, 'UC56');
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 1000 || /[\x00-\x1f\x7f]/.test(reason)) {
      throw new BadRequestException('Cần lý do quyết định hợp lệ (5-1000 ký tự).');
    }
    const validHours = input.validHours ?? 24;
    const payload = {
      actor,
      id,
      decision: input.decision,
      expectedRevision: input.expectedRevision,
      reason,
      validHours,
    };
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.verifyOwner(client, token, actor);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'DISCOUNT_EXCEPTION_DECIDED' AND entity = 'approval_requests' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa quyết định đã dùng với nội dung khác.');
        }
        return prior.rows[0].after_json.result;
      }

      // Lock pos_drafts BEFORE approval_requests to avoid deadlock with UC21/UC56 creation.
      const hint = await this.loadRequest(client, id, false);
      const draftRow = await this.drafts.loadDraftRow(client, hint.ref_id, true);
      const req = await this.loadRequest(client, id, true);

      if (req.requested_by === actor || draftRow.owner_user_id === actor) {
        throw new ForbiddenException('Không được tự duyệt yêu cầu giảm giá của chính mình.');
      }
      if (req.status !== 'SUBMITTED') {
        throw new ConflictException('Yêu cầu duyệt đã được xử lý trước đó.');
      }
      if (draftRow.status !== 'OPEN' || draftRow.order_id !== null) {
        throw new ConflictException('Đơn nháp đã chốt hoặc đã thanh toán; không thể áp ngoại lệ.');
      }

      const liveEval = await this.drafts.evaluateDraftOnClient(client, draftRow, {
        lockProducts: true,
        strictPromotion: input.decision === 'APPROVED',
      });
      const currentRevision = this.computeRevision(
        req,
        draftRow.version,
        draftRow.status,
        draftRow.order_id,
        liveEval.quoteHash,
      );
      if (currentRevision !== input.expectedRevision) {
        throw new ConflictException('Dữ liệu duyệt hoặc báo giá đã thay đổi; tải lại trước khi quyết định.');
      }

      if (req.expired || liveEval.expired) {
        throw new ConflictException('Yêu cầu duyệt hoặc đơn nháp POS đã hết hạn.');
      }
      const payloadHash = typeof req.request_payload?.quoteHash === 'string' ? req.request_payload.quoteHash : '';
      if (draftRow.version !== req.requested_version || liveEval.quoteHash !== payloadHash) {
        throw new ConflictException('Báo giá hoặc phiên bản đơn nháp đã thay đổi; cần trình duyệt lại.');
      }

      if (input.decision === 'APPROVED') {
        if (!liveEval.requiresApproval) {
          throw new ConflictException('Mức giảm hiện không còn vượt thẩm quyền.');
        }
        if (moneyToCents(liveEval.totalDiscountAmount) > moneyToCents(liveEval.subtotal)) {
          throw new ConflictException('Mức giảm vượt quá giá trị hàng hiện tại.');
        }
      }

      const updated = await client.query<{ decided_at: Date; expires_at: Date | null }>(
        `UPDATE approval_requests
         SET status = $2::varchar(24),
             approver_id = $3,
             reason = $4,
             decided_at = clock_timestamp(),
             expires_at = CASE
               WHEN $2::text = 'APPROVED' THEN LEAST(clock_timestamp() + ($5::int * interval '1 hour'), COALESCE($6::timestamptz, clock_timestamp() + interval '7 days'))
               ELSE expires_at
             END
         WHERE id = $1
         RETURNING decided_at, expires_at`,
        [id, input.decision, actor, reason, validHours, draftRow.expires_at],
      );

      const result = {
        id: req.id,
        draftId: draftRow.id,
        status: input.decision,
        requestedVersion: req.requested_version,
        requestedAmount: req.requested_amount,
        quoteHash: payloadHash,
        decidedAt: updated.rows[0].decided_at,
        expiresAt: updated.rows[0].expires_at,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, before_json, after_json)
         VALUES ($1, 'DISCOUNT_EXCEPTION_DECIDED', 'approval_requests', $2, $3::jsonb, $4::jsonb)`,
        [
          actor,
          req.id,
          JSON.stringify({ status: req.status, requestedVersion: req.requested_version }),
          JSON.stringify({ operationKey, fingerprint, payload, result }),
        ],
      );
      return result;
    });
  }
}
