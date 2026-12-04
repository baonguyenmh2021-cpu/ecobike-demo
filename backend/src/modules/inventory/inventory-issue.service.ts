import { BadRequestException, ConflictException, Injectable,
  NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

interface Reservation {
  id: string; status: string; quantity: number; order_item_id: string;
  order_id: string; order_code: string; order_status: string;
  product_id: string; sku: string; name: string; product_kind: string;
  vehicle_unit_id: string | null; frame_number: string | null;
  average_unit_cost: string | null;
  expires_at: Date;
}

@Injectable()
export class InventoryIssueService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService,
    private readonly notifications: StockNotificationsService) {}

  async list(page: number) {
    const result = await this.database.query<Reservation & { total_count: number }>(`
      WITH matches AS (SELECT r.id,r.status,r.quantity,r.expires_at,
        oi.id AS order_item_id,o.id AS order_id,o.code AS order_code,
        o.status AS order_status,p.id AS product_id,p.sku,p.name,p.product_kind,
        oi.vehicle_unit_id,i.average_unit_cost
        FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
        JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id
        JOIN inventories i ON i.product_id=p.id
        WHERE o.channel='ONLINE' AND o.status IN ('CONFIRMED','PICKED')
      ), total AS (SELECT count(*)::int AS total_count FROM matches),
      page AS (SELECT * FROM matches ORDER BY id DESC LIMIT 20 OFFSET $1)
      SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [(page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      reservations: result.rows.filter((row) => row.id).map((row) => ({
        id: row.id, status: row.status, quantity: row.quantity,
        orderCode: row.order_code, orderStatus: row.order_status,
        sku: row.sku, name: row.name, productKind: row.product_kind,
        expiresAt: row.expires_at,
      })) };
  }

  private async get(id: string) {
    const result = await this.database.query<Reservation>(`SELECT r.id,r.status,
      r.quantity,r.expires_at,oi.id AS order_item_id,o.id AS order_id,
      o.code AS order_code,o.status AS order_status,p.id AS product_id,
      p.sku,p.name,p.product_kind,oi.vehicle_unit_id,v.frame_number,
      i.average_unit_cost
      FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
      JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id
      JOIN inventories i ON i.product_id=p.id
      LEFT JOIN vehicle_units v ON v.id=oi.vehicle_unit_id WHERE r.id=$1`, [id]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy phiếu giữ.');
    return result.rows[0];
  }

  async detail(id: string) {
    const row = await this.get(id);
    return { id: row.id, status: row.status, quantity: row.quantity,
      orderCode: row.order_code, orderStatus: row.order_status,
      sku: row.sku, name: row.name, productKind: row.product_kind,
      vehicleUnitId: row.vehicle_unit_id, vehicleFrameNumber: row.frame_number,
      expiresAt: row.expires_at };
  }

  async vehicles(id: string) {
    const row = await this.get(id);
    if (row.product_kind !== 'VEHICLE') return { vehicles: [] };
    const result = await this.database.query<{ id: string; frame_number: string;
      status: string }>(`SELECT v.id,v.frame_number,v.status FROM vehicle_units v
      WHERE v.product_id=$1 AND v.actual_cost IS NOT NULL AND
        (v.status='AVAILABLE' OR
        (v.status='RESERVED' AND v.reserved_order_id=$2))
        AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.vehicle_unit_id=v.id
          AND oi.id<>$3)
      ORDER BY v.frame_number LIMIT 100`, [row.product_id, row.order_id,
        row.order_item_id]);
    return { vehicles: result.rows.map((unit) => ({ id: unit.id,
      frameNumber: unit.frame_number, status: unit.status })) };
  }

  async issue(id: string, vehicleUnitId: string | undefined, actorId: string) {
    return this.transactions.run(async (client) => {
      // All order writers lock the order before reservation/inventory rows.
      const hint = (await client.query<{order_id:string}>(
        'SELECT oi.order_id::text AS order_id FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE r.id=$1', [id])).rows[0];
      if (!hint) throw new NotFoundException('Reservation not found.');
      await client.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE', [hint.order_id]);
      // Product is read-only here. SHARE keeps it stable while remaining compatible
      // with stock-ledger foreign-key KEY SHARE locks from another inventory writer.
      const result = await client.query<Reservation & { item_quantity: number }>(`
        SELECT r.id,r.status,r.quantity,r.expires_at,oi.id AS order_item_id,
          oi.quantity AS item_quantity,oi.vehicle_unit_id,o.id AS order_id,
          o.code AS order_code,o.status AS order_status,p.id AS product_id,
          p.sku,p.name,p.product_kind,i.average_unit_cost
        FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
        JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id
        JOIN inventories i ON i.product_id=p.id WHERE r.id=$1
        FOR UPDATE OF r,oi,o,i FOR SHARE OF p`, [id]);
      const row = result.rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy phiếu giữ.');
      if (row.status === 'ISSUED') {
        const movement = await client.query(`SELECT 1 FROM stock_movements
          WHERE operation_key=$1`, [`order-item-issue:${row.order_item_id}`]);
        if (!movement.rowCount) throw new ConflictException('Phiếu xuất thiếu biến động kho.');
        return { reservationId: id, orderCode: row.order_code,
          status: 'ISSUED', changed: false };
      }
      if (row.status !== 'HELD' || row.order_status !== 'CONFIRMED' ||
        row.quantity !== row.item_quantity) {
        throw new ConflictException('Phiếu giữ hoặc trạng thái đơn không hợp lệ.');
      }
      let unitCost = row.average_unit_cost;
      let selectedVehicle: string | null = null;
      if (row.product_kind === 'VEHICLE') {
        if (row.quantity !== 1 || !vehicleUnitId) {
          throw new ConflictException('Mỗi dòng xe cần một số khung hợp lệ.');
        }
        if (row.vehicle_unit_id && row.vehicle_unit_id !== vehicleUnitId) {
          throw new ConflictException('Số khung đã gán cho dòng đơn.');
        }
        const unit = await client.query<{ id: string; actual_cost: string | null }>(`
          SELECT id,actual_cost FROM vehicle_units WHERE id=$1 AND product_id=$2
          AND (status='AVAILABLE' OR (status='RESERVED' AND reserved_order_id=$3))
          FOR UPDATE`, [vehicleUnitId, row.product_id, row.order_id]);
        if (!unit.rows[0]) throw new ConflictException('Số khung không khả dụng cho đơn.');
        const linked = await client.query(`SELECT 1 FROM order_items WHERE
          vehicle_unit_id=$1 AND id<>$2 LIMIT 1`, [vehicleUnitId, row.order_item_id]);
        if (linked.rowCount) throw new ConflictException('Số khung đã gắn dòng đơn khác.');
        unitCost = unit.rows[0].actual_cost;
        selectedVehicle = vehicleUnitId;
      } else if (vehicleUnitId || row.vehicle_unit_id) {
        throw new BadRequestException('Phụ kiện không dùng số khung.');
      }
      if (unitCost == null || !Number.isFinite(Number(unitCost)) || Number(unitCost) < 0) {
        throw new ConflictException('Chưa có giá vốn hợp lệ để xuất kho.');
      }
      const inventory = await client.query(`UPDATE inventories SET
        quantity_on_hand=quantity_on_hand-$2,
        reserved_quantity=reserved_quantity-$2,version=version+1
        WHERE product_id=$1 AND quantity_on_hand>=$2 AND reserved_quantity>=$2`,
      [row.product_id, row.quantity]);
      if (inventory.rowCount !== 1) throw new ConflictException('Tồn kho và giữ hàng không khớp.');
      await this.notifications.sync(client, row.product_id);
      if (selectedVehicle) {
        await client.query(`UPDATE vehicle_units SET status='ALLOCATED',
          reserved_order_id=$2 WHERE id=$1`, [selectedVehicle, row.order_id]);
      }
      await client.query(`UPDATE order_items SET vehicle_unit_id=$2,
        cogs_amount=$3::numeric*quantity WHERE id=$1`,
      [row.order_item_id, selectedVehicle, unitCost]);
      await client.query(`UPDATE inventory_reservations SET status='ISSUED'
        WHERE id=$1`, [id]);
      await client.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,
        movement_type,signed_qty,unit_cost,source_type,source_id,source_line_id,
        operation_key,actor_id) VALUES ($1,$2,'SALE_ISSUE',$3,$4,'ORDER',$5,$6,$7,$8)`,
      [row.product_id, selectedVehicle, -row.quantity, unitCost,
        row.order_id, row.order_item_id, `order-item-issue:${row.order_item_id}`, actorId]);
      const remaining = await client.query(`SELECT 1 FROM order_items oi LEFT JOIN
        inventory_reservations r ON r.order_item_id=oi.id WHERE oi.order_id=$1
        AND (r.id IS NULL OR r.status<>'ISSUED') LIMIT 1`, [row.order_id]);
      if (!remaining.rowCount) {
        await client.query(`UPDATE orders SET status='PICKED',version=version+1
          WHERE id=$1 AND status='CONFIRMED'`, [row.order_id]);
      }
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'RESERVATION_ISSUED','inventory_reservations',$2,$3::json)`,
      [actorId, id, JSON.stringify({ orderId: row.order_id,
        productId: row.product_id, vehicleUnitId: selectedVehicle })]);
      return { reservationId: id, orderCode: row.order_code,
        status: 'ISSUED', changed: true };
    });
  }
}
