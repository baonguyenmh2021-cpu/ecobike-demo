import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PromotionQuoteService, centsToMoney, moneyToCents } from '../promotions/promotion-quote.service';

export interface PosDraftLineInput {
  productId: string;
  quantity: number;
}

export interface PosDraftPayload {
  items: PosDraftLineInput[];
  promotionCode?: string | null;
  manualDiscountAmount?: string | null;
  note?: string | null;
}

export interface PosDraftRow {
  id: string;
  employee_id: string;
  owner_user_id: string;
  owner_username: string;
  customer_id: string | null;
  customer_name: string | null;
  payload: Record<string, unknown>;
  version: number;
  status: string;
  updated_at: Date;
  expires_at: Date | null;
  order_id: string | null;
}

export interface PosPricedLine {
  productId: string;
  sku: string;
  name: string;
  productKind: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  taxAmount: string;
  available: number;
  status: string;
  policyVersion: string | null;
}

export interface PosDiscountPolicy {
  maxAmount: string | null;
  maxPercent: string | null;
  configured: boolean;
}

export interface PosApprovalSummary {
  id: string;
  status: string;
  requestedAmount: string | null;
  requestedVersion: number;
  expiresAt: Date | null;
  expired: boolean;
  quoteMatches: boolean;
  approverUsername: string | null;
  decidedAt: Date | null;
  reason: string | null;
}

export interface PosDraftEvaluation {
  id: string;
  employeeId: string;
  ownerUserId: string;
  ownerUsername: string;
  customerId: string | null;
  customerName: string | null;
  status: string;
  version: number;
  updatedAt: Date;
  expiresAt: Date | null;
  expired: boolean;
  orderId: string | null;
  items: PosPricedLine[];
  promotionCode: string | null;
  promotionId: string | null;
  promoDiscountAmount: string;
  promoError: string | null;
  manualDiscountAmount: string;
  totalDiscountAmount: string;
  subtotal: string;
  taxAmount: string;
  total: string;
  note: string | null;
  policy: PosDiscountPolicy;
  requiresApproval: boolean;
  quoteHash: string;
  latestApproval: PosApprovalSummary | null;
}

const MAX_BIGINT = 9223372036854775807n;

export function parsePositiveBigint(raw: string, label = 'ID'): string {
  const trimmed = raw.trim();
  if (!/^[1-9]\d{0,18}$/.test(trimmed) || BigInt(trimmed) > MAX_BIGINT) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return trimmed;
}

export function parseUuidKey(key: string, prefix: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
    throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  }
  return `${prefix}:${key.toLowerCase()}`;
}

@Injectable()
export class PosDraftsService {
  constructor(private readonly promotionQuotes: PromotionQuoteService) {}

  async resolveActiveEmployee(client: PoolClient, actorUserId: string, lock = false): Promise<string> {
    const res = await client.query<{ id: string }>(
      `SELECT id::text AS id
       FROM employees
       WHERE user_id = $1 AND status = 'ACTIVE'
       ${lock ? 'FOR SHARE' : ''}`,
      [actorUserId],
    );
    if (!res.rows[0]) {
      throw new ForbiddenException('Nhân viên chưa có hồ sơ hoạt động.');
    }
    return res.rows[0].id;
  }

