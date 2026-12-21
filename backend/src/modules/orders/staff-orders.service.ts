import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';

@Injectable()
export class StaffOrdersService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService) {}

  async list(page: number, status: string | null) {
    const result = await this.database.query<{ id: string; code: string;
      status: string; payment_status: string; total_amount: string;
      placed_at: Date; hold_expires_at: Date | null;
      total_count: number }>(`WITH matches AS (
        SELECT id,code,status,payment_status,total_amount,placed_at,hold_expires_at
        FROM orders WHERE channel='ONLINE' AND ($1::text IS NULL OR status=$1)
      ), total AS (SELECT count(*)::int AS total_count FROM matches),
      page AS (SELECT * FROM matches ORDER BY placed_at DESC,id DESC
        LIMIT 20 OFFSET $2)
      SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [status, (page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      orders: result.rows.filter((row) => row.id).map((row) => ({
        id: row.id, code: row.code, status: row.status,
        paymentStatus: row.payment_status, total: row.total_amount,
        placedAt: row.placed_at, holdExpiresAt: row.hold_expires_at,
      })) };
  }

  async detail(id: string) {
    const order = await this.database.query<{ id: string; code: string;
      status: string; payment_status: string; fulfillment_method: string;
      receiver_name: string; receiver_phone: string | null;
      shipping_address: string | null; total_amount: string;
      hold_expires_at: Date | null; placed_at: Date }>(`
      SELECT id,code,status,payment_status,fulfillment_method,receiver_name,
        receiver_phone,shipping_address,total_amount,hold_expires_at,placed_at
      FROM orders WHERE id=$1 AND channel='ONLINE'`, [id]);
    const row = order.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy đơn online.');
    const items = await this.database.query<{ id: string; sku_snapshot: string;
      name_snapshot: string; quantity: number; reservation_status: string | null;
      reservation_expires_at: Date | null }>(`SELECT oi.id,oi.sku_snapshot,
      oi.name_snapshot,oi.quantity,r.status AS reservation_status,
      r.expires_at AS reservation_expires_at FROM order_items oi
      LEFT JOIN inventory_reservations r ON r.order_item_id=oi.id
      WHERE oi.order_id=$1 ORDER BY oi.id`, [id]);
    return { id: row.id, code: row.code, status: row.status,
      paymentStatus: row.payment_status, fulfillmentMethod: row.fulfillment_method,
      receiverName: row.receiver_name, receiverPhone: row.receiver_phone,
      shippingAddress: row.shipping_address, total: row.total_amount,
      holdExpiresAt: row.hold_expires_at, placedAt: row.placed_at,
      items: items.rows.map((item) => ({ id: item.id, sku: item.sku_snapshot,
        name: item.name_snapshot, quantity: item.quantity,
        reservationStatus: item.reservation_status,
        reservationExpiresAt: item.reservation_expires_at })) };
  }

  async confirm(id: string, actorId: string) {
    return this.transactions.run(async (client) => {
      const order = await client.query<{ id: string; code: string;
        status: string; payment_status: string; fulfillment_method: string;
        receiver_name: string; receiver_phone: string | null;
        shipping_address: string | null; hold_expires_at: Date | null }>(`
        SELECT id,code,status,payment_status,fulfillment_method,receiver_name,
          receiver_phone,shipping_address,hold_expires_at FROM orders
        WHERE id=$1 AND channel='ONLINE' FOR UPDATE`, [id]);
      const row = order.rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy đơn online.');
      if (row.status === 'CONFIRMED') {
        return { code: row.code, status: 'CONFIRMED', changed: false };
      }
      if (row.status !== 'PLACED' || !row.hold_expires_at ||
        row.hold_expires_at <= new Date()) {
        throw new ConflictException('Đơn hoặc thời gian giữ hàng không còn hợp lệ.');
      }
      if (!row.receiver_name.trim() || !row.receiver_phone ||
        (row.fulfillment_method === 'DELIVERY' && !row.shipping_address?.trim())) {
        throw new ConflictException('Thiếu thông tin người nhận hoặc địa chỉ giao hàng.');
      }
      if (!['UNPAID', 'PAID'].includes(row.payment_status)) {
        throw new ConflictException('Trạng thái thanh toán cần đối soát trước khi xác nhận.');
      }
      if (row.payment_status === 'PAID') {
        const capture = await client.query<{ covered: boolean }>(`SELECT
          COALESCE(sum(p.amount) FILTER (WHERE p.status='SUCCESS'),0) >= o.total_amount
          AS covered FROM orders o LEFT JOIN payments p ON p.order_id=o.id
          WHERE o.id=$1 GROUP BY o.id`, [id]);
        if (!capture.rows[0]?.covered) {
          throw new ConflictException('Khoản đã thu không khớp tổng đơn.');
        }
      }
      if (row.payment_status === 'UNPAID') {
        const checkout = await client.query<{ preference: string | null }>(`
          SELECT after_json->>'paymentPreference' AS preference FROM audit_logs
          WHERE action='CHECKOUT_PLACED' AND entity='orders' AND entity_id=$1
          ORDER BY id DESC LIMIT 1`, [id]);
        if (checkout.rows[0]?.preference === 'BANK_TRANSFER') {
          throw new ConflictException('Đơn chuyển khoản chưa được đối soát đủ tiền.');
        }
        if (row.fulfillment_method === 'DELIVERY' && checkout.rows[0]?.preference !== 'COD') {
          throw new ConflictException('Đơn giao hàng chưa có thanh toán hoặc cam kết COD.');
        }
      }
      const itemCount = await client.query<{ count: number }>(`
        SELECT count(*)::int AS count FROM order_items WHERE order_id=$1`, [id]);
      const items = await client.query<{ id: string; quantity: number;
        reservation_quantity: number | null; status: string | null;
        expires_at: Date | null }>(`SELECT oi.id,oi.quantity,
        r.quantity AS reservation_quantity,r.status,r.expires_at
        FROM order_items oi JOIN inventory_reservations r
          ON r.order_item_id=oi.id WHERE oi.order_id=$1 ORDER BY oi.id
        FOR UPDATE OF oi,r`, [id]);
      if (!items.rows.length || items.rows.length !== itemCount.rows[0].count ||
        items.rows.some((item) =>
        item.status !== 'HELD' || item.reservation_quantity !== item.quantity ||
        !item.expires_at || item.expires_at <= new Date())) {
        throw new ConflictException('Giữ hàng đã hết hạn hoặc không khớp đơn.');
      }
      const employee = await client.query<{ id: string }>(`SELECT id FROM employees
        WHERE user_id=$1 AND status='ACTIVE'`, [actorId]);
      if (!employee.rows[0]) throw new ConflictException('Nhân viên xử lý chưa có hồ sơ hợp lệ.');
      const updated = await client.query(`UPDATE orders SET status='CONFIRMED',
        version=version+1,handled_by=$2
        WHERE id=$1 AND status='PLACED'`, [id, employee.rows[0].id]);
      if (updated.rowCount !== 1) throw new ConflictException('Đơn đã thay đổi.');
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'ORDER_CONFIRMED','orders',$2,$3::json)`,
      [actorId, id, JSON.stringify({ itemIds: items.rows.map((item) => item.id) })]);
      return { code: row.code, status: 'CONFIRMED', changed: true };
    });
  }
}
