import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { ReturnsPolicyService } from '../returns/returns-policy.service';
import { AfterSalesExceptionDecisionDto } from '../warranties/warranties.dto';
import {
  parsePositiveBigint,
  parseUuidKey,
  WarrantiesPolicyService,
} from '../warranties/warranties-policy.service';

type CostResponsibility = 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';

function parseResponsibility(value: unknown): CostResponsibility {
  if (
    value === 'STORE_ABSORBED' ||
    value === 'CUSTOMER_SHARED' ||
    value === 'MANUFACTURER_DEFECT'
  ) {
    return value;
  }
  return 'STORE_ABSORBED';
}

@Injectable()
export class AfterSalesExceptionsService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly returnsPolicy: ReturnsPolicyService,
    private readonly warrantiesPolicy: WarrantiesPolicyService,
  ) {}

  private async verifyOwnerOnClient(client: PoolClient, token: string | null, actor: string) {
    await this.sessions.requirePermissionOnClient(client, token, actor, 'UC57');
    const ownerRow = await client.query<{ id: string }>(
      `SELECT u.id::text AS id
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
    if (!ownerRow.rowCount) {
      throw new ForbiddenException(
        'Chỉ Owner đang hoạt động với phiên đầy đủ mới có quyền duyệt ngoại lệ hậu mãi UC57.',
      );
    }
  }

  private async verifyNonSelfApprovalOnClient(
    client: PoolClient,
    refType: 'return_requests' | 'warranty_requests',
    refId: string,
    actor: string,
    requestedBy: string,
  ) {
    if (requestedBy === actor) {
      throw new ForbiddenException('Owner không được tự duyệt ngoại lệ do chính mình trình.');
    }

    const actions =
      refType === 'return_requests'
        ? ['RETURN_REQUESTED', 'RETURN_RECEIVED', 'RETURN_EXCEPTION_REQUESTED']
        : [
            'WARRANTY_REQUEST_SUBMITTED',
            'WARRANTY_RECEIVED',
            'WARRANTY_ASSESSED',
            'WARRANTY_EXCEPTION_REQUESTED',
          ];

    const actorAudit = await client.query<{ action: string }>(
      `SELECT action
       FROM audit_logs
       WHERE entity = $1
         AND entity_id = $2
         AND user_id = $3
         AND action = ANY($4::text[])
       ORDER BY id ASC
       LIMIT 1`,
      [refType, refId, actor, actions],
    );
    if (actorAudit.rowCount) {
      throw new ForbiddenException(
        'Không được tự duyệt ngoại lệ cho hồ sơ hậu mãi do chính bạn lập hoặc kiểm tra.',
      );
    }
  }

  async list(
    token: string | null,
    actor: string,
    page: number,
    type: string,
    status: string,
  ) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.verifyOwnerOnClient(client, token, actor);

      const res = await client.query<{ total: number; items: unknown[] }>(
        `WITH filtered AS (
           SELECT a.id,
                  a.approval_type,
                  a.ref_type,
                  a.ref_id,
                  a.requested_amount,
                  a.status,
                  a.reason,
                  a.decided_at,
                  a.created_at,
                  a.expires_at,
                  (a.expires_at IS NOT NULL AND a.expires_at <= clock_timestamp()) AS expired,
                  req_u.username AS requester_name,
                  app_u.username AS approver_name,
                  COALESCE(rr.code, wr.code) AS ref_code,
                  COALESCE(rr.status, wr.status) AS ref_status,
                  wr.eligibility_status,
                  COALESCE(ro.code, '') AS order_code,
                  COALESCE(roi.sku_snapshot, wp.sku, '') AS sku,
                  COALESCE(roi.name_snapshot, wp.name, '') AS product_name,
                  wvu.frame_number,
                  COALESCE(
                    dec_log.after_json->>'costResponsibility',
                    a.request_payload->>'costResponsibility',
                    'STORE_ABSORBED'
                  ) AS cost_responsibility,
                  a.request_payload->>'outOfPolicyReason' AS out_of_policy_reason
           FROM approval_requests a
           JOIN users req_u ON req_u.id = a.requested_by
           LEFT JOIN users app_u ON app_u.id = a.approver_id
           LEFT JOIN return_requests rr
             ON a.ref_type = 'return_requests' AND rr.id = a.ref_id
           LEFT JOIN orders ro ON ro.id = rr.order_id
           LEFT JOIN order_items roi ON roi.id = rr.order_item_id
           LEFT JOIN warranty_requests wr
             ON a.ref_type = 'warranty_requests' AND wr.id = a.ref_id
           LEFT JOIN vehicle_units wvu ON wvu.id = wr.vehicle_unit_id
           LEFT JOIN products wp ON wp.id = wvu.product_id
           LEFT JOIN LATERAL (
             SELECT al.after_json
             FROM audit_logs al
             WHERE al.action = 'AFTER_SALES_EXCEPTION_DECIDED'
               AND al.entity = 'approval_requests'
               AND al.entity_id = a.id
             ORDER BY al.id DESC
             LIMIT 1
           ) dec_log ON true
           WHERE a.approval_type IN ('RETURN_EXCEPTION', 'WARRANTY_EXCEPTION')
             AND ($1::text = '' OR a.approval_type = $1)
             AND ($2::text = '' OR a.status = $2)
         )
         SELECT (SELECT count(*)::int FROM filtered) AS total,
                COALESCE(
                  (
                    SELECT json_agg(row ORDER BY row.sort_id DESC)
                    FROM (
                      SELECT id AS sort_id,
                             id::text AS id,
                             approval_type AS "approvalType",
                             ref_type AS "refType",
                             ref_id::text AS "refId",
                             ref_code AS "refCode",
                             ref_status AS "refStatus",
                             eligibility_status AS "eligibilityStatus",
                             NULLIF(order_code, '') AS "orderCode",
                             sku,
                             product_name AS "productName",
                             frame_number AS "frameNumber",
                             requested_amount::text AS "requestedAmount",
                             status,
                             expired,
                             requester_name AS "requesterName",
                             approver_name AS "approverName",
                             reason,
                             cost_responsibility AS "costResponsibility",
                             out_of_policy_reason AS "outOfPolicyReason",
                             decided_at AS "decidedAt",
                             created_at AS "createdAt",
                             expires_at AS "expiresAt"
                      FROM filtered
                      ORDER BY filtered.id DESC
                      LIMIT 20 OFFSET $3
                    ) row
                  ),
                  '[]'::json
                ) AS items`,
        [type, status, (page - 1) * 20],
      );

      return {
        page,
        pageSize: 20,
        total: res.rows[0]?.total ?? 0,
        items: res.rows[0]?.items ?? [],
      };
    });
  }

  async detail(token: string | null, actor: string, id: string) {
    const approvalId = parsePositiveBigint(id, 'ID hồ sơ ngoại lệ');
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.verifyOwnerOnClient(client, token, actor);

      const row = (
        await client.query<{
          id: string;
          approval_type: string;
          ref_type: string;
          ref_id: string;
          requested_by: string;
          requester_name: string;
          approver_id: string | null;
          approver_name: string | null;
          requested_amount: string | null;
          status: string;
          reason: string | null;
          decided_at: Date | null;
          requested_version: number;
          request_payload: Record<string, unknown> | null;
          created_at: Date;
          expires_at: Date | null;
          expired: boolean;
        }>(
          `SELECT a.id::text AS id,
                  a.approval_type,
                  a.ref_type,
                  a.ref_id::text AS ref_id,
                  a.requested_by::text AS requested_by,
                  req_u.username AS requester_name,
                  a.approver_id::text AS approver_id,
                  app_u.username AS approver_name,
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
           JOIN users req_u ON req_u.id = a.requested_by
           LEFT JOIN users app_u ON app_u.id = a.approver_id
           WHERE a.id = $1
             AND a.approval_type IN ('RETURN_EXCEPTION', 'WARRANTY_EXCEPTION')`,
          [approvalId],
        )
      ).rows[0];
      if (!row) {
        throw new NotFoundException('Không tìm thấy hồ sơ ngoại lệ hậu mãi.');
      }

      const decAudit = (
        await client.query<{ after_json: Record<string, unknown> }>(
          `SELECT after_json
           FROM audit_logs
           WHERE action = 'AFTER_SALES_EXCEPTION_DECIDED'
             AND entity = 'approval_requests'
             AND entity_id = $1
           ORDER BY id DESC
           LIMIT 1`,
          [approvalId],
        )
      ).rows[0]?.after_json;

      let returnContext: Record<string, unknown> | null = null;
      let warrantyContext: Record<string, unknown> | null = null;

      if (row.ref_type === 'return_requests') {
        const ret = (
          await client.query<{
            id: string;
            code: string;
            order_id: string;
            order_code: string;
            sku: string;
            product_name: string;
            request_type: string;
            requested_qty: number;
            approved_qty: number | null;
            status: string;
            qc_status: string | null;
            reason: string;
            evidence_url: string | null;
            received_at: Date | null;
          }>(
            `SELECT rr.id::text AS id,
                    rr.code,
                    rr.order_id::text AS order_id,
                    o.code AS order_code,
                    oi.sku_snapshot AS sku,
                    oi.name_snapshot AS product_name,
                    rr.request_type,
                    rr.requested_qty,
                    rr.approved_qty,
                    rr.status,
                    rr.qc_status,
                    rr.reason,
                    rr.evidence_url,
                    rr.received_at
             FROM return_requests rr
             JOIN orders o ON o.id = rr.order_id
             JOIN order_items oi ON oi.id = rr.order_item_id
             WHERE rr.id = $1`,
            [row.ref_id],
          )
        ).rows[0];
        if (ret) {
          returnContext = {
            id: ret.id,
            code: ret.code,
            orderId: ret.order_id,
            orderCode: ret.order_code,
            sku: ret.sku,
            productName: ret.product_name,
            requestType: ret.request_type,
            requestedQty: ret.requested_qty,
            approvedQty: ret.approved_qty,
            status: ret.status,
            qcStatus: ret.qc_status,
            reason: ret.reason,
            evidenceUrl: ret.evidence_url,
            receivedAt: ret.received_at,
          };
        }
      } else if (row.ref_type === 'warranty_requests') {
        const wr = (
          await client.query<{
            id: string;
            code: string;
            vehicle_unit_id: string;
            frame_number: string;
            sku: string;
            product_name: string;
            status: string;
            eligibility_status: string | null;
            eligibility_reason: string | null;
            description: string;
            evidence_url: string | null;
            received_at: Date | null;
            policy_version: string | null;
            warranty_status: string | null;
            start_date: string | null;
            end_date: string | null;
            battery_warranty_end: string | null;
            motor_warranty_end: string | null;
          }>(
            `SELECT wr.id::text AS id,
                    wr.code,
                    wr.vehicle_unit_id::text AS vehicle_unit_id,
                    vu.frame_number,
                    p.sku,
                    p.name AS product_name,
                    wr.status,
                    wr.eligibility_status,
                    wr.eligibility_reason,
                    wr.description,
                    wr.evidence_url,
                    wr.received_at,
                    w.policy_version,
                    w.status AS warranty_status,
                    w.start_date::text AS start_date,
                    w.end_date::text AS end_date,
                    w.battery_warranty_end::text AS battery_warranty_end,
                    w.motor_warranty_end::text AS motor_warranty_end
             FROM warranty_requests wr
             JOIN vehicle_units vu ON vu.id = wr.vehicle_unit_id
             JOIN products p ON p.id = vu.product_id
             LEFT JOIN warranties w ON w.id = wr.warranty_id
             WHERE wr.id = $1`,
            [row.ref_id],
          )
        ).rows[0];
        if (wr) {
          warrantyContext = {
            id: wr.id,
            code: wr.code,
            vehicleUnitId: wr.vehicle_unit_id,
            frameNumber: wr.frame_number,
            sku: wr.sku,
            productName: wr.product_name,
            status: wr.status,
            eligibilityStatus: wr.eligibility_status,
            eligibilityReason: wr.eligibility_reason,
            description: wr.description,
            evidenceUrl: wr.evidence_url,
            receivedAt: wr.received_at,
            policyVersion: wr.policy_version,
            warrantyStatus: wr.warranty_status,
            startDate: wr.start_date,
            endDate: wr.end_date,
            batteryWarrantyEnd: wr.battery_warranty_end,
            motorWarrantyEnd: wr.motor_warranty_end,
          };
        }
      }

      const payload = row.request_payload ?? {};
      return {
        id: row.id,
        approvalType: row.approval_type,
        refType: row.ref_type,
        refId: row.ref_id,
        requestedBy: row.requested_by,
        requesterName: row.requester_name,
        approverId: row.approver_id,
        approverName: row.approver_name,
        requestedAmount: row.requested_amount,
        status: row.status,
        expired: row.expired,
        reason: row.reason,
        decidedAt: row.decided_at,
        requestedVersion: row.requested_version,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        requestPayload: payload,
        costResponsibility:
          (typeof decAudit?.costResponsibility === 'string' ? decAudit.costResponsibility : null) ??
          (typeof payload.costResponsibility === 'string'
            ? payload.costResponsibility
            : 'STORE_ABSORBED'),
        decisionEvidence: typeof decAudit?.evidence === 'string' ? decAudit.evidence : null,
        returnRequest: returnContext,
        warrantyRequest: warrantyContext,
      };
    });
  }

  async decide(
    token: string | null,
    actor: string,
    id: string,
    input: AfterSalesExceptionDecisionDto,
    idempotencyKey: string,
  ) {
    const approvalId = parsePositiveBigint(id, 'ID hồ sơ ngoại lệ');
    const operationKey = parseUuidKey(idempotencyKey, 'UC57_EXCEPTION_DECISION');
    const reason = input.reason.trim();
    const evidence = input.evidence?.trim() || null;

    if (input.decision === 'APPROVED' && input.costResponsibility === undefined) {
      // Allow omitting only when the request already specifies a responsibility; fallback checked below.
    }

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          approvalId,
          decision: input.decision,
          reason,
          costResponsibility: input.costResponsibility ?? null,
          approvedQty: input.approvedQty ?? null,
          evidence,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.verifyOwnerOnClient(client, token, actor);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json
         FROM audit_logs
         WHERE action = 'AFTER_SALES_EXCEPTION_DECIDED'
           AND entity = 'approval_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC
         LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu quyết định khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const hint = (
        await client.query<{ approval_type: string; ref_type: string; ref_id: string }>(
          `SELECT approval_type, ref_type, ref_id::text AS ref_id
           FROM approval_requests
           WHERE id = $1
             AND approval_type IN ('RETURN_EXCEPTION', 'WARRANTY_EXCEPTION')`,
          [approvalId],
        )
      ).rows[0];
      if (!hint) {
        throw new NotFoundException('Không tìm thấy hồ sơ ngoại lệ hậu mãi.');
      }

      let result: Record<string, unknown>;
      let costResponsibility = input.costResponsibility ?? null;

      if (hint.approval_type === 'RETURN_EXCEPTION') {
        if (hint.ref_type !== 'return_requests') {
          throw new ConflictException('Hồ sơ ngoại lệ đổi trả liên kết sai loại đối tượng.');
        }
        const returnHint = (
          await client.query<{ order_id: string }>(
            'SELECT order_id::text AS order_id FROM return_requests WHERE id = $1',
            [hint.ref_id],
          )
        ).rows[0];
        if (!returnHint) {
          throw new NotFoundException('Không tìm thấy yêu cầu đổi trả gắn với hồ sơ ngoại lệ.');
        }

        // Same lock order as ReturnsService / ReturnsApprovalService:
        // orders -> order_items -> return_requests -> approval_requests -> inventory.
        const { items, returns } = await this.returnsPolicy.lockOrderTreeForReturn(
          client,
          returnHint.order_id,
          true,
        );
        const returnRow = returns.find((r) => r.id === hint.ref_id);
        const item = returnRow ? items.find((i) => i.id === returnRow.order_item_id) : undefined;
        if (!returnRow || !item) {
          throw new NotFoundException('Không tìm thấy dòng đổi trả.');
        }

        const approval = await this.lockSubmittedExceptionOnClient(client, approvalId);
        await this.verifyNonSelfApprovalOnClient(
          client,
          'return_requests',
          returnRow.id,
          actor,
          approval.requested_by,
        );

        if (!['REQUESTED', 'RECEIVED_PENDING_APPROVAL'].includes(returnRow.status)) {
          throw new ConflictException(
            `Yêu cầu đổi trả đang ở trạng thái ${returnRow.status}, không thể quyết định ngoại lệ.`,
          );
        }

        const fallbackResp = parseResponsibility(approval.request_payload?.costResponsibility);
        costResponsibility = costResponsibility ?? fallbackResp;

        let approvedQty = 0;
        if (input.decision === 'APPROVED') {
          approvedQty = input.approvedQty ?? returnRow.requested_qty;
          if (approvedQty < 1 || approvedQty > returnRow.requested_qty) {
            throw new ConflictException(
              `Số lượng duyệt ngoại lệ (${approvedQty}) phải nằm trong 1..${returnRow.requested_qty}.`,
            );
          }
          const maxRemaining = this.returnsPolicy.remainingItemQty(item, returns, returnRow.id);
          if (approvedQty > maxRemaining) {
            throw new ConflictException(
              `Số lượng duyệt vượt quá phần chưa trả còn lại (${maxRemaining}).`,
            );
          }
          if (item.product_kind === 'VEHICLE' && approvedQty !== 1) {
            throw new ConflictException('Xe có số khung chỉ được duyệt số lượng 1.');
          }
        }

        await this.returnsPolicy.reconcileQuarantineOnDecision(client, {
          returnRow,
          item,
          decision: input.decision,
          approvedQty,
          actorUserId: actor,
          decisionKey: operationKey,
        });

        await client.query(
          `UPDATE approval_requests
           SET status = $2::varchar(24),
               approver_id = $3,
               reason = $4,
               decided_at = now()
           WHERE id = $1`,
          [approvalId, input.decision, actor, reason],
        );

        const nextReturnStatus = input.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
        await client.query(
          `UPDATE return_requests
           SET status = $2,
               approved_qty = $3,
               approval_id = $4
           WHERE id = $1`,
          [returnRow.id, nextReturnStatus, approvedQty, approvalId],
        );

        result = {
          approvalId,
          approvalType: 'RETURN_EXCEPTION',
          refType: 'return_requests',
          refId: returnRow.id,
          refCode: returnRow.code,
          status: input.decision,
          returnStatus: nextReturnStatus,
          approvedQty,
          costResponsibility,
          decidedBy: actor,
        };
      } else {
        if (hint.ref_type !== 'warranty_requests') {
          throw new ConflictException('Hồ sơ ngoại lệ bảo hành liên kết sai loại đối tượng.');
        }

        // Same lock order as WarrantiesService.escalateException:
        // warranty_requests -> vehicle_units/warranties -> approval_requests.
        const { request } = await this.warrantiesPolicy.lockWarrantyClaimTree(
          client,
          hint.ref_id,
          true,
        );
        const approval = await this.lockSubmittedExceptionOnClient(client, approvalId);
        await this.verifyNonSelfApprovalOnClient(
          client,
          'warranty_requests',
          request.id,
          actor,
          approval.requested_by,
        );

        if (request.status !== 'ASSESSED' || !request.eligibility_reason?.trim()) {
          throw new ConflictException(
            'Hồ sơ bảo hành chưa có kết luận kiểm tra kỹ thuật (UC34); không thể duyệt ngoại lệ UC57.',
          );
        }

        const fallbackResp = parseResponsibility(approval.request_payload?.costResponsibility);
        costResponsibility = costResponsibility ?? fallbackResp;

        await client.query(
          `UPDATE approval_requests
           SET status = $2::varchar(24),
               approver_id = $3,
               reason = $4,
               decided_at = now()
           WHERE id = $1`,
          [approvalId, input.decision, actor, reason],
        );

        // Preserve Technical assessment (eligibility_status & eligibility_reason) verbatim.
        if (request.approval_id !== approvalId) {
          await client.query(
            `UPDATE warranty_requests
             SET approval_id = $2
             WHERE id = $1`,
            [request.id, approvalId],
          );
        }

        result = {
          approvalId,
          approvalType: 'WARRANTY_EXCEPTION',
          refType: 'warranty_requests',
          refId: request.id,
          refCode: request.code,
          status: input.decision,
          warrantyRequestStatus: request.status,
          eligibilityStatus: request.eligibility_status,
          technicalFindingPreserved: true,
          costResponsibility,
          decidedBy: actor,
        };
      }

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'AFTER_SALES_EXCEPTION_DECIDED', 'approval_requests', $2, $3::jsonb)`,
        [
          actor,
          approvalId,
          JSON.stringify({
            operationKey,
            fingerprint,
            costResponsibility,
            evidence,
            reason,
            result,
          }),
        ],
      );

      return result;
    });
  }

  private async lockSubmittedExceptionOnClient(client: PoolClient, approvalId: string) {
    const approval = (
      await client.query<{
        id: string;
        status: string;
        requested_by: string;
        request_payload: Record<string, unknown> | null;
        expired: boolean;
      }>(
        `SELECT id::text AS id,
                status,
                requested_by::text AS requested_by,
                request_payload,
                (expires_at IS NOT NULL AND expires_at <= clock_timestamp()) AS expired
         FROM approval_requests
         WHERE id = $1
         FOR UPDATE`,
        [approvalId],
      )
    ).rows[0];
    if (!approval) {
      throw new NotFoundException('Không tìm thấy yêu cầu duyệt ngoại lệ.');
    }
    if (approval.status !== 'SUBMITTED') {
      throw new ConflictException(
        `Hồ sơ ngoại lệ đã có quyết định cuối (${approval.status}); không thể sửa lại.`,
      );
    }
    if (approval.expired) {
      throw new ConflictException('Hồ sơ đề xuất ngoại lệ đã hết hạn hiệu lực.');
    }
    return approval;
  }
}

export function checkExceptionQuery(q: Record<string, string>) {
  if (
    Object.keys(q).some((k) => !['page', 'type', 'status'].includes(k)) ||
    Object.values(q).some((v) => typeof v !== 'string')
  ) {
    throw new BadRequestException('Tham số truy vấn không hợp lệ.');
  }
  if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
    throw new BadRequestException('Trang không hợp lệ.');
  }
  const type = q.type ?? '';
  if (!['', 'RETURN_EXCEPTION', 'WARRANTY_EXCEPTION'].includes(type)) {
    throw new BadRequestException('Bộ lọc loại ngoại lệ không hợp lệ.');
  }
  const status = q.status ?? '';
  if (!['', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(status)) {
    throw new BadRequestException('Bộ lọc trạng thái không hợp lệ.');
  }
  return {
    page: Number(q.page ?? '1'),
    type,
    status,
  };
}
