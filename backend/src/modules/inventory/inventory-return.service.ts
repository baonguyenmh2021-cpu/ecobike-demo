import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

export interface ReceiveReturnInventoryParams {
  returnRequestId: string;
  orderId: string;
  orderItemId: string;
  productId: string;
  productKind: string;
  quantity: number;
  vehicleUnitId: string | null;
  unitCost: string;
  actorUserId: string;
  operationKey: string;
}

export interface ReleaseReturnInventoryParams {
  returnRequestId: string;
  orderItemId: string;
  productId: string;
  productKind: string;
  quantity: number;
  vehicleUnitId: string | null;
  unitCost: string;
  actorUserId: string;
  operationKey: string;
}

export interface CompleteReturnQcInventoryParams {
  productId: string;
  productKind: string;
  quantity: number;
  vehicleUnitId: string | null;
  unitCost: string;
  disposition: 'RESTOCKABLE' | 'UNSELLABLE';
}

@Injectable()
export class InventoryReturnService {
  constructor(private readonly notifications: StockNotificationsService) {}

  private async lockProductAndInventory(client: PoolClient, productId: string) {
    await client.query('SELECT id FROM products WHERE id = $1 FOR SHARE', [productId]);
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
      throw new ConflictException('Tồn kho hiện tại không hợp lệ để cập nhật.');
    }
    return stock;
  }

  private async lockVehicleUnit(client: PoolClient, vehicleUnitId: string, productId: string) {
    const row = (
      await client.query<{
        id: string;
        product_id: string;
        status: string;
        reserved_order_id: string | null;
      }>(
        `SELECT id::text AS id,
                product_id::text AS product_id,
                status,
                reserved_order_id::text AS reserved_order_id
         FROM vehicle_units
         WHERE id = $1 AND product_id = $2
         FOR UPDATE`,
        [vehicleUnitId, productId],
      )
    ).rows[0];
    if (!row) {
      throw new ConflictException('Không tìm thấy số khung thuộc sản phẩm của dòng đơn hàng.');
    }
    return row;
  }

  /**
   * Moves returned units into physical quarantine (`RETURN_IN`), keeping sellable
   * `available_quantity` unchanged until approval + QC completion.
   */
  async receiveReturnIntoQuarantineOnClient(
    client: PoolClient,
    params: ReceiveReturnInventoryParams,
  ) {
    if (!Number.isSafeInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestException('Số lượng tiếp nhận đổi trả phải lớn hơn 0.');
    }
    const stock = await this.lockProductAndInventory(client, params.productId);
    if (BigInt(stock.quantity_on_hand) + BigInt(params.quantity) > 2147483647n) {
      throw new ConflictException('Vượt giới hạn số lượng tồn kho.');
    }

    if (params.productKind === 'VEHICLE') {
      if (params.quantity !== 1 || !params.vehicleUnitId) {
        throw new ConflictException('Xe đổi trả phải gắn đúng một số khung duy nhất.');
      }
      const unit = await this.lockVehicleUnit(client, params.vehicleUnitId, params.productId);
      if (
        !['DELIVERED', 'ALLOCATED'].includes(unit.status) ||
        (unit.reserved_order_id !== null && unit.reserved_order_id !== params.orderId)
      ) {
        throw new ConflictException('Số khung hiện tại không ở trạng thái đã bàn giao để tiếp nhận đổi trả.');
      }
      await client.query(
        `UPDATE vehicle_units
         SET status = 'RETURN_QC', reserved_order_id = NULL
         WHERE id = $1`,
        [params.vehicleUnitId],
      );
    } else if (params.vehicleUnitId) {
      throw new BadRequestException('Phụ kiện không dùng số khung.');
    }

    await client.query(
      `UPDATE inventories
       SET quantity_on_hand = quantity_on_hand + $2,
           quarantine_quantity = quarantine_quantity + $2,
           version = version + 1
       WHERE product_id = $1`,
      [params.productId, params.quantity],
    );

    await client.query(
      `INSERT INTO stock_movements(
         product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
         source_type, source_id, source_line_id, operation_key, actor_id
       ) VALUES ($1, $2, 'RETURN_IN', $3, $4, 'RETURN_REQUEST', $5, $6, $7, $8)`,
      [
        params.productId,
        params.vehicleUnitId,
        params.quantity,
        params.unitCost,
        params.returnRequestId,
        params.orderItemId,
        params.operationKey,
        params.actorUserId,
      ],
    );

    await this.notifications.sync(client, params.productId);
  }

  /**
   * Reverses temporary return quarantine out to the customer when a previously
   * received return (or partial excess qty) is rejected or fails QC.
   */
  async releaseReturnQuarantineOutOnClient(
    client: PoolClient,
    params: ReleaseReturnInventoryParams,
  ) {
    if (!Number.isSafeInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestException('Số lượng xuất trả khỏi cách ly không hợp lệ.');
    }
    const stock = await this.lockProductAndInventory(client, params.productId);
    if (
      stock.quantity_on_hand < params.quantity ||
      stock.quarantine_quantity < params.quantity
    ) {
      throw new ConflictException('Tồn cách ly không đủ để hoàn trả hàng cho khách.');
    }

    if (params.productKind === 'VEHICLE') {
      if (params.quantity !== 1 || !params.vehicleUnitId) {
        throw new ConflictException('Xe hoàn trả phải gắn đúng một số khung.');
      }
      const unit = await this.lockVehicleUnit(client, params.vehicleUnitId, params.productId);
      if (unit.status !== 'RETURN_QC') {
        throw new ConflictException('Số khung không nằm trong trạng thái chờ QC đổi trả.');
      }
      await client.query(
        `UPDATE vehicle_units
         SET status = 'DELIVERED', reserved_order_id = NULL
         WHERE id = $1`,
        [params.vehicleUnitId],
      );
    }

    await client.query(
      `UPDATE inventories
       SET quantity_on_hand = quantity_on_hand - $2,
           quarantine_quantity = quarantine_quantity - $2,
           version = version + 1
       WHERE product_id = $1`,
      [params.productId, params.quantity],
    );

    await client.query(
      `INSERT INTO stock_movements(
         product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
         source_type, source_id, source_line_id, operation_key, actor_id
       ) VALUES ($1, $2, 'RETURN_REJECT_OUT', $3, $4, 'RETURN_REQUEST', $5, $6, $7, $8)`,
      [
        params.productId,
        params.vehicleUnitId,
        -params.quantity,
        params.unitCost,
        params.returnRequestId,
        params.orderItemId,
        params.operationKey,
        params.actorUserId,
      ],
    );

    await this.notifications.sync(client, params.productId);
  }

  /**
   * Finalizes post-approval QC disposition without altering physical ledger balance:
   * restockable units release quarantine into sellable stock, while unsellable units
   * remain quarantined (`UNSELLABLE`).
   */
  async completeReturnQcOnClient(
    client: PoolClient,
    params: CompleteReturnQcInventoryParams,
  ) {
    if (!Number.isSafeInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestException('Số lượng kiểm tra QC đổi trả không hợp lệ.');
    }
    const stock = await this.lockProductAndInventory(client, params.productId);
    if (stock.quarantine_quantity < params.quantity) {
      throw new ConflictException('Số lượng hàng đang cách ly không khớp kết quả QC đổi trả.');
    }

    if (params.productKind === 'VEHICLE') {
      if (params.quantity !== 1 || !params.vehicleUnitId) {
        throw new ConflictException('Xe đổi trả phải gắn đúng một số khung.');
      }
      const unit = await this.lockVehicleUnit(client, params.vehicleUnitId, params.productId);
      if (unit.status !== 'RETURN_QC') {
        throw new ConflictException('Số khung không ở trạng thái chờ QC đổi trả.');
      }
      await client.query(
        `UPDATE vehicle_units
         SET status = $2, reserved_order_id = NULL
         WHERE id = $1`,
        [params.vehicleUnitId, params.disposition === 'RESTOCKABLE' ? 'AVAILABLE' : 'UNSELLABLE'],
      );
    }

    if (params.disposition === 'RESTOCKABLE') {
      await client.query(
        `UPDATE inventories
         SET quarantine_quantity = quarantine_quantity - $2,
             version = version + 1,
             average_unit_cost = CASE
               WHEN $3::text = 'VEHICLE' OR (quantity_on_hand - quarantine_quantity + $2) <= 0
                 THEN average_unit_cost
               ELSE round(
                 (COALESCE(average_unit_cost, 0) * (quantity_on_hand - quarantine_quantity) + $4::numeric * $2::int)
                 / (quantity_on_hand - quarantine_quantity + $2::int),
                 2
               )
             END
         WHERE product_id = $1`,
        [params.productId, params.quantity, params.productKind, params.unitCost],
      );
    } else {
      await client.query(
        `UPDATE inventories
         SET version = version + 1
         WHERE product_id = $1`,
        [params.productId],
      );
    }

    await this.notifications.sync(client, params.productId);
  }
}
