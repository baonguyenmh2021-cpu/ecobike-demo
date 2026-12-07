import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { InventoryPosIssueService, type PosIssueLineInput } from '../inventory/inventory-pos-issue.service';
import { PaymentsPosService } from '../payments/payments-pos.service';
import { InvoicesService } from '../invoices/invoices.service';
import { WarrantyActivationService } from '../warranties/warranty-activation.service';
import { centsToMoney, moneyToCents } from '../promotions/promotion-quote.service';
import { PosDraftsService, parsePositiveBigint, parseUuidKey } from './pos-drafts.service';
import { CompletePosOrderDto, SavePosDraftDto, UpdatePosDraftDto } from './dto/pos.dto';

@Injectable()
export class PosOrdersService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly drafts: PosDraftsService,
    private readonly inventoryIssue: InventoryPosIssueService,
    private readonly paymentsPos: PaymentsPosService,
    private readonly invoices: InvoicesService,
    private readonly warrantyActivation: WarrantyActivationService,
  ) {}

  async options(token: string | null, actor: string, q: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      await this.drafts.resolveActiveEmployee(client, actor);

      const products = (
        await client.query<{
          id: string;
          sku: string;
          name: string;
          productKind: string;
          listPrice: string;
          available: number;
          policyVersion: string | null;
        }>(
          `SELECT p.id::text AS id,
                  p.sku,
                  p.name,
                  p.product_kind AS "productKind",
                  p.list_price::text AS "listPrice",
                  COALESCE(i.quantity_on_hand - i.reserved_quantity - i.quarantine_quantity, 0)::int AS available,
                  p.warranty_policy_version AS "policyVersion"
           FROM products p
           LEFT JOIN inventories i ON i.product_id = p.id
           WHERE p.status = 'ACTIVE'
             AND ($1::text = '' OR strpos(lower(p.sku || ' ' || p.name), lower($1)) > 0)
           ORDER BY p.id DESC
           LIMIT 300`,
          [q],
        )
      ).rows;

      const vehicleUnits = (
        await client.query<{
          id: string;
          productId: string;
          frameNumber: string;
          motorNumber: string | null;
          batterySerial: string | null;
        }>(
          `SELECT v.id::text AS id,
                  v.product_id::text AS "productId",
                  v.frame_number AS "frameNumber",
                  v.motor_number AS "motorNumber",
                  v.battery_serial AS "batterySerial"
           FROM vehicle_units v
           WHERE v.status = 'AVAILABLE'
             AND v.actual_cost IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.vehicle_unit_id = v.id)
           ORDER BY v.id DESC
           LIMIT 500`,
        )
      ).rows;

      const customers = (
        await client.query<{
          id: string;
          fullName: string;
          phone: string | null;
          email: string | null;
        }>(
          `SELECT id::text AS id, full_name AS "fullName", phone, email
           FROM customers
           WHERE ($1::text = '' OR strpos(lower(full_name || ' ' || COALESCE(phone, '')), lower($1)) > 0)
           ORDER BY id DESC
           LIMIT 25`,
          [q],
        )
      ).rows;

      const policy = await this.drafts.readDiscountPolicy(client);
      return { products, vehicleUnits, customers, policy };
    });
  }

  async listDrafts(token: string | null, actor: string, status: string, page: number) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor);
      const offset = (page - 1) * 20;

      const countRes = await client.query<{ total: number }>(
        `SELECT count(*)::int AS total
         FROM pos_drafts d
         WHERE d.employee_id = $1
           AND ($2::text = '' OR d.status = $2)
           AND d.status <> 'CANCELED'`,
        [employeeId, status],
      );
      const rows = (
        await client.query<{ id: string }>(
          `SELECT d.id::text AS id
           FROM pos_drafts d
           WHERE d.employee_id = $1
             AND ($2::text = '' OR d.status = $2)
             AND d.status <> 'CANCELED'
           ORDER BY d.updated_at DESC, d.id DESC
           LIMIT 20 OFFSET $3`,
          [employeeId, status, offset],
        )
      ).rows;

      const drafts = [];
      for (const r of rows) {
        const draftRow = await this.drafts.loadDraftRow(client, r.id, false);
        drafts.push(await this.drafts.evaluateDraftOnClient(client, draftRow, { strictPromotion: false }));
      }
      return { total: countRes.rows[0].total, page, pageSize: 20, drafts };
    });
  }

  async detailDraft(token: string | null, actor: string, draftId: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor);
      const draftRow = await this.drafts.loadDraftRow(client, draftId, false);
      if (draftRow.employee_id !== employeeId) {
        throw new ForbiddenException('Bạn không có quyền truy cập đơn nháp của nhân viên khác.');
      }
      const evaluation = await this.drafts.evaluateDraftOnClient(client, draftRow, { strictPromotion: false });
      const vehicleProductIds = evaluation.items
        .filter((i) => i.productKind === 'VEHICLE')
        .map((i) => i.productId);
      const availableVehicles = vehicleProductIds.length
        ? (
            await client.query<{
              id: string;
              productId: string;
              frameNumber: string;
              motorNumber: string | null;
              batterySerial: string | null;
            }>(
              `SELECT v.id::text AS id,
                      v.product_id::text AS "productId",
                      v.frame_number AS "frameNumber",
                      v.motor_number AS "motorNumber",
                      v.battery_serial AS "batterySerial"
               FROM vehicle_units v
               WHERE v.product_id = ANY($1::bigint[])
                 AND v.status = 'AVAILABLE'
                 AND v.actual_cost IS NOT NULL
                 AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.vehicle_unit_id = v.id)
               ORDER BY v.product_id ASC, v.frame_number ASC`,
              [vehicleProductIds],
            )
          ).rows
        : [];
      return { ...evaluation, availableVehicles };
    });
  }

  private normalizeDraftInput(input: SavePosDraftDto) {
    const customerId = input.customerId ? parsePositiveBigint(input.customerId, 'Khách hàng') : null;
    const merged = new Map<string, number>();
    for (const line of input.items) {
      const pid = parsePositiveBigint(line.productId, 'Sản phẩm');
      merged.set(pid, (merged.get(pid) ?? 0) + line.quantity);
    }
    const items = Array.from(merged.entries())
      .map(([productId, quantity]) => {
        if (quantity > 100) {
          throw new BadRequestException('Số lượng mỗi sản phẩm tối đa là 100.');
        }
        return { productId, quantity };
      })
      .sort((a, b) => (BigInt(a.productId) < BigInt(b.productId) ? -1 : BigInt(a.productId) > BigInt(b.productId) ? 1 : 0));

    const promotionCode = input.promotionCode?.trim() ? input.promotionCode.trim().toUpperCase() : null;
    const manualDiscountAmount =
      input.manualDiscountAmount !== undefined && input.manualDiscountAmount !== null && input.manualDiscountAmount !== ''
        ? centsToMoney(moneyToCents(input.manualDiscountAmount))
        : '0.00';
    const note = input.note?.trim() ? input.note.trim() : null;
    if (note && /[\x00-\x1f\x7f]/.test(note)) {
      throw new BadRequestException('Ghi chú chứa ký tự điều khiển không hợp lệ.');
    }
    return { customerId, payload: { items, promotionCode, manualDiscountAmount, note } };
  }

  private async verifyDraftReferences(client: PoolClient, customerId: string | null, productIds: string[]) {
    if (customerId) {
      const cust = await client.query('SELECT id FROM customers WHERE id = $1', [customerId]);
      if (!cust.rowCount) {
        throw new BadRequestException('Khách hàng được chọn không tồn tại.');
      }
    }
    if (productIds.length > 0) {
      const found = await client.query<{ id: string }>(
        "SELECT id::text AS id FROM products WHERE id = ANY($1::bigint[]) AND status = 'ACTIVE' ORDER BY id ASC FOR SHARE",
        [productIds],
      );
      if (found.rows.length !== productIds.length) {
        throw new ConflictException('Có sản phẩm không tồn tại hoặc đã ngừng bán.');
      }
    }
  }

  async createDraft(token: string | null, actor: string, input: SavePosDraftDto, key: string) {
    const operationKey = parseUuidKey(key, 'UC21_DRAFT_CREATE');
    const normalized = this.normalizeDraftInput(input);
    const fingerprint = createHash('sha256').update(JSON.stringify({ actor, ...normalized })).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'POS_DRAFT_OPERATION' AND entity = 'pos_drafts' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      await this.verifyDraftReferences(
        client,
        normalized.customerId,
        normalized.payload.items.map((i) => i.productId),
      );
      const ttlDays = await this.drafts.draftTtlDays(client);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO pos_drafts(employee_id, customer_id, payload, version, status, updated_at, expires_at)
         VALUES ($1, $2, $3::jsonb, 1, 'OPEN', now(), now() + ($4::int * interval '1 day'))
         RETURNING id::text AS id`,
        [employeeId, normalized.customerId, JSON.stringify(normalized.payload), ttlDays],
      );
      const draftId = inserted.rows[0].id;
      const draftRow = await this.drafts.loadDraftRow(client, draftId, false);
      const result = await this.drafts.evaluateDraftOnClient(client, draftRow, { strictPromotion: false });

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'POS_DRAFT_OPERATION', 'pos_drafts', $2, $3::jsonb)`,
        [actor, draftId, JSON.stringify({ operationKey, fingerprint, kind: 'CREATE', result })],
      );
      return result;
    });
  }

  async updateDraft(token: string | null, actor: string, draftId: string, input: UpdatePosDraftDto, key: string) {
    const operationKey = parseUuidKey(key, 'UC21_DRAFT_UPDATE');
    const normalized = this.normalizeDraftInput(input);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ actor, draftId, expectedVersion: input.expectedVersion, ...normalized }))
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'POS_DRAFT_OPERATION' AND entity = 'pos_drafts' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const before = await this.drafts.loadDraftRow(client, draftId, true);
      if (before.employee_id !== employeeId) {
        throw new ForbiddenException('Chỉ được sửa đơn nháp của chính bạn.');
      }
      if (before.status !== 'OPEN' || before.order_id !== null) {
        throw new ConflictException('Đơn nháp đã chốt hoặc hủy; không thể chỉnh sửa.');
      }
      if (before.version !== input.expectedVersion) {
        throw new ConflictException('Đơn nháp đã thay đổi; tải lại trước khi cập nhật.');
      }

      await this.verifyDraftReferences(
        client,
        normalized.customerId,
        normalized.payload.items.map((i) => i.productId),
      );
      const ttlDays = await this.drafts.draftTtlDays(client);
      await client.query(
        `UPDATE pos_drafts
         SET customer_id = $2,
             payload = $3::jsonb,
             version = version + 1,
             updated_at = now(),
             expires_at = now() + ($4::int * interval '1 day')
         WHERE id = $1`,
        [draftId, normalized.customerId, JSON.stringify(normalized.payload), ttlDays],
      );

      const updatedRow = await this.drafts.loadDraftRow(client, draftId, false);
      const result = await this.drafts.evaluateDraftOnClient(client, updatedRow, { strictPromotion: false });

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, before_json, after_json)
         VALUES ($1, 'POS_DRAFT_OPERATION', 'pos_drafts', $2, $3::jsonb, $4::jsonb)`,
        [
          actor,
          draftId,
          JSON.stringify({ version: before.version, customerId: before.customer_id, payload: before.payload }),
          JSON.stringify({ operationKey, fingerprint, kind: 'UPDATE', result }),
        ],
      );
      return result;
    });
  }

  async deleteDraft(token: string | null, actor: string, draftId: string, key: string) {
    const operationKey = parseUuidKey(key, 'UC21_DRAFT_DELETE');
    const fingerprint = createHash('sha256').update(JSON.stringify({ actor, draftId })).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'POS_DRAFT_OPERATION' AND entity = 'pos_drafts' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const before = await this.drafts.loadDraftRow(client, draftId, true);
      if (before.employee_id !== employeeId) {
        throw new ForbiddenException('Chỉ được hủy đơn nháp của chính bạn.');
      }
      if (before.status === 'CANCELED') {
        return { id: before.id, status: 'CANCELED', deleted: true };
      }
      if (before.status !== 'OPEN' || before.order_id !== null) {
        throw new ConflictException('Đơn nháp đã chốt thành đơn hàng; không thể xóa.');
      }

      await client.query(
        "UPDATE pos_drafts SET status = 'CANCELED', version = version + 1, updated_at = now() WHERE id = $1",
        [draftId],
      );
      const result = { id: draftId, status: 'CANCELED', deleted: true };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, before_json, after_json)
         VALUES ($1, 'POS_DRAFT_OPERATION', 'pos_drafts', $2, $3::jsonb, $4::jsonb)`,
        [
          actor,
          draftId,
          JSON.stringify({ status: before.status, version: before.version }),
          JSON.stringify({ operationKey, fingerprint, kind: 'DELETE', result }),
        ],
      );
      return result;
    });
  }

  async completeOrder(token: string | null, actor: string, input: CompletePosOrderDto, key: string) {
    const operationKey = parseUuidKey(key, 'UC21');
    if (!input.paid) {
      throw new ConflictException('Chưa xác nhận thu đủ tiền tại quầy; giữ nguyên bản nháp và không xuất kho.');
    }
    const draftId = parsePositiveBigint(input.draftId, 'Mã đơn nháp');
    const bankReference = input.bankReference?.trim() ? input.bankReference.trim().toUpperCase() : null;
    if (input.paymentMethod === 'CASH' && bankReference) {
      throw new BadRequestException('Thanh toán tiền mặt không dùng mã tham chiếu chuyển khoản.');
    }
    if (input.paymentMethod === 'BANK_TRANSFER' && (!bankReference || !/^[A-Z0-9/_-]{6,80}$/.test(bankReference))) {
      throw new BadRequestException('Chuyển khoản tại quầy cần mã tham chiếu ngân hàng hợp lệ (6-80 ký tự).');
    }

    const assignments = (input.vehicleAssignments ?? []).map((a) => ({
      productId: parsePositiveBigint(a.productId, 'Sản phẩm'),
      vehicleUnitId: parsePositiveBigint(a.vehicleUnitId, 'Số khung'),
    }));
    const issueInvoice = Boolean(input.issueInvoice);
    const payload = {
      actor,
      draftId,
      expectedVersion: input.expectedVersion,
      quoteHash: input.quoteHash,
      paid: true,
      paymentMethod: input.paymentMethod,
      bankReference,
      assignments,
      issueInvoice,
    };
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      if (issueInvoice) {
        await this.sessions.requirePermissionOnClient(client, token, actor, 'UC22');
      }
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'POS_ORDER_COMPLETED' AND entity = 'orders' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa chốt đơn POS đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      // Global lock order: pos_drafts -> approval_requests -> promotions -> sorted products(SHARE)/inventories(UPDATE) -> sorted vehicle_units(UPDATE).
      const draftRow = await this.drafts.loadDraftRow(client, draftId, true);
      if (draftRow.employee_id !== employeeId) {
        throw new ForbiddenException('Chỉ được chốt đơn nháp của chính bạn.');
      }
      if (draftRow.status !== 'OPEN' || draftRow.order_id !== null) {
        throw new ConflictException('Đơn nháp đã chốt hoặc không còn mở.');
      }
      if (draftRow.version !== input.expectedVersion) {
        throw new ConflictException('Đơn nháp đã thay đổi phiên bản; tải lại trước khi thu tiền.');
      }

      const approvalRows = (
        await client.query<{
          id: string;
          status: string;
          approver_id: string | null;
          requested_version: number;
          expires_at: Date | null;
          expired: boolean;
          request_payload: { quoteHash?: string } | null;
        }>(
          `SELECT id::text AS id, status, approver_id::text AS approver_id, requested_version,
                  expires_at, (expires_at IS NOT NULL AND expires_at <= clock_timestamp()) AS expired,
                  request_payload
           FROM approval_requests
           WHERE approval_type = 'DISCOUNT_EXCEPTION' AND ref_type = 'pos_drafts' AND ref_id = $1
           ORDER BY id DESC
           FOR UPDATE`,
          [draftId],
        )
      ).rows;

      const parsedPayload = this.drafts.parseDraftPayload(draftRow.payload ?? {});
      if (parsedPayload.promotionCode) {
        await client.query('SELECT id FROM promotions WHERE code = $1 FOR UPDATE', [parsedPayload.promotionCode]);
      }

      const evaluation = await this.drafts.evaluateDraftOnClient(client, draftRow, {
        lockProducts: true,
        lockInventories: true,
        lockPromotion: false,
        strictPromotion: true,
      });

      if (evaluation.expired) {
        throw new ConflictException('Đơn nháp POS đã hết hạn.');
      }
      if (evaluation.items.length === 0) {
        throw new BadRequestException('Đơn nháp chưa có sản phẩm.');
      }
      const inactiveItem = evaluation.items.find((i) => i.status !== 'ACTIVE');
      if (inactiveItem) {
        throw new ConflictException(`Sản phẩm ${inactiveItem.sku} đã ngừng bán.`);
      }
      if (evaluation.quoteHash !== input.quoteHash) {
        throw new ConflictException('Báo giá POS đã thay đổi; tải lại trước khi thu tiền.');
      }

      let approvalId: string | null = null;
      if (evaluation.requiresApproval) {
        const approved = approvalRows.find(
          (a) =>
            a.status === 'APPROVED' &&
            a.requested_version === draftRow.version &&
            a.request_payload?.quoteHash === evaluation.quoteHash,
        );
        if (!approved) {
          throw new ConflictException('Mức giảm giá vượt thẩm quyền và chưa có phê duyệt hợp lệ từ Owner.');
        }
        if (approved.expired) {
          throw new ConflictException('Phê duyệt giảm giá đã hết hạn; cần trình duyệt lại.');
        }
        if (!approved.approver_id || approved.approver_id === actor) {
          throw new ConflictException('Phê duyệt ngoại lệ không hợp lệ (không được tự duyệt).');
        }
        const alreadyUsed = await client.query('SELECT 1 FROM orders WHERE approval_id = $1 LIMIT 1', [approved.id]);
        if (alreadyUsed.rowCount) {
          throw new ConflictException('Phê duyệt giảm giá này đã được sử dụng cho một đơn hàng khác.');
        }
        approvalId = approved.id;
      }

      // Check customer details if attached
      let receiverName = 'Khách lẻ tại quầy';
      let receiverPhone: string | null = null;
      let receiverEmail: string | null = null;
      if (draftRow.customer_id) {
        const cust = await client.query<{ full_name: string; phone: string | null; email: string | null }>(
          'SELECT full_name, phone, email FROM customers WHERE id = $1',
          [draftRow.customer_id],
        );
        if (!cust.rows[0]) {
          throw new ConflictException('Khách hàng trên đơn nháp không còn tồn tại.');
        }
        receiverName = cust.rows[0].full_name;
        receiverPhone = cust.rows[0].phone;
        receiverEmail = cust.rows[0].email;
      }

      // Validate vehicle unit assignments map
      const unitsByProduct = new Map<string, string[]>();
      for (const a of assignments) {
        const list = unitsByProduct.get(a.productId) ?? [];
        list.push(a.vehicleUnitId);
        unitsByProduct.set(a.productId, list);
      }

      const expandedItems: Array<{
        productId: string;
        sku: string;
        name: string;
        productKind: string;
        quantity: number;
        unitPrice: string;
        taxAmount: string;
        policyVersion: string | null;
        vehicleUnitId: string | null;
      }> = [];

      for (const line of evaluation.items) {
        if (line.productKind === 'VEHICLE') {
          const assigned = unitsByProduct.get(line.productId) ?? [];
          if (assigned.length !== line.quantity) {
            throw new BadRequestException(
              `Sản phẩm ${line.sku} cần chọn đủ ${line.quantity} số khung để xuất bán tại quầy.`,
            );
          }
          const totalLineTaxCents = moneyToCents(line.taxAmount);
          const perUnitTax = totalLineTaxCents / BigInt(line.quantity);
          let allocatedTax = 0n;
          for (let idx = 0; idx < line.quantity; idx += 1) {
            const tax = idx === line.quantity - 1 ? totalLineTaxCents - allocatedTax : perUnitTax;
            allocatedTax += tax;
            expandedItems.push({
              productId: line.productId,
              sku: line.sku,
              name: line.name,
              productKind: line.productKind,
              quantity: 1,
              unitPrice: line.unitPrice,
              taxAmount: centsToMoney(tax),
              policyVersion: line.policyVersion,
              vehicleUnitId: assigned[idx],
            });
          }
        } else {
          if ((unitsByProduct.get(line.productId)?.length ?? 0) > 0) {
            throw new BadRequestException(`Phụ kiện ${line.sku} không gắn số khung.`);
          }
          expandedItems.push({
            productId: line.productId,
            sku: line.sku,
            name: line.name,
            productKind: line.productKind,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            taxAmount: line.taxAmount,
            policyVersion: line.policyVersion,
            vehicleUnitId: null,
          });
        }
      }

      let orderId: string;
      let orderCode: string;
      do {
        orderId = (
          await client.query<{ id: string }>("SELECT nextval(pg_get_serial_sequence('orders','id'))::text AS id")
        ).rows[0].id;
        orderCode = `POS${orderId}`;
      } while ((await client.query('SELECT 1 FROM orders WHERE code = $1', [orderCode])).rowCount);

      const insertedOrder = await client.query<{ completed_at: Date }>(
        `INSERT INTO orders(
           id, code, customer_id, channel, status, payment_status, handled_by,
           promotion_id, approval_id, receiver_name, receiver_phone, receiver_email,
           subtotal, discount_amount, shipping_fee, tax_amount, total_amount,
           placed_at, completed_at, checkout_key, fulfillment_method
         ) VALUES (
           $1, $2, $3, 'POS', 'COMPLETED', 'PAID', $4,
           $5, $6, $7, $8, $9,
           $10, $11, 0, $12, $13,
           now(), now(), $14, 'PICKUP'
         )
         RETURNING completed_at`,
        [
          orderId,
          orderCode,
          draftRow.customer_id,
          employeeId,
          evaluation.promotionId,
          approvalId,
          receiverName,
          receiverPhone,
          receiverEmail,
          evaluation.subtotal,
          evaluation.totalDiscountAmount,
          evaluation.taxAmount,
          evaluation.total,
          operationKey,
        ],
      );

      const issueLines: PosIssueLineInput[] = [];
      for (const item of expandedItems) {
        const oi = await client.query<{ id: string }>(
          `INSERT INTO order_items(
             order_id, product_id, quantity, unit_price, discount_amount,
             tax_amount, sku_snapshot, name_snapshot, policy_version
           ) VALUES ($1, $2, $3, $4, 0, $5, $6, $7, $8)
           RETURNING id::text AS id`,
          [
            orderId,
            item.productId,
            item.quantity,
            item.unitPrice,
            item.taxAmount,
            item.sku,
            item.name,
            item.policyVersion,
          ],
        );
        issueLines.push({
          orderItemId: oi.rows[0].id,
          productId: item.productId,
          productKind: item.productKind,
          quantity: item.quantity,
          vehicleUnitId: item.vehicleUnitId,
        });
      }

      const issuedUnits = await this.inventoryIssue.issuePosLinesOnClient(client, {
        orderId,
        actorUserId: actor,
        lines: issueLines,
      });

      const warrantiesActivated = await this.warrantyActivation.activateOrderWarrantiesOnClient(
        client,
        orderId,
        insertedOrder.rows[0].completed_at,
        actor,
      );

      const payment = await this.paymentsPos.recordPosPaymentOnClient(client, {
        orderId,
        amount: evaluation.total,
        method: input.paymentMethod,
        bankReference,
        operationKey,
        actorUserId: actor,
      });

      await client.query(
        `UPDATE pos_drafts
         SET status = 'CONVERTED',
             order_id = $2,
             version = version + 1,
             updated_at = now()
         WHERE id = $1`,
        [draftId, orderId],
      );

      const invoice = issueInvoice
        ? await this.invoices.issueOriginalOnClient(client, orderId, operationKey, fingerprint, actor)
        : null;

      const result = {
        orderId,
        orderCode,
        draftId,
        status: 'COMPLETED',
        paymentStatus: 'PAID',
        subtotal: evaluation.subtotal,
        discountAmount: evaluation.totalDiscountAmount,
        promotionCode: evaluation.promotionCode,
        approvalId,
        taxAmount: evaluation.taxAmount,
        total: evaluation.total,
        completedAt: insertedOrder.rows[0].completed_at,
        paymentId: payment.paymentId,
        cashTransactionId: payment.cashTransactionId,
        paymentMethod: input.paymentMethod,
        bankReference: payment.bankReference,
        issuedLines: issuedUnits,
        warrantiesActivated,
        invoice: invoice ? { id: invoice.id, code: invoice.code } : null,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'POS_ORDER_COMPLETED', 'orders', $2, $3::jsonb)`,
        [actor, orderId, JSON.stringify({ operationKey, fingerprint, result })],
      );
      return result;
    });
  }

  async listOrders(token: string | null, actor: string, page: number) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC21');
      const employeeId = await this.drafts.resolveActiveEmployee(client, actor);
      const offset = (page - 1) * 20;

      const countRes = await client.query<{ total: number }>(
        "SELECT count(*)::int AS total FROM orders WHERE channel = 'POS' AND handled_by = $1",
        [employeeId],
      );
      const orders = (
        await client.query<{
          id: string;
          code: string;
          status: string;
          paymentStatus: string;
          receiverName: string;
          subtotal: string;
          discountAmount: string;
          total: string;
          completedAt: Date | null;
          promotionCode: string | null;
          approvalId: string | null;
          invoiceId: string | null;
          invoiceCode: string | null;
        }>(
          `SELECT o.id::text AS id,
                  o.code,
                  o.status,
                  o.payment_status AS "paymentStatus",
                  o.receiver_name AS "receiverName",
                  o.subtotal::text AS subtotal,
                  o.discount_amount::text AS "discountAmount",
                  o.total_amount::text AS total,
                  o.completed_at AS "completedAt",
                  p.code AS "promotionCode",
                  o.approval_id::text AS "approvalId",
                  inv.id::text AS "invoiceId",
                  inv.code AS "invoiceCode"
           FROM orders o
           LEFT JOIN promotions p ON p.id = o.promotion_id
           LEFT JOIN invoices inv ON inv.order_id = o.id AND inv.invoice_type = 'ORIGINAL' AND inv.status = 'ISSUED'
           WHERE o.channel = 'POS' AND o.handled_by = $1
           ORDER BY o.id DESC
           LIMIT 20 OFFSET $2`,
          [employeeId, offset],
        )
      ).rows;
      return { total: countRes.rows[0].total, page, pageSize: 20, orders };
    });
  }
}
