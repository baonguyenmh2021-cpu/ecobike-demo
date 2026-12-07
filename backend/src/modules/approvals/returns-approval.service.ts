import { createHash } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import type { ReturnDecisionDto } from '../returns/returns.dto';
import {
  parsePositiveBigint,
  parseUuidKey,
  ReturnsPolicyService,
} from '../returns/returns-policy.service';

@Injectable()
export class ReturnsApprovalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly policy: ReturnsPolicyService,
  ) {}

  async listForManager(
    token: string | null,
    actor: string,
    page: number,
    status: string,
  ) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC51');
      await this.policy.resolveActiveEmployee(client, actor, false);

      const res = await client.query<{ total: number; items: unknown[] }>(
        `WITH filtered AS (
           SELECT r.id,
                  r.code,
                  o.code AS order_code,
                  oi.sku_snapshot,
                  oi.name_snapshot,
                  r.request_type,
                  r.requested_qty,
                  r.approved_qty,
                  r.status,
                  r.qc_status,
                  r.reason,
                  r.received_at,
                  a.id AS approval_id,
                  a.approval_type,
                  a.status AS approval_status,
                  u.username AS requester_name
           FROM return_requests r
           JOIN orders o ON o.id = r.order_id
           JOIN order_items oi ON oi.id = r.order_item_id
           LEFT JOIN approval_requests a ON a.id = r.approval_id
           LEFT JOIN users u ON u.id = a.requested_by
           WHERE ($1::text = '' OR r.status = $1)
             AND (a.approval_type IS NULL OR a.approval_type = 'RETURN_STANDARD')
         )
         SELECT (SELECT count(*)::int FROM filtered) AS total,
                COALESCE(
                  (
                    SELECT json_agg(row ORDER BY row.id::bigint DESC)
                    FROM (
                      SELECT id::text AS id,
                             code,
                             order_code AS "orderCode",
                             sku_snapshot AS sku,
                             name_snapshot AS "productName",
                             request_type AS "requestType",
                             requested_qty AS "requestedQty",
                             approved_qty AS "approvedQty",
                             status,
                             qc_status AS "qcStatus",
                             reason,
                             received_at AS "receivedAt",
                             approval_id::text AS "approvalId",
                             approval_type AS "approvalType",
                             approval_status AS "approvalStatus",
                             requester_name AS "requesterName"
                      FROM filtered
                      ORDER BY filtered.id DESC
                      LIMIT 20 OFFSET $2
                    ) row
                  ),
                  '[]'::json
                ) AS items`,
        [status, (page - 1) * 20],
      );

      return {
        page,
        pageSize: 20,
        total: res.rows[0]?.total ?? 0,
        items: res.rows[0]?.items ?? [],
      };
    });
  }

  private async verifyNonSelfApprovalOnClient(
    client: PoolClient,
    returnId: string,
    actor: string,
    requestedByFromApproval: string | null,
  ): Promise<string | null> {
    if (requestedByFromApproval && requestedByFromApproval === actor) {
      throw new ForbiddenException('Không được tự duyệt yêu cầu đổi trả của chính mình.');
    }

    const actorLogs = (
      await client.query<{ user_id: string | null; action: string }>(
        `SELECT user_id::text AS user_id, action
         FROM audit_logs
         WHERE entity = 'return_requests'
           AND entity_id = $1
           AND action IN ('RETURN_REQUESTED', 'RETURN_RECEIVED')
         ORDER BY id ASC`,
        [returnId],
      )
    ).rows;

    for (const log of actorLogs) {
      if (log.user_id === actor) {
        throw new ForbiddenException('Không được tự duyệt yêu cầu đổi trả do chính bạn tạo hoặc tiếp nhận.');
      }
    }

    return (
      requestedByFromApproval ??
      actorLogs.find((l) => l.user_id !== null && l.user_id !== actor)?.user_id ??
      null
    );
  }

  async decideStandardReturn(
    token: string | null,
    actor: string,
    id: string,
    input: ReturnDecisionDto,
    idempotencyKey: string,
  ) {
    const returnId = parsePositiveBigint(id, 'ID yêu cầu đổi trả');
    const operationKey = parseUuidKey(idempotencyKey, 'UC51_RETURN_DECISION');
    const reason = input.reason.trim();
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          returnId,
          decision: input.decision,
          approvedQty: input.approvedQty ?? null,
          reason,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC51');
      await this.policy.resolveActiveEmployee(client, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'RETURN_DECIDED' AND entity = 'return_requests'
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

      // Canonical lock order: orders -> order_items -> return_requests -> approval_requests -> inventory.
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
          `Trạng thái ${returnRow.status} không còn ở bước chờ Manager quyết định.`,
        );
      }

      const approvals = (
        await client.query<{
          id: string;
          approval_type: string;
          status: string;
          requested_by: string;
        }>(
          `SELECT id::text AS id, approval_type, status, requested_by::text AS requested_by
           FROM approval_requests
           WHERE ref_type = 'return_requests' AND ref_id = $1
           ORDER BY id ASC
           FOR UPDATE`,
          [returnId],
        )
      ).rows;

      const exceptionPending = approvals.find(
        (a) => a.approval_type === 'RETURN_EXCEPTION' && a.status === 'SUBMITTED',
      );
      if (exceptionPending) {
        throw new ConflictException(
          'Yêu cầu đổi trả này đang trình ngoại lệ; chỉ Owner có quyền quyết định qua UC57.',
        );
      }

      const pendingStandard = approvals.find(
        (a) => a.approval_type === 'RETURN_STANDARD' && a.status === 'SUBMITTED',
      );
      const fallbackRequester = await this.verifyNonSelfApprovalOnClient(
        client,
        returnId,
        actor,
        pendingStandard?.requested_by ?? null,
      );

      let approvedQty = 0;
      if (input.decision === 'APPROVED') {
        if (!order.within_window) {
          throw new ConflictException(
            `Đổi trả vượt quá hạn chính sách thông thường (${order.return_window_days} ngày); cần từ chối hoặc trình Owner duyệt ngoại lệ UC57.`,
          );
        }

        approvedQty = input.approvedQty ?? returnRow.requested_qty;
        if (approvedQty < 1 || approvedQty > returnRow.requested_qty) {
          throw new ConflictException(
            `Số lượng duyệt (${approvedQty}) phải nằm trong khoảng 1..${returnRow.requested_qty}.`,
          );
        }
        const maxRemaining = this.policy.remainingItemQty(item, returns, returnId);
        if (approvedQty > maxRemaining) {
          throw new ConflictException(
            `Số lượng duyệt vượt phần chưa trả còn lại của dòng hàng (${maxRemaining}).`,
          );
        }
        if (item.product_kind === 'VEHICLE' && approvedQty !== 1) {
          throw new ConflictException('Dòng xe có số khung chỉ được duyệt số lượng 1.');
        }
      }

      let approvalId: string | null = pendingStandard?.id ?? null;
      if (pendingStandard) {
        await client.query(
          `UPDATE approval_requests
           SET status = $2::varchar(24),
               approver_id = $3,
               reason = $4,
               decided_at = now()
           WHERE id = $1`,
          [pendingStandard.id, input.decision, actor, reason],
        );
      } else if (fallbackRequester) {
        const preview = this.policy.calculateReturnAmounts(
          order,
          items,
          returns,
          item,
          approvedQty > 0 ? approvedQty : returnRow.requested_qty,
          'RESTOCKABLE',
        );
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO approval_requests(
             approval_type, ref_type, ref_id, requested_by, approver_id,
             requested_amount, status, reason, decided_at, requested_version, request_payload
           ) VALUES (
             'RETURN_STANDARD', 'return_requests', $1, $2, $3,
             $4, $5::varchar(24), $6, now(), 1, $7::jsonb
           )
           RETURNING id::text AS id`,
          [
            returnId,
            fallbackRequester,
            actor,
            (Number(preview.netReturnAmount) + Number(preview.taxReturnAmount)).toFixed(2),
            input.decision,
            reason,
            JSON.stringify({
              returnCode: returnRow.code,
              orderId: order.id,
              orderCode: order.code,
              approvedQty,
            }),
          ],
        );
        approvalId = inserted.rows[0].id;
      } else if (input.decision === 'APPROVED') {
        throw new ConflictException(
          'Yêu cầu của khách mua nhanh cần nhân viên bán hàng tiếp nhận hoặc xác minh trước khi Manager phê duyệt.',
        );
      }

      await this.policy.reconcileQuarantineOnDecision(client, {
        returnRow,
        item,
        decision: input.decision,
        approvedQty,
        actorUserId: actor,
        decisionKey: operationKey,
      });

      const nextStatus = input.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
      await client.query(
        `UPDATE return_requests
         SET status = $2,
             approved_qty = $3,
             approval_id = COALESCE($4, approval_id)
         WHERE id = $1`,
        [returnId, nextStatus, approvedQty, approvalId],
      );

      const result = {
        returnRequestId: returnId,
        code: returnRow.code,
        status: nextStatus,
        approvedQty,
        approvalId,
        decidedBy: actor,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'RETURN_DECIDED', 'return_requests', $2, $3::jsonb)`,
        [actor, returnId, JSON.stringify({ operationKey, fingerprint, reason, result })],
      );

      return result;
    });
  }
}
