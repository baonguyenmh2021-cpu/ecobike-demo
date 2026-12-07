import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

export interface PosIssueLineInput {
  orderItemId: string;
  productId: string;
  productKind: string;
  quantity: number;
  vehicleUnitId: string | null;
}

@Injectable()
export class InventoryPosIssueService {
  constructor(private readonly notifications: StockNotificationsService) {}

  async issuePosLinesOnClient(
    client: PoolClient,
    params: {
      orderId: string;
      actorUserId: string;
      lines: PosIssueLineInput[];
    },
  ) {
    if (params.lines.length === 0) {
      throw new BadRequestException('Đơn hàng POS phải có ít nhất một dòng hàng.');
    }

    const productIds = Array.from(new Set(params.lines.map((l) => l.productId))).sort((a, b) =>
      BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0,
    );

    // Match UC28/UC30 global lock order: SHARE products, FOR UPDATE inventories sorted, FOR UPDATE vehicle_units sorted.
    await client.query(
      'SELECT id FROM products WHERE id = ANY($1::bigint[]) ORDER BY id ASC FOR SHARE',
      [productIds],
    );
    const invRows = (
      await client.query<{
        product_id: string;
        quantity_on_hand: number;
        reserved_quantity: number;
        quarantine_quantity: number;
        average_unit_cost: string | null;
      }>(
        `SELECT product_id::text AS product_id, quantity_on_hand, reserved_quantity,
                quarantine_quantity, average_unit_cost::text AS average_unit_cost
         FROM inventories
         WHERE product_id = ANY($1::bigint[])
         ORDER BY product_id ASC
         FOR UPDATE`,
        [productIds],
      )
    ).rows;
    const invMap = new Map(invRows.map((r) => [r.product_id, r]));

    const vehicleUnitIds = params.lines
      .filter((l) => l.vehicleUnitId !== null)
      .map((l) => l.vehicleUnitId as string);
    if (new Set(vehicleUnitIds).size !== vehicleUnitIds.length) {
      throw new ConflictException('Không được chọn trùng số khung cho nhiều dòng hàng.');
    }
    const sortedUnitIds = [...vehicleUnitIds].sort((a, b) =>
      BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0,
    );
    const unitMap = new Map<
      string,
      { id: string; product_id: string; status: string; actual_cost: string | null; frame_number: string }
    >();
    if (sortedUnitIds.length > 0) {
      const unitRows = (
        await client.query<{
          id: string;
          product_id: string;
          status: string;
          actual_cost: string | null;
          frame_number: string;
        }>(
          `SELECT id::text AS id, product_id::text AS product_id, status,
                  actual_cost::text AS actual_cost, frame_number
           FROM vehicle_units
           WHERE id = ANY($1::bigint[])
           ORDER BY id ASC
           FOR UPDATE`,
          [sortedUnitIds],
        )
      ).rows;
      for (const u of unitRows) {
        unitMap.set(u.id, u);
      }
    }

    const issued: Array<{ orderItemId: string; productId: string; vehicleUnitId: string | null; frameNumber: string | null }> = [];
    const touchedProducts = new Set<string>();

    for (const line of params.lines) {
      const inv = invMap.get(line.productId);
      if (!inv) {
        throw new ConflictException('Sản phẩm chưa có bản ghi tồn kho.');
      }
      const available = inv.quantity_on_hand - inv.reserved_quantity - inv.quarantine_quantity;
      if (available < line.quantity || line.quantity <= 0) {
        throw new ConflictException('Tồn kho khả dụng không đủ để xuất bán tại quầy.');
      }

      let unitCost = inv.average_unit_cost;
      let frameNumber: string | null = null;
      if (line.productKind === 'VEHICLE') {
        if (line.quantity !== 1 || !line.vehicleUnitId) {
          throw new BadRequestException('Mỗi xe xuất bán phải chọn đúng một số khung hợp lệ.');
        }
        const unit = unitMap.get(line.vehicleUnitId);
        if (!unit || unit.product_id !== line.productId || unit.status !== 'AVAILABLE') {
          throw new ConflictException('Số khung không khả dụng hoặc không khớp sản phẩm.');
        }
        const linked = await client.query(
          'SELECT 1 FROM order_items WHERE vehicle_unit_id = $1 AND id <> $2 LIMIT 1',
          [line.vehicleUnitId, line.orderItemId],
        );
        if (linked.rowCount) {
          throw new ConflictException('Số khung đã được gắn cho đơn hàng khác.');
        }
        unitCost = unit.actual_cost;
        frameNumber = unit.frame_number;
      } else if (line.vehicleUnitId) {
        throw new BadRequestException('Phụ kiện không sử dụng số khung.');
      }

      if (unitCost === null || !Number.isFinite(Number(unitCost)) || Number(unitCost) < 0) {
        throw new ConflictException('Chưa có giá vốn hợp lệ để xuất kho.');
      }

      const updInv = await client.query(
        `UPDATE inventories
         SET quantity_on_hand = quantity_on_hand - $2,
             version = version + 1
         WHERE product_id = $1
           AND (quantity_on_hand - reserved_quantity - quarantine_quantity) >= $2`,
        [line.productId, line.quantity],
      );
      if (updInv.rowCount !== 1) {
        throw new ConflictException('Tồn kho khả dụng thay đổi; không thể xuất kho.');
      }
      inv.quantity_on_hand -= line.quantity;
      touchedProducts.add(line.productId);

      if (line.vehicleUnitId) {
        await client.query(
          `UPDATE vehicle_units
           SET status = 'DELIVERED', reserved_order_id = NULL
           WHERE id = $1`,
          [line.vehicleUnitId],
        );
      }

      await client.query(
        `UPDATE order_items
         SET vehicle_unit_id = $2,
             cogs_amount = $3::numeric * quantity
         WHERE id = $1`,
        [line.orderItemId, line.vehicleUnitId, unitCost],
      );

      await client.query(
        `INSERT INTO stock_movements(
           product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
           source_type, source_id, source_line_id, operation_key, actor_id
         ) VALUES ($1, $2, 'SALE_ISSUE', $3, $4, 'ORDER', $5, $6, $7, $8)`,
        [
          line.productId,
          line.vehicleUnitId,
          -line.quantity,
          unitCost,
          params.orderId,
          line.orderItemId,
          `order-item-issue:${line.orderItemId}`,
          params.actorUserId,
        ],
      );

      issued.push({
        orderItemId: line.orderItemId,
        productId: line.productId,
        vehicleUnitId: line.vehicleUnitId,
        frameNumber,
      });
    }

    for (const productId of touchedProducts) {
      await this.notifications.sync(client, productId);
    }

    return issued;
  }
}