  async draftTtlDays(client: PoolClient): Promise<number> {
    const res = await client.query<{ setting_value: string }>(
      "SELECT setting_value FROM system_settings WHERE setting_key = 'POS_DRAFT_TTL_DAYS'",
    );
    const days = Number(res.rows[0]?.setting_value);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      throw new ConflictException('Cấu hình thời hạn đơn nháp POS không hợp lệ.');
    }
    return days;
  }

  async readDiscountPolicy(client: PoolClient, lock = false): Promise<PosDiscountPolicy> {
    const res = await client.query<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value
       FROM system_settings
       WHERE setting_key IN ('POS_DISCOUNT_LIMIT_AMOUNT', 'POS_DISCOUNT_LIMIT_PERCENT')
       ORDER BY setting_key ASC
       ${lock ? 'FOR SHARE' : ''}`,
    );
    let maxAmount: string | null = null;
    let maxPercent: string | null = null;
    for (const row of res.rows) {
      if (row.setting_key === 'POS_DISCOUNT_LIMIT_AMOUNT') {
        if (!/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(row.setting_value)) {
          throw new ServiceUnavailableException('Cấu hình hạn mức tiền giảm giá POS không hợp lệ.');
        }
        maxAmount = centsToMoney(moneyToCents(row.setting_value));
      }
      if (row.setting_key === 'POS_DISCOUNT_LIMIT_PERCENT') {
        if (!/^(0|[1-9]\d{0,2})(\.\d{1,2})?$/.test(row.setting_value) || moneyToCents(row.setting_value) > 10000n) {
          throw new ServiceUnavailableException('Cấu hình hạn mức phần trăm giảm giá POS không hợp lệ.');
        }
        maxPercent = centsToMoney(moneyToCents(row.setting_value));
      }
    }
    return {
      maxAmount,
      maxPercent,
      configured: maxAmount !== null || maxPercent !== null,
    };
  }

  async loadDraftRow(client: PoolClient, draftId: string, lock = false): Promise<PosDraftRow> {
    const res = await client.query<PosDraftRow>(
      `SELECT d.id::text AS id,
              d.employee_id::text AS employee_id,
              e.user_id::text AS owner_user_id,
              u.username AS owner_username,
              d.customer_id::text AS customer_id,
              c.full_name AS customer_name,
              d.payload,
              d.version,
              d.status,
              d.updated_at,
              d.expires_at,
              d.order_id::text AS order_id
       FROM pos_drafts d
       JOIN employees e ON e.id = d.employee_id
       JOIN users u ON u.id = e.user_id
       LEFT JOIN customers c ON c.id = d.customer_id
       WHERE d.id = $1
       ${lock ? 'FOR UPDATE OF d' : ''}`,
      [draftId],
    );
    if (!res.rows[0]) {
      throw new NotFoundException('Không tìm thấy đơn nháp POS.');
    }
    return res.rows[0];
  }

  parseDraftPayload(payload: Record<string, unknown>): PosDraftPayload {
    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const merged = new Map<string, number>();
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as { productId?: unknown; quantity?: unknown };
      const pid = typeof obj.productId === 'number' ? String(obj.productId) : typeof obj.productId === 'string' ? obj.productId : '';
      if (!/^[1-9]\d{0,18}$/.test(pid.trim()) || BigInt(pid.trim()) > MAX_BIGINT) {
        throw new BadRequestException('Danh sách sản phẩm trong đơn nháp không hợp lệ.');
      }
      const qty = Number(obj.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
        throw new BadRequestException('Số lượng sản phẩm trong đơn nháp phải từ 1 đến 100.');
      }
      const id = pid.trim();
      merged.set(id, (merged.get(id) ?? 0) + qty);
    }
    const items = Array.from(merged.entries())
      .map(([productId, quantity]) => ({ productId, quantity }))
      .sort((a, b) => (BigInt(a.productId) < BigInt(b.productId) ? -1 : BigInt(a.productId) > BigInt(b.productId) ? 1 : 0));

    const promotionCode =
      typeof payload.promotionCode === 'string' && payload.promotionCode.trim()
        ? payload.promotionCode.trim().toUpperCase()
        : null;

    let manualDiscountAmount = '0.00';
    if (payload.manualDiscountAmount !== undefined && payload.manualDiscountAmount !== null && payload.manualDiscountAmount !== '') {
      const rawDiscount = String(payload.manualDiscountAmount).trim();
      if (!/^\d+(\.\d{1,2})?$/.test(rawDiscount)) {
        throw new BadRequestException('Số tiền giảm đề xuất không hợp lệ.');
      }
      manualDiscountAmount = centsToMoney(moneyToCents(rawDiscount));
    }

    const note = typeof payload.note === 'string' && payload.note.trim() ? payload.note.trim() : null;
    return { items, promotionCode, manualDiscountAmount, note };
  }

  async evaluateDraftOnClient(
    client: PoolClient,
    draft: PosDraftRow,
    options: {
      lockProducts?: boolean;
      lockInventories?: boolean;
      lockPromotion?: boolean;
      strictPromotion?: boolean;
    } = {},
  ): Promise<PosDraftEvaluation> {
    const parsed = this.parseDraftPayload(draft.payload ?? {});
    const productIds = parsed.items.map((i) => i.productId);

    const productMap = new Map<
      string,
      {
        id: string;
        sku: string;
        name: string;
        product_kind: string;
        list_price: string;
        policy_version: string | null;
        status: string;
        available: number;
      }
    >();

    if (productIds.length > 0) {
      if (options.lockProducts) {
        await client.query(
          'SELECT id FROM products WHERE id = ANY($1::bigint[]) ORDER BY id ASC FOR SHARE',
          [productIds],
        );
      }
      if (options.lockInventories) {
        await client.query(
          'SELECT product_id FROM inventories WHERE product_id = ANY($1::bigint[]) ORDER BY product_id ASC FOR UPDATE',
          [productIds],
        );
      }
      const res = await client.query<{
        id: string;
        sku: string;
        name: string;
        product_kind: string;
        list_price: string;
        policy_version: string | null;
        status: string;
        available: number;
      }>(
        `SELECT p.id::text AS id,
                p.sku,
                p.name,
                p.product_kind,
                p.list_price::text AS list_price,
                p.warranty_policy_version AS policy_version,
                p.status,
                COALESCE(i.quantity_on_hand - i.reserved_quantity - i.quarantine_quantity, 0)::int AS available
         FROM products p
         LEFT JOIN inventories i ON i.product_id = p.id
         WHERE p.id = ANY($1::bigint[])
         ORDER BY p.id ASC`,
        [productIds],
      );
      for (const row of res.rows) {
        productMap.set(row.id, row);
      }
    }

    const subtotalCents = parsed.items.reduce((sum, item) => {
      const prod = productMap.get(item.productId);
      if (!prod) {
        throw new ConflictException(`Sản phẩm #${item.productId} không tồn tại.`);
      }
      return sum + moneyToCents(prod.list_price) * BigInt(item.quantity);
    }, 0n);

    let promotionId: string | null = null;
    let promoCode: string | null = parsed.promotionCode ?? null;
    let promoDiscountCents = 0n;
    let promoError: string | null = null;
    let eligibleProductIds: string[] = [];

    if (promoCode) {
      if (parsed.items.length === 0) {
        promoError = 'Đơn nháp chưa có sản phẩm để áp dụng mã khuyến mãi.';
      } else {
        try {
          const evalLines = parsed.items.map((item) => {
            const prod = productMap.get(item.productId)!;
            return {
              productId: prod.id,
              sku: prod.sku,
              quantity: item.quantity,
              unitPrice: prod.list_price,
            };
          });
          const promoEval = await this.promotionQuotes.evaluateOnClient(client, {
            rawCode: promoCode,
            channel: 'POS',
            lines: evalLines,
            lockPromotion: options.lockPromotion,
          });
          promotionId = promoEval.id;
          promoCode = promoEval.code;
          promoDiscountCents = moneyToCents(promoEval.discountAmount);
          eligibleProductIds = promoEval.eligibleProductIds;
        } catch (err) {
          if (options.strictPromotion) {
            throw err;
          }
          promoError = err instanceof Error ? err.message : 'Mã khuyến mãi không đủ điều kiện.';
        }
      }
    }

    const manualDiscountCents = moneyToCents(parsed.manualDiscountAmount ?? '0.00');
    const totalDiscountCents = promoDiscountCents + manualDiscountCents;
    if (totalDiscountCents > subtotalCents) {
      throw new BadRequestException('Tổng giảm giá không được vượt quá tạm tính hàng.');
    }

    const taxSetting = process.env.CHECKOUT_TAX_RATE_PERCENT;
    if (process.env.NODE_ENV === 'production' && taxSetting === undefined) {
      throw new ServiceUnavailableException('Chính sách thuế chưa được cấu hình.');
    }
    const taxRate = Number(taxSetting ?? '0');
    if (!Number.isInteger(taxRate) || taxRate < 0 || taxRate > 100) {
      throw new ServiceUnavailableException('Chính sách thuế không hợp lệ.');
    }

    // Allocate promotion discount across eligible lines + manual discount across all lines purely for tax computation
    // while keeping order_items.discount_amount = 0 so UC52 revenue report does not double-subtract.
    const eligibleSet = new Set(eligibleProductIds);
    const eligibleTotalCents = parsed.items
      .filter((i) => eligibleSet.has(i.productId))
      .reduce((sum, i) => sum + moneyToCents(productMap.get(i.productId)!.list_price) * BigInt(i.quantity), 0n);

    let allocatedPromo = 0n;
    let allocatedManual = 0n;
    const lastEligibleId = parsed.items.filter((i) => eligibleSet.has(i.productId)).at(-1)?.productId ?? null;
    const lastItemId = parsed.items.at(-1)?.productId ?? null;

    const pricedItems: PosPricedLine[] = parsed.items.map((item) => {
      const prod = productMap.get(item.productId)!;
      const lineCents = moneyToCents(prod.list_price) * BigInt(item.quantity);
      let linePromo = 0n;
      if (promoDiscountCents > 0n && eligibleSet.has(item.productId) && eligibleTotalCents > 0n) {
        linePromo =
          item.productId === lastEligibleId
            ? promoDiscountCents - allocatedPromo
            : (promoDiscountCents * lineCents) / eligibleTotalCents;
        allocatedPromo += linePromo;
      }
      let lineManual = 0n;
      if (manualDiscountCents > 0n && subtotalCents > 0n) {
        lineManual =
          item.productId === lastItemId
            ? manualDiscountCents - allocatedManual
            : (manualDiscountCents * lineCents) / subtotalCents;
        allocatedManual += lineManual;
      }
      const taxable = lineCents - linePromo - lineManual;
      const clampedTaxable = taxable > 0n ? taxable : 0n;
      const lineTax = ((clampedTaxable * BigInt(taxRate) + 5000n) / 10000n) * 100n;
      return {
        productId: prod.id,
        sku: prod.sku,
        name: prod.name,
        productKind: prod.product_kind,
        quantity: item.quantity,
        unitPrice: centsToMoney(moneyToCents(prod.list_price)),
        lineTotal: centsToMoney(lineCents),
        taxAmount: centsToMoney(lineTax),
        available: prod.available,
        status: prod.status,
        policyVersion: prod.policy_version,
      };
    });

    const taxCents = pricedItems.reduce((sum, item) => sum + moneyToCents(item.taxAmount), 0n);
    const totalCents = subtotalCents - totalDiscountCents + taxCents;

    const policy = await this.readDiscountPolicy(client);
    let requiresApproval = false;
    if (totalDiscountCents > 0n) {
      if (!policy.configured) {
        if (manualDiscountCents > 0n) {
          requiresApproval = true;
        }
      } else {
        if (policy.maxAmount !== null && totalDiscountCents > moneyToCents(policy.maxAmount)) {
          requiresApproval = true;
        }
        if (policy.maxPercent !== null) {
          const limitPctHundredths = moneyToCents(policy.maxPercent);
          if (subtotalCents === 0n || totalDiscountCents * 10000n > subtotalCents * limitPctHundredths) {
            requiresApproval = true;
          }
        }
      }
    }

    const quoteHash = createHash('sha256')
      .update(
        JSON.stringify({
          draftId: draft.id,
          version: draft.version,
          customerId: draft.customer_id,
          items: pricedItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            taxAmount: i.taxAmount,
            policyVersion: i.policyVersion,
          })),
          promotionId,
          promoDiscountAmount: centsToMoney(promoDiscountCents),
          manualDiscountAmount: centsToMoney(manualDiscountCents),
          totalDiscountAmount: centsToMoney(totalDiscountCents),
          taxAmount: centsToMoney(taxCents),
          total: centsToMoney(totalCents),
        }),
      )
      .digest('hex');

    const appRes = await client.query<{
      id: string;
      status: string;
      requested_amount: string | null;
      requested_version: number;
      expires_at: Date | null;
      expired: boolean;
      request_payload: { quoteHash?: string } | null;
      approver_username: string | null;
      decided_at: Date | null;
      reason: string | null;
    }>(
      `SELECT a.id::text AS id,
              a.status,
              a.requested_amount::text AS requested_amount,
              a.requested_version,
              a.expires_at,
              (a.expires_at IS NOT NULL AND a.expires_at <= clock_timestamp()) AS expired,
              a.request_payload,
              u.username AS approver_username,
              a.decided_at,
              a.reason
       FROM approval_requests a
       LEFT JOIN users u ON u.id = a.approver_id
       WHERE a.approval_type = 'DISCOUNT_EXCEPTION'
         AND a.ref_type = 'pos_drafts'
         AND a.ref_id = $1
       ORDER BY a.id DESC
       LIMIT 1`,
      [draft.id],
    );
    const appRow = appRes.rows[0];
    const latestApproval: PosApprovalSummary | null = appRow
      ? {
          id: appRow.id,
          status: appRow.status,
          requestedAmount: appRow.requested_amount,
          requestedVersion: appRow.requested_version,
          expiresAt: appRow.expires_at,
          expired: appRow.expired,
          quoteMatches:
            appRow.requested_version === draft.version &&
            appRow.request_payload?.quoteHash === quoteHash,
          approverUsername: appRow.approver_username,
          decidedAt: appRow.decided_at,
          reason: appRow.reason,
        }
      : null;

    const nowMs = (await client.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0].now.getTime();
    const expired = draft.expires_at !== null && new Date(draft.expires_at).getTime() <= nowMs;

    return {
      id: draft.id,
      employeeId: draft.employee_id,
      ownerUserId: draft.owner_user_id,
      ownerUsername: draft.owner_username,
      customerId: draft.customer_id,
      customerName: draft.customer_name,
      status: draft.status,
      version: draft.version,
      updatedAt: draft.updated_at,
      expiresAt: draft.expires_at,
      expired,
      orderId: draft.order_id,
      items: pricedItems,
      promotionCode: promoCode,
      promotionId,
      promoDiscountAmount: centsToMoney(promoDiscountCents),
      promoError,
      manualDiscountAmount: centsToMoney(manualDiscountCents),
      totalDiscountAmount: centsToMoney(totalDiscountCents),
      subtotal: centsToMoney(subtotalCents),
      taxAmount: centsToMoney(taxCents),
      total: centsToMoney(totalCents),
      note: parsed.note ?? null,
      policy,
      requiresApproval,
      quoteHash,
      latestApproval,
    };
  }
}
