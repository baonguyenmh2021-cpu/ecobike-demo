import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable,
  NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { ConfirmBankTransferDto } from './dto/confirm-bank-transfer.dto';

interface BankOrder {
  id: string; code: string; status: string; payment_status: string;
  total_amount: string; hold_expires_at: Date | null; paid_amount: string;
  remaining_amount: string;
  receiver_name: string; total_count?: number;
}

@Injectable()
export class PaymentsService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService) {}

  async list(page: number) {
    const result = await this.database.query<BankOrder>(`WITH matches AS (
      SELECT o.id,o.code,o.status,o.payment_status,o.total_amount,
        o.hold_expires_at,o.receiver_name,
        COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id
          AND p.status='SUCCESS'),0)::numeric AS paid_amount
      FROM orders o WHERE o.channel='ONLINE' AND o.status IN
        ('PLACED','CONFIRMED','PICKED','HANDED_OVER','DELIVERED','COMPLETED')
        AND EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity='orders'
          AND a.entity_id=o.id AND a.action='CHECKOUT_PLACED'
          AND a.after_json->>'paymentPreference'='BANK_TRANSFER')
    ), open_orders AS (SELECT *,total_amount-paid_amount AS remaining_amount
      FROM matches WHERE paid_amount<total_amount
      AND (status<>'PLACED' OR hold_expires_at>now())),
    total AS (SELECT count(*)::int AS total_count FROM open_orders),
    page AS (SELECT * FROM open_orders ORDER BY id DESC LIMIT 20 OFFSET $1)
    SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [(page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      orders: result.rows.filter((row) => row.id).map((row) => ({
        id: row.id, code: row.code, status: row.status,
        paymentStatus: row.payment_status, total: row.total_amount,
        paid: row.paid_amount, remaining: row.remaining_amount,
        receiverName: row.receiver_name,
        holdExpiresAt: row.hold_expires_at,
      })) };
  }

  async detail(id: string) {
    const result = await this.database.query<BankOrder>(`SELECT base.*,
      base.total_amount-base.paid_amount AS remaining_amount FROM (
      SELECT o.id,o.code,o.status,
      o.payment_status,o.total_amount,o.hold_expires_at,o.receiver_name,
      COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id
        AND p.status='SUCCESS'),0)::numeric AS paid_amount
      FROM orders o WHERE o.id=$1 AND o.channel='ONLINE' AND EXISTS
        (SELECT 1 FROM audit_logs a WHERE a.entity='orders' AND a.entity_id=o.id
          AND a.action='CHECKOUT_PLACED'
          AND a.after_json->>'paymentPreference'='BANK_TRANSFER')) base`, [id]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy đơn chuyển khoản.');
    const payments = await this.database.query<{ id: string; amount: string;
      gateway_txn_id: string; paid_at: Date }>(`SELECT id,amount,gateway_txn_id,paid_at
      FROM payments WHERE order_id=$1 AND method='BANK_TRANSFER' AND status='SUCCESS'
      ORDER BY id DESC`, [id]);
    return { id: row.id, code: row.code, status: row.status,
      paymentStatus: row.payment_status, total: row.total_amount,
      paid: row.paid_amount, remaining: row.remaining_amount,
      receiverName: row.receiver_name,
      holdExpiresAt: row.hold_expires_at,
      payments: payments.rows.map((payment) => ({ id: payment.id,
        amount: payment.amount, bankReference: payment.gateway_txn_id,
        paidAt: payment.paid_at })) };
  }

  async confirmBankTransfer(orderId: string, input: ConfirmBankTransferDto,
    idempotencyKey: string, actorId: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    const amount = input.amount.trim();
    const bankReference = input.bankReference.trim().toUpperCase();
    const evidenceNote = input.evidenceNote.trim();
    if (!/^[1-9]\d{0,15}$/.test(amount) ||
      !/^[A-Z0-9/_-]{6,80}$/.test(bankReference) || evidenceNote.length < 10) {
      throw new BadRequestException('Số tiền hoặc chứng từ đối chiếu không hợp lệ.');
    }
    const key = `UC12:${idempotencyKey.toLowerCase()}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({ orderId,
      amount, bankReference, evidenceNote })).digest('hex');
    return this.transactions.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`payment-key:${key}`]);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`payment-bank-reference:${bankReference}`]);
      const prior = await client.query<{ id: string; order_id: string;
        fingerprint: string | null }>(`SELECT p.id,p.order_id,
        (SELECT a.after_json->>'fingerprint' FROM audit_logs a
          WHERE a.entity='payments' AND a.entity_id=p.id
          AND a.action='BANK_TRANSFER_CONFIRMED' ORDER BY a.id DESC LIMIT 1)
          AS fingerprint FROM payments p WHERE p.idempotency_key=$1`, [key]);
      if (prior.rows[0]) {
        if (prior.rows[0].order_id !== orderId ||
          prior.rows[0].fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thanh toán đã dùng với dữ liệu khác.');
        }
        const cash = await client.query(`SELECT 1 FROM cash_transactions
          WHERE source_type='PAYMENT' AND source_id=$1 AND status='POSTED'`,
        [prior.rows[0].id]);
        if (!cash.rowCount) throw new ConflictException('Khoản thu thiếu bút toán sổ tiền.');
        const current = await client.query<{ payment_status: string }>(`
          SELECT payment_status FROM orders WHERE id=$1`, [orderId]);
        return { paymentId: prior.rows[0].id,
          paymentStatus: current.rows[0]?.payment_status ?? null, changed: false };
      }
      const reference = await client.query(`SELECT 1 FROM payments
        WHERE gateway_txn_id=$1`, [bankReference]);
      if (reference.rowCount) {
        throw new ConflictException('Mã giao dịch ngân hàng đã được ghi nhận.');
      }
      const order = await client.query<BankOrder>(`SELECT id,code,status,payment_status,
        total_amount,hold_expires_at,receiver_name,'0'::numeric AS paid_amount
        FROM orders WHERE id=$1 AND channel='ONLINE' FOR UPDATE`, [orderId]);
      const row = order.rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy đơn online.');
      if (!['PLACED','CONFIRMED','PICKED','HANDED_OVER','DELIVERED','COMPLETED'].includes(row.status) ||
        (row.status === 'PLACED' && (!row.hold_expires_at || row.hold_expires_at <= new Date()))) {
        throw new ConflictException('Đơn đã hết hạn hoặc không còn nhận thanh toán.');
      }
      const preference = await client.query<{ preference: string | null }>(`
        SELECT after_json->>'paymentPreference' AS preference FROM audit_logs
        WHERE action='CHECKOUT_PLACED' AND entity='orders' AND entity_id=$1
        ORDER BY id DESC LIMIT 1`, [orderId]);
      if (preference.rows[0]?.preference !== 'BANK_TRANSFER') {
        throw new ConflictException('Đơn không chọn thanh toán chuyển khoản.');
      }
      if (row.status === 'PLACED') {
        const count = await client.query<{ total: number }>(`
          SELECT count(*)::int AS total FROM order_items WHERE order_id=$1`, [orderId]);
        const holds = await client.query<{ quantity: number; reserved: number;
          status: string; expires_at: Date }>(`SELECT oi.quantity,r.quantity AS reserved,
          r.status,r.expires_at FROM order_items oi JOIN inventory_reservations r
          ON r.order_item_id=oi.id WHERE oi.order_id=$1 ORDER BY oi.id
          FOR UPDATE OF oi,r`, [orderId]);
        if (!holds.rows.length || holds.rows.length !== count.rows[0].total ||
          holds.rows.some((hold) => hold.status !== 'HELD' ||
            hold.reserved !== hold.quantity || hold.expires_at <= new Date())) {
          throw new ConflictException('Giữ hàng đã hết hạn hoặc không khớp đơn.');
        }
      }
      const actor = await client.query(`SELECT 1 FROM employees WHERE user_id=$1
        AND status='ACTIVE'`, [actorId]);
      if (!actor.rowCount) throw new ConflictException('Nhân viên đối soát chưa hợp lệ.');
      const paid = await client.query<{ remaining: string }>(`SELECT
        o.total_amount-COALESCE(sum(p.amount) FILTER (WHERE p.status='SUCCESS'),0)
        AS remaining FROM orders o LEFT JOIN payments p ON p.order_id=o.id
        WHERE o.id=$1 GROUP BY o.id`, [orderId]);
      const remaining = paid.rows[0].remaining;
      const comparison = await client.query<{ fits: boolean; partial: boolean }>(`
        SELECT $1::numeric<=$2::numeric AS fits,
          $1::numeric<$2::numeric AS partial`, [amount, remaining]);
      if (!comparison.rows[0].fits) {
        throw new ConflictException('Số tiền vượt phần còn phải thu.');
      }
      const payment = await client.query<{ id: string }>(`INSERT INTO payments
        (order_id,method,amount,status,gateway_txn_id,idempotency_key,paid_at,reconciled_at)
        VALUES ($1,'BANK_TRANSFER',$2,'SUCCESS',$3,$4,now(),now()) RETURNING id`,
      [orderId, amount, bankReference, key]);
      const paymentId = payment.rows[0].id;
      await client.query(`INSERT INTO cash_transactions(txn_type,amount,txn_date,
        cash_account,source_type,source_id,operation_key,status,created_by)
        VALUES ('IN',$1,now(),'BANK','PAYMENT',$2,$3,'POSTED',$4)`,
      [amount, paymentId, `payment:${paymentId}:in`, actorId]);
      const paymentStatus = comparison.rows[0].partial ? 'PARTIALLY_PAID' : 'PAID';
      await client.query(`UPDATE orders SET payment_status=$2,version=version+1
        WHERE id=$1`, [orderId, paymentStatus]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'BANK_TRANSFER_CONFIRMED','payments',$2,$3::json)`,
      [actorId, paymentId, JSON.stringify({ orderId, bankReference,
        evidenceNote, fingerprint })]);
      return { paymentId, paymentStatus, changed: true };
    });
  }
}
