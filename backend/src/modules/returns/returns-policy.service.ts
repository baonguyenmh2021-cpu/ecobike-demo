import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { InventoryReturnService } from '../inventory/inventory-return.service';

export function moneyToCents(value: string | number | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  const text = String(value).trim();
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  const [wholeRaw, fracRaw = ''] = unsigned.split('.');
  const cents = BigInt(wholeRaw || '0') * 100n + BigInt(fracRaw.padEnd(2, '0').slice(0, 2));
  return negative ? -cents : cents;
}

export function centsToMoney(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${sign}${whole.toString()}.${frac}`;
}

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

export interface LockedOrderRow {
  id: string;
  code: string;
  channel: string;
  customer_id: string | null;
  status: string;
  payment_status: string;
  subtotal: string;
  discount_amount: string;
  tax_amount: string;
  total_amount: string;
  delivered_at: Date | null;
  completed_at: Date | null;
  receiver_email: string | null;
  receiver_email_verified_at: Date | null;
  effective_delivered_at: Date | null;
  within_window: boolean;
  return_window_days: number;
}

export interface LockedOrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  sku_snapshot: string;
  name_snapshot: string;
  product_kind: string;
  quantity: number;
  unit_price: string;
  tax_amount: string;
  cogs_amount: string | null;
  vehicle_unit_id: string | null;
  frame_number: string | null;
}

export interface LockedReturnRow {
  id: string;
  code: string;
  order_id: string;
  order_item_id: string;
  vehicle_unit_id: string | null;
  customer_id: string | null;
  request_type: string;
  requested_qty: number;
  approved_qty: number | null;
  status: string;
  qc_status: string | null;
  reason: string | null;
  received_at: Date | null;
  inspected_at: Date | null;
  completed_at: Date | null;
  net_return_amount: string | null;
  tax_return_amount: string | null;
  cogs_reversal_amount: string | null;
  evidence_url: string | null;
  approval_id: string | null;
}

@Injectable()
export class ReturnsPolicyService {
  constructor(private readonly inventoryReturn: InventoryReturnService) {}

  async readReturnWindowDays(client: PoolClient, lock = false): Promise<number> {
    const row = (
      await client.query<{ setting_value: string }>(
        `SELECT setting_value
         FROM system_settings
         WHERE setting_key = 'RETURN_WINDOW_DAYS'
         ${lock ? 'FOR SHARE' : ''}`,
      )
    ).rows[0];
    const parsed = Number(row?.setting_value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 3650) {
      throw new ServiceUnavailableException('Chưa cấu hình thời hạn đổi trả RETURN_WINDOW_DAYS hợp lệ.');
    }
    return parsed;
  }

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

  async lockOrderTreeForReturn(
    client: PoolClient,
    orderId: string,
    lock = true,
  ): Promise<{
    order: LockedOrderRow;
    items: LockedOrderItemRow[];
    returns: LockedReturnRow[];
  }> {
    const windowDays = await this.readReturnWindowDays(client, lock);
    const lockClause = lock ? 'FOR UPDATE' : '';

    const orderRow = (
      await client.query<LockedOrderRow>(
        `SELECT o.id::text AS id,
                o.code,
                o.channel,
                o.customer_id::text AS customer_id,
                o.status,
                o.payment_status,
                o.subtotal::text AS subtotal,
                o.discount_amount::text AS discount_amount,
                o.tax_amount::text AS tax_amount,
                o.total_amount::text AS total_amount,
                o.delivered_at,
                o.completed_at,
                o.receiver_email,
                o.receiver_email_verified_at,
                CASE WHEN o.channel = 'POS' THEN o.completed_at ELSE o.delivered_at END AS effective_delivered_at,
                CASE
                  WHEN (CASE WHEN o.channel = 'POS' THEN o.completed_at ELSE o.delivered_at END) IS NULL THEN false
                  ELSE clock_timestamp() <=
                    (CASE WHEN o.channel = 'POS' THEN o.completed_at ELSE o.delivered_at END)
                    + ($2::int * interval '1 day')
                END AS within_window,
                $2::int AS return_window_days
         FROM orders o
         WHERE o.id = $1
         ${lockClause}`,
        [orderId, windowDays],
      )
    ).rows[0];

    if (!orderRow) {
      throw new NotFoundException('Không tìm thấy đơn hàng.');
    }

    const items = (
      await client.query<LockedOrderItemRow>(
        `SELECT oi.id::text AS id,
                oi.order_id::text AS order_id,
                oi.product_id::text AS product_id,
                oi.sku_snapshot,
                oi.name_snapshot,
                p.product_kind,
                oi.quantity,
                oi.unit_price::text AS unit_price,
                oi.tax_amount::text AS tax_amount,
                oi.cogs_amount::text AS cogs_amount,
                oi.vehicle_unit_id::text AS vehicle_unit_id,
                vu.frame_number
         FROM order_items oi
         JOIN products p ON p.id = oi.product_id
         LEFT JOIN vehicle_units vu ON vu.id = oi.vehicle_unit_id
         WHERE oi.order_id = $1
         ORDER BY oi.id ASC
         ${lock ? 'FOR UPDATE OF oi' : ''}`,
        [orderId],
      )
    ).rows;

    const returns = (
      await client.query<LockedReturnRow>(
        `SELECT r.id::text AS id,
                r.code,
                r.order_id::text AS order_id,
                r.order_item_id::text AS order_item_id,
                r.vehicle_unit_id::text AS vehicle_unit_id,
                r.customer_id::text AS customer_id,
                r.request_type,
                r.requested_qty,
                r.approved_qty,
                r.status,
                r.qc_status,
                r.reason,
                r.received_at,
                r.inspected_at,
                r.completed_at,
                r.net_return_amount::text AS net_return_amount,
                r.tax_return_amount::text AS tax_return_amount,
                r.cogs_reversal_amount::text AS cogs_reversal_amount,
                r.evidence_url,
                r.approval_id::text AS approval_id
         FROM return_requests r
         WHERE r.order_id = $1
         ORDER BY r.id ASC
         ${lock ? 'FOR UPDATE' : ''}`,
        [orderId],
      )
    ).rows;

    return { order: orderRow, items, returns };
  }

  /**
   * Remaining quantity of an order item not already tied to active or completed returns.
   * When `excludeReturnId` is supplied, that row's own requested/approved qty is excluded.
   */
  remainingItemQty(
    item: LockedOrderItemRow,
    orderReturns: LockedReturnRow[],
    excludeReturnId?: string,
  ): number {
    let consumed = 0;
    for (const r of orderReturns) {
      if (excludeReturnId && r.id === excludeReturnId) continue;
      if (r.order_item_id !== item.id) continue;
      if (r.status === 'REJECTED' || r.status === 'CANCELED') continue;
      if (r.status === 'COMPLETED') {
        consumed += r.approved_qty ?? 0;
      } else if (r.status === 'APPROVED') {
        consumed += r.approved_qty ?? r.requested_qty;
      } else {
        consumed += r.requested_qty;
      }
    }
    return Math.max(0, item.quantity - consumed);
  }

  unitCogsForItem(item: LockedOrderItemRow): string {
    if (item.cogs_amount === null || item.quantity <= 0) {
      return '0.00';
    }
    const cogsCents = moneyToCents(item.cogs_amount);
    if (cogsCents <= 0n) return '0.00';
    return centsToMoney(cogsCents / BigInt(item.quantity));
  }

  /**
   * Computes net return, tax return, and COGS reversal in exact cents while guaranteeing
   * cumulative totals never exceed the order's delivered net, VAT, or line COGS.
   */
  calculateReturnAmounts(
    order: LockedOrderRow,
    items: LockedOrderItemRow[],
    orderReturns: LockedReturnRow[],
    targetItem: LockedOrderItemRow,
    qty: number,
    disposition: 'RESTOCKABLE' | 'UNSELLABLE',
  ): {
    netReturnAmount: string;
    taxReturnAmount: string;
    cogsReversalAmount: string;
    unitCost: string;
  } {
    const subtotalCents = moneyToCents(order.subtotal);
    const orderDiscountCents = moneyToCents(order.discount_amount);
    const orderNetCents = subtotalCents - orderDiscountCents;
    const orderTaxCents = moneyToCents(order.tax_amount);

    const completedReturns = orderReturns.filter((r) => r.status === 'COMPLETED');
    let completedOrderNetCents = 0n;
    let completedOrderTaxCents = 0n;
    let completedOrderGrossCents = 0n;
    let itemCompletedTaxCents = 0n;
    let itemCompletedCogsCents = 0n;
    let itemCompletedQty = 0;

    const itemById = new Map(items.map((it) => [it.id, it]));
    for (const r of completedReturns) {
      completedOrderNetCents += moneyToCents(r.net_return_amount);
      completedOrderTaxCents += moneyToCents(r.tax_return_amount);
      const rItem = itemById.get(r.order_item_id);
      const rQty = r.approved_qty ?? 0;
      if (rItem) {
        completedOrderGrossCents += BigInt(rQty) * moneyToCents(rItem.unit_price);
      }
      if (r.order_item_id === targetItem.id) {
        itemCompletedQty += rQty;
        itemCompletedTaxCents += moneyToCents(r.tax_return_amount);
        itemCompletedCogsCents += moneyToCents(r.cogs_reversal_amount);
      }
    }

    const grossPortionCents = BigInt(qty) * moneyToCents(targetItem.unit_price);
    const remainingOrderNetCap = orderNetCents - completedOrderNetCents;
    const remainingOrderGrossAfterThis = subtotalCents - completedOrderGrossCents - grossPortionCents;

    let netCents: bigint;
    if (remainingOrderNetCap <= 0n || subtotalCents <= 0n) {
      netCents = 0n;
    } else if (remainingOrderGrossAfterThis === 0n) {
      netCents = remainingOrderNetCap;
    } else {
      const discountShare = (orderDiscountCents * grossPortionCents) / subtotalCents;
      const proportional = grossPortionCents - discountShare;
      netCents = proportional > remainingOrderNetCap ? remainingOrderNetCap : proportional;
      if (netCents < 0n) netCents = 0n;
    }

    const itemTaxCents = moneyToCents(targetItem.tax_amount);
    const remainingOrderTaxCap = orderTaxCents - completedOrderTaxCents;
    let taxCents: bigint;
    if (remainingOrderTaxCap <= 0n) {
      taxCents = 0n;
    } else if (itemTaxCents > 0n) {
      if (itemCompletedQty + qty === targetItem.quantity) {
        taxCents = itemTaxCents - itemCompletedTaxCents;
      } else {
        taxCents = (itemTaxCents * BigInt(qty)) / BigInt(targetItem.quantity);
      }
    } else if (subtotalCents > 0n && orderTaxCents > 0n) {
      taxCents =
        remainingOrderGrossAfterThis === 0n
          ? remainingOrderTaxCap
          : (orderTaxCents * grossPortionCents) / subtotalCents;
    } else {
      taxCents = 0n;
    }
    if (taxCents > remainingOrderTaxCap) taxCents = remainingOrderTaxCap;
    if (taxCents < 0n) taxCents = 0n;

    const unitCost = this.unitCogsForItem(targetItem);
    let cogsReversalCents = 0n;
    if (disposition === 'RESTOCKABLE' && targetItem.cogs_amount !== null) {
      const itemCogsCents = moneyToCents(targetItem.cogs_amount);
      const remainingItemCogsCap = itemCogsCents - itemCompletedCogsCents;
      if (remainingItemCogsCap > 0n) {
        if (itemCompletedQty + qty === targetItem.quantity) {
          cogsReversalCents = remainingItemCogsCap;
        } else {
          cogsReversalCents = (itemCogsCents * BigInt(qty)) / BigInt(targetItem.quantity);
          if (cogsReversalCents > remainingItemCogsCap) {
            cogsReversalCents = remainingItemCogsCap;
          }
        }
      }
    }

    return {
      netReturnAmount: centsToMoney(netCents),
      taxReturnAmount: centsToMoney(taxCents),
      cogsReversalAmount: centsToMoney(cogsReversalCents),
      unitCost,
    };
  }

  /**
   * When a return request transitions from `RECEIVED_PENDING_APPROVAL` after
   * approval decision (`REJECTED` or reduced partial `approvedQty < requested_qty`),
   * releases any unaccepted quarantined goods back out cleanly so physical/ledger counts stay exact.
   */
  async reconcileQuarantineOnDecision(
    client: PoolClient,
    params: {
      returnRow: LockedReturnRow;
      item: LockedOrderItemRow;
      decision: 'APPROVED' | 'REJECTED';
      approvedQty: number;
      actorUserId: string;
      decisionKey: string;
    },
  ) {
    if (params.returnRow.received_at === null) return;
    const releaseQty =
      params.decision === 'REJECTED'
        ? params.returnRow.requested_qty
        : Math.max(0, params.returnRow.requested_qty - params.approvedQty);

    if (releaseQty <= 0) return;

    await this.inventoryReturn.releaseReturnQuarantineOutOnClient(client, {
      returnRequestId: params.returnRow.id,
      orderItemId: params.item.id,
      productId: params.item.product_id,
      productKind: params.item.product_kind,
      quantity: releaseQty,
      vehicleUnitId: params.returnRow.vehicle_unit_id,
      unitCost: this.unitCogsForItem(params.item),
      actorUserId: params.actorUserId,
      operationKey: `return-decision-release:${params.returnRow.id}:${params.decisionKey}`,
    });
  }

  async voidActiveWarrantiesOnReturnClient(
    client: PoolClient,
    orderItemId: string,
    vehicleUnitId: string | null,
  ) {
    const active = await client.query<{ id: string }>(
      `SELECT id::text AS id
       FROM warranties
       WHERE order_item_id = $1
         AND ($2::bigint IS NULL OR vehicle_unit_id = $2::bigint)
         AND status = 'ACTIVE'
       ORDER BY id ASC
       FOR UPDATE`,
      [orderItemId, vehicleUnitId],
    );
    if (!active.rows.length) return;
    await client.query(
      `UPDATE warranties
       SET status = 'VOID'
       WHERE id = ANY($1::bigint[])`,
      [active.rows.map((r) => r.id)],
    );
  }
}
