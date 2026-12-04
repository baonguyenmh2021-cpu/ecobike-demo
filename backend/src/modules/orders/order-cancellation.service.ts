import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { TransactionService } from '../../database/transaction.service';
import { OrderTrackingService } from './order-tracking.service';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

@Injectable()
export class OrderCancellationService {
  constructor(private readonly transactions: TransactionService,
    private readonly tracking: OrderTrackingService,
    private readonly notifications: StockNotificationsService) {}

  async cancel(code: string, cookie: string | undefined, csrf: string | undefined,
    reason: string) {
    if (reason.length < 5) throw new BadRequestException('Lý do hủy quá ngắn.');
    await this.tracking.detail(code, cookie);
    this.tracking.requireCancellationToken(code, cookie, csrf);
    return this.transactions.run(async (client) => {
      const order = await client.query<{ id: string; status: string;
        payment_status: string }>(`SELECT id,status,payment_status FROM orders
        WHERE code=$1 FOR UPDATE`, [code]);
      const row = order.rows[0];
      if (!row) throw new ConflictException('Đơn không còn tồn tại.');
      if (row.status === 'CANCELED' || row.status === 'CANCEL_REQUESTED') {
        return { code, status: row.status, changed: false };
      }
      if (row.status !== 'PLACED' && row.status !== 'CONFIRMED') {
        throw new ConflictException('Đơn đã chuyển xử lý; cần quy trình thu hồi hoặc đổi trả.');
      }
      const handoff = await client.query(`SELECT 1 FROM shipments
        WHERE order_id=$1 AND shipment_type='OUTBOUND' AND status NOT IN
        ('DRAFT','PENDING','CANCELED') LIMIT 1`, [row.id]);
      if (handoff.rowCount) {
        throw new ConflictException('Đơn đã bàn giao vận chuyển; cần quy trình thu hồi.');
      }
      const issued = await client.query(`SELECT 1 FROM order_items oi JOIN
        inventory_reservations r ON r.order_item_id=oi.id
        WHERE oi.order_id=$1 AND r.status='ISSUED' LIMIT 1`, [row.id]);
      if (issued.rowCount) {
        throw new ConflictException('Hàng đã xuất kho; cần quy trình thu hồi.');
      }
      // Match receiving/count application: order -> inventory (numeric SKU order) -> units.
      await client.query('SELECT i.product_id FROM inventories i WHERE i.product_id IN (SELECT product_id FROM order_items WHERE order_id=$1) ORDER BY i.product_id FOR UPDATE', [row.id]);
      const units = await client.query<{ id: string; status: string }>(`
        SELECT id,status FROM vehicle_units WHERE reserved_order_id=$1
        OR id IN (SELECT vehicle_unit_id FROM order_items WHERE order_id=$1
          AND vehicle_unit_id IS NOT NULL) ORDER BY id FOR UPDATE`, [row.id]);
      if (units.rows.some((unit) => unit.status !== 'RESERVED')) {
        throw new ConflictException('Xe đã xuất hoặc bàn giao; cần quy trình thu hồi.');
      }
      const reservation = await client.query<{ id: string; product_id: string;
        quantity: number }>(`SELECT r.id,oi.product_id,r.quantity FROM order_items oi
        JOIN inventory_reservations r ON r.order_item_id=oi.id
        WHERE oi.order_id=$1 AND r.status='HELD' ORDER BY oi.product_id,r.id
        FOR UPDATE OF r`, [row.id]);
      for (const item of reservation.rows) {
        const released = await client.query(`UPDATE inventory_reservations
          SET status='RELEASED',released_at=now() WHERE id=$1 AND status='HELD'`, [item.id]);
        if (released.rowCount !== 1) throw new ConflictException('Hàng giữ đã thay đổi.');
        const inventory = await client.query(`UPDATE inventories SET
          reserved_quantity=reserved_quantity-$2,version=version+1
          WHERE product_id=$1 AND reserved_quantity>=$2`,
        [item.product_id, item.quantity]);
        if (inventory.rowCount !== 1) throw new ConflictException('Số lượng giữ kho không khớp.');
        await this.notifications.sync(client, item.product_id);
      }
      if (units.rows.length && !reservation.rows.length) {
        throw new ConflictException('Xe đã gán nhưng thiếu giữ kho; cần đối soát.');
      }
      if (units.rows.length) {
        await client.query(`UPDATE vehicle_units SET status='AVAILABLE',
          reserved_order_id=NULL WHERE id=ANY($1::bigint[]) AND status='RESERVED'`,
        [units.rows.map((unit) => unit.id)]);
      }
      const captured = await client.query<{ id: string; amount: string }>(`
        SELECT id,amount FROM payments WHERE order_id=$1 AND status='SUCCESS'
        ORDER BY id FOR UPDATE`, [row.id]);
      if (captured.rows.length || row.payment_status !== 'UNPAID') {
        if (!captured.rows.length) {
          throw new ConflictException('Thanh toán chưa đối soát; cần xử lý thủ công.');
        }
        const priorRefund = await client.query(`SELECT 1 FROM refunds WHERE order_id=$1
          AND status NOT IN ('FAILED','CANCELED') LIMIT 1`, [row.id]);
        if (priorRefund.rowCount) {
          throw new ConflictException('Đơn đã có hoàn tiền; cần đối soát trước khi hủy.');
        }
        for (const payment of captured.rows) {
          await client.query(`INSERT INTO refunds(order_id,payment_id,amount,status,refund_key)
            VALUES ($1,$2,$3,'PENDING',$4) ON CONFLICT(refund_key) DO NOTHING`,
          [row.id, payment.id, payment.amount, `cancel:${row.id}:${payment.id}`]);
        }
        await client.query(`UPDATE orders SET status='CANCEL_REQUESTED',
          cancel_reason=$2,version=version+1 WHERE id=$1`, [row.id, reason]);
        await client.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
          VALUES ('ORDER_CANCELLATION_REFUND_PENDING','orders',$1,$2::json)`,
        [row.id, JSON.stringify({ reason, paymentIds: captured.rows.map((p) => p.id) })]);
        return { code, status: 'CANCEL_REQUESTED', refundStatus: 'PENDING', changed: true };
      }
      await client.query(`UPDATE orders SET status='CANCELED',cancel_reason=$2,
        version=version+1 WHERE id=$1`, [row.id, reason]);
      await client.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
        VALUES ('ORDER_CANCELED','orders',$1,$2::json)`,
      [row.id, JSON.stringify({ reason, released: reservation.rows.length })]);
      return { code, status: 'CANCELED', changed: true };
    });
  }
}
