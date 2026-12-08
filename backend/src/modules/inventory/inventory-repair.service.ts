import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

export interface IssueRepairPartParams {
  repairTicketId: string;
  productId: string;
  quantity: number;
  actorUserId: string;
  operationKey: string;
}

export interface ReturnRepairPartParams {
  repairTicketId: string;
  repairPartId: string;
  productId: string;
  quantity: number;
  unitCost: string;
  actorUserId: string;
  operationKey: string;
}

@Injectable()
export class InventoryRepairService {
  constructor(private readonly notifications: StockNotificationsService) {}

  private async lockAccessoryProductAndInventory(client: PoolClient, productId: string) {
    const product = (
      await client.query<{
        id: string;
        sku: string;
        name: string;
        product_kind: string;
        status: string;
      }>(
        `SELECT id::text AS id, sku, name, product_kind, status
         FROM products
         WHERE id = $1
         FOR SHARE`,
        [productId],
      )
    ).rows[0];
    if (!product) {
      throw new NotFoundException('Không tìm thấy phụ tùng sửa chữa.');
    }
    if (product.product_kind !== 'ACCESSORY') {
      throw new ConflictException('Chỉ được xuất/hoàn phụ tùng (ACCESSORY) trong phiếu sửa chữa.');
    }

    await client.query(
      'INSERT INTO inventories(product_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [productId],
    );
    const stock = (
      await client.query<{
        product_id: string;
        quantity_on_hand: number;
        reserved_quantity: number;
        quarantine_quantity: number;
        average_unit_cost: string | null;
        version: number;
      }>(
        `SELECT product_id::text AS product_id,
                quantity_on_hand,
                reserved_quantity,
                quarantine_quantity,
                average_unit_cost::text AS average_unit_cost,
                version
         FROM inventories
         WHERE product_id = $1
         FOR UPDATE`,
        [productId],
      )
    ).rows[0];
    if (!stock || stock.version >= 2147483647) {
      throw new ConflictException('Sổ tồn kho phụ tùng hiện không hợp lệ.');
    }
    return { product, stock };
  }

  async issueRepairPartOnClient(
    client: PoolClient,
    params: IssueRepairPartParams,
  ): Promise<{
    stockMovementId: string;
    unitCost: string;
    sku: string;
    name: string;
    availableBefore: number;
  }> {
    if (!Number.isSafeInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestException('Số lượng xuất phụ tùng phải là số nguyên dương.');
    }

    const { product, stock } = await this.lockAccessoryProductAndInventory(
      client,
      params.productId,
    );

    const available =
      stock.quantity_on_hand - stock.reserved_quantity - stock.quarantine_quantity;
    if (available < params.quantity) {
      throw new ConflictException(
        `Không đủ tồn khả dụng cho phụ tùng ${product.sku} (khả dụng ${available}, yêu cầu ${params.quantity}).`,
      );
    }
    if (
      stock.average_unit_cost === null ||
      !Number.isFinite(Number(stock.average_unit_cost)) ||
      Number(stock.average_unit_cost) < 0
    ) {
      throw new ConflictException(
        `Phụ tùng ${product.sku} chưa có giá vốn bình quân hợp lệ để hạch toán xuất kho.`,
      );
    }

    const updated = await client.query(
      `UPDATE inventories
       SET quantity_on_hand = quantity_on_hand - $2,
           version = version + 1
       WHERE product_id = $1
         AND (quantity_on_hand - reserved_quantity - quarantine_quantity) >= $2`,
      [params.productId, params.quantity],
    );
    if (updated.rowCount !== 1) {
      throw new ConflictException('Tồn kho phụ tùng vừa thay đổi; không thể xuất.');
    }

    const move = (
      await client.query<{ id: string }>(
        `INSERT INTO stock_movements(
           product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
           source_type, source_id, operation_key, actor_id
         ) VALUES ($1, NULL, 'REPAIR_ISSUE', $2, $3, 'REPAIR', $4, $5, $6)
         RETURNING id::text AS id`,
        [
          params.productId,
          -params.quantity,
          stock.average_unit_cost,
          params.repairTicketId,
          params.operationKey,
          params.actorUserId,
        ],
      )
    ).rows[0];

    await this.notifications.sync(client, params.productId);

    return {
      stockMovementId: move.id,
      unitCost: stock.average_unit_cost,
      sku: product.sku,
      name: product.name,
      availableBefore: available,
    };
  }

  async returnRepairPartOnClient(
    client: PoolClient,
    params: ReturnRepairPartParams,
  ): Promise<{ stockMovementId: string; unitCost: string; sku: string; name: string }> {
    if (!Number.isSafeInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestException('Số lượng hoàn phụ tùng phải là số nguyên dương.');
    }
    if (!Number.isFinite(Number(params.unitCost)) || Number(params.unitCost) < 0) {
      throw new ConflictException('Giá vốn hoàn phụ tùng không hợp lệ.');
    }

    const { product } = await this.lockAccessoryProductAndInventory(
      client,
      params.productId,
    );

    const updated = await client.query(
      `UPDATE inventories
       SET quantity_on_hand = quantity_on_hand + $2,
           version = version + 1,
           average_unit_cost = CASE
             WHEN (quantity_on_hand - quarantine_quantity + $2) <= 0 THEN average_unit_cost
             ELSE round(
               (COALESCE(average_unit_cost, 0) * (quantity_on_hand - quarantine_quantity) + $3::numeric * $2::int)
               / (quantity_on_hand - quarantine_quantity + $2::int),
               2
             )
           END
       WHERE product_id = $1`,
      [params.productId, params.quantity, params.unitCost],
    );
    if (updated.rowCount !== 1) {
      throw new ConflictException('Không thể cập nhật tồn kho khi hoàn phụ tùng.');
    }

    const move = (
      await client.query<{ id: string }>(
        `INSERT INTO stock_movements(
           product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
           source_type, source_id, source_line_id, operation_key, actor_id
         ) VALUES ($1, NULL, 'REPAIR_RETURN', $2, $3, 'REPAIR', $4, $5, $6, $7)
         RETURNING id::text AS id`,
        [
          params.productId,
          params.quantity,
          params.unitCost,
          params.repairTicketId,
          params.repairPartId,
          params.operationKey,
          params.actorUserId,
        ],
      )
    ).rows[0];

    await this.notifications.sync(client, params.productId);

    return {
      stockMovementId: move.id,
      unitCost: params.unitCost,
      sku: product.sku,
      name: product.name,
    };
  }
}
