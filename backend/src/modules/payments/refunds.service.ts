import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable,
  NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { CreateRefundDto, SettleRefundDto } from './dto/refund.dto';

interface RefundRow {
  id: string; order_id: string; order_code: string; payment_id: string | null;
  return_request_id: string | null; amount: string; status: string;
  refund_key: string; gateway_ref: string | null; completed_at: Date | null;
  failure_reason: string | null; total_count?: number;
}

@Injectable()
export class RefundsService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService) {}

  async list(page: number) {
    const result = await this.database.query<RefundRow>(`WITH total AS (
      SELECT count(*)::int AS total_count FROM refunds), page AS (
      SELECT r.*,o.code AS order_code FROM refunds r JOIN orders o ON o.id=r.order_id
      ORDER BY r.id DESC LIMIT 20 OFFSET $1)
      SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [(page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      refunds: result.rows.filter((row) => row.id).map((row) => this.view(row)) };
  }

  async detail(id: string) {
    const result = await this.database.query<RefundRow>(`SELECT r.*,
      o.code AS order_code FROM refunds r JOIN orders o ON o.id=r.order_id
      WHERE r.id=$1`, [id]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy khoản hoàn tiền.');
    return this.view(result.rows[0]);
  }

  private view(row: RefundRow) {
    return { id: row.id, orderId: row.order_id, orderCode: row.order_code,
      paymentId: row.payment_id, returnRequestId: row.return_request_id,
      amount: row.amount, status: row.status, bankReference: row.gateway_ref,
      completedAt: row.completed_at, failureReason: row.failure_reason };
  }

  private validKey(value: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    return value.toLowerCase();
  }

  async create(input: CreateRefundDto, idempotencyKey: string, actorId: string) {
    const key = `UC42:${this.validKey(idempotencyKey)}`;
    const reason = input.reason.trim();
    const paymentId = input.paymentId;
    const amount = input.amount.trim();
    const returnRequestId = input.returnRequestId ?? null;
    if (BigInt(paymentId) > 9223372036854775807n ||
      (returnRequestId && BigInt(returnRequestId) > 9223372036854775807n)) {
      throw new BadRequestException('ID chứng từ không hợp lệ.');
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({ paymentId,
      amount, returnRequestId, reason })).digest('hex');
    return this.transactions.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`refund-create:${key}`]);
      const prior = await client.query<{ id: string; status: string;
        fingerprint: string | null }>(`
        SELECT r.id,r.status,(SELECT a.after_json->>'fingerprint' FROM audit_logs a
          WHERE a.entity='refunds' AND a.entity_id=r.id AND a.action='REFUND_CREATED'
          ORDER BY a.id DESC LIMIT 1) AS fingerprint
        FROM refunds r WHERE r.refund_key=$1`, [key]);
      if (prior.rows[0]) {
        if (prior.rows[0].fingerprint !== fingerprint) {
          throw new ConflictException('Khóa hoàn tiền đã dùng với dữ liệu khác.');
        }
        return { refundId: prior.rows[0].id, status: prior.rows[0].status,
          changed: false };
      }
      const paymentLookup = await client.query<{ order_id: string }>(`
        SELECT order_id FROM payments WHERE id=$1`, [paymentId]);
      if (!paymentLookup.rows[0]) throw new NotFoundException('Không tìm thấy khoản đã thu.');
      const order = await client.query<{ id: string; status: string }>(`
        SELECT id,status FROM orders WHERE id=$1 FOR UPDATE`,
      [paymentLookup.rows[0].order_id]);
      const payment = await client.query<{ id: string; amount: string;
        status: string; order_id: string }>(`SELECT id,amount,status,order_id
        FROM payments WHERE id=$1 FOR UPDATE`, [paymentId]);
      if (payment.rows[0]?.status !== 'SUCCESS' ||
        payment.rows[0].order_id !== order.rows[0].id) {
        throw new ConflictException('Khoản thu chưa thành công hoặc không khớp đơn.');
      }
      const actor = await client.query(`SELECT 1 FROM employees WHERE user_id=$1
        AND status='ACTIVE'`, [actorId]);
      if (!actor.rowCount) throw new ConflictException('Nhân viên hoàn tiền chưa hợp lệ.');
      if (returnRequestId) {
        const request = await client.query<{ order_id: string; status: string;
          qc_status: string | null; approved_qty: number | null;
          limit_amount: string }>(`SELECT order_id,status,qc_status,approved_qty,
          COALESCE(net_return_amount,0)+COALESCE(tax_return_amount,0)
          AS limit_amount FROM return_requests WHERE id=$1 FOR UPDATE`, [returnRequestId]);
        const row = request.rows[0];
        if (!row || row.order_id !== order.rows[0].id || row.status !== 'COMPLETED' ||
          row.qc_status !== 'PASSED' || !row.approved_qty) {
          throw new ConflictException('Đổi trả chưa hoàn tất kiểm tra chất lượng.');
        }
        const available = await client.query<{ fits: boolean }>(`SELECT
          $1::numeric+COALESCE(sum(amount) FILTER (WHERE status IN ('PENDING','SUCCESS')),0)
          <=$2::numeric AS fits FROM refunds WHERE return_request_id=$3`,
        [amount, row.limit_amount, returnRequestId]);
        if (!available.rows[0].fits) {
          throw new ConflictException('Khoản hoàn vượt giá trị đổi trả đã duyệt.');
        }
      } else if (order.rows[0].status !== 'CANCEL_REQUESTED') {
        throw new ConflictException('Đơn chưa có yêu cầu hủy hợp lệ.');
      }
      const coverage = await client.query<{ fits: boolean }>(`SELECT
        $1::numeric+COALESCE(sum(amount) FILTER (WHERE status IN ('PENDING','SUCCESS')),0)
        <=$2::numeric AS fits FROM refunds WHERE payment_id=$3`,
      [amount, payment.rows[0].amount, paymentId]);
      if (!coverage.rows[0].fits) {
        throw new ConflictException('Tổng hoàn đang chờ và đã chi vượt khoản đã thu.');
      }
      const created = await client.query<{ id: string }>(`INSERT INTO refunds
        (order_id,payment_id,return_request_id,amount,status,refund_key)
        VALUES ($1,$2,$3,$4,'PENDING',$5) RETURNING id`,
      [order.rows[0].id, paymentId, returnRequestId, amount, key]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'REFUND_CREATED','refunds',$2,$3::json)`,
      [actorId, created.rows[0].id, JSON.stringify({ reason, fingerprint })]);
      return { refundId: created.rows[0].id, status: 'PENDING', changed: true };
    });
  }

  async settle(refundId: string, input: SettleRefundDto,
    idempotencyKey: string, actorId: string) {
    const key = `UC42-SETTLE:${this.validKey(idempotencyKey)}`;
    const bankReference = input.bankReference?.trim().toUpperCase() ?? null;
    const evidenceNote = input.evidenceNote.trim();
    if (input.status === 'SUCCESS' && !bankReference) {
      throw new BadRequestException('Cần mã giao dịch ngân hàng đã chi.');
    }
    if (input.status === 'FAILED' && bankReference) {
      throw new BadRequestException('Khoản chi thất bại không có mã giao dịch thành công.');
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({ refundId,
      status: input.status, bankReference, evidenceNote })).digest('hex');
    return this.transactions.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`refund-settle:${key}`]);
      if (bankReference) await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`refund-bank-reference:${bankReference}`]);
      const prior = await client.query<{ entity_id: string; fingerprint: string }>(`
        SELECT entity_id,after_json->>'fingerprint' AS fingerprint FROM audit_logs
        WHERE action='REFUND_SETTLED' AND entity='refunds'
          AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`, [key]);
      if (prior.rows[0]) {
        if (prior.rows[0].entity_id !== refundId ||
          prior.rows[0].fingerprint !== fingerprint) {
          throw new ConflictException('Khóa xác nhận hoàn tiền đã dùng với dữ liệu khác.');
        }
        const cash = input.status === 'SUCCESS' ? await client.query(`SELECT 1
          FROM cash_transactions WHERE source_type='REFUND' AND source_id=$1
          AND status='POSTED'`, [refundId]) : null;
        if (input.status === 'SUCCESS' && !cash?.rowCount) {
          throw new ConflictException('Khoản hoàn thiếu bút toán sổ tiền.');
        }
        return { refundId, status: input.status, changed: false };
      }
      const lookup = await client.query<{ order_id: string }>(`
        SELECT order_id FROM refunds WHERE id=$1`, [refundId]);
      if (!lookup.rows[0]) throw new NotFoundException('Không tìm thấy khoản hoàn tiền.');
      const order = await client.query<{ id: string; status: string }>(`
        SELECT id,status FROM orders WHERE id=$1 FOR UPDATE`,
        [lookup.rows[0].order_id]);
      if (!order.rowCount) throw new NotFoundException('Không tìm thấy đơn hàng.');
      const refund = await client.query<{ status: string; amount: string }>(`
        SELECT status,amount FROM refunds WHERE id=$1 FOR UPDATE`, [refundId]);
      if (refund.rows[0]?.status !== 'PENDING') {
        throw new ConflictException('Khoản hoàn không còn ở trạng thái chờ.');
      }
      const actor = await client.query(`SELECT 1 FROM employees WHERE user_id=$1
        AND status='ACTIVE'`, [actorId]);
      if (!actor.rowCount) throw new ConflictException('Nhân viên hoàn tiền chưa hợp lệ.');
      if (input.status === 'SUCCESS') {
        const duplicate = await client.query(`SELECT 1 FROM refunds
          WHERE gateway_ref=$1 AND status='SUCCESS'`, [bankReference]);
        if (duplicate.rowCount) throw new ConflictException('Mã chi ngân hàng đã ghi nhận.');
        await client.query(`UPDATE refunds SET status='SUCCESS',gateway_ref=$2,
          completed_at=now(),failure_reason=NULL WHERE id=$1`, [refundId, bankReference]);
        await client.query(`INSERT INTO cash_transactions(txn_type,amount,txn_date,
          cash_account,source_type,source_id,operation_key,status,created_by)
          VALUES ('OUT',$1,now(),'BANK','REFUND',$2,$3,'POSTED',$4)`,
        [refund.rows[0].amount, refundId, `refund:${refundId}:out`, actorId]);
        const balance = await client.query<{ refunded_all: boolean }>(`SELECT
          COALESCE((SELECT sum(r.amount) FROM refunds r WHERE r.order_id=$1
            AND r.status='SUCCESS'),0)>=COALESCE((SELECT sum(p.amount)
            FROM payments p WHERE p.order_id=$1 AND p.status='SUCCESS'),0)
          AS refunded_all`, [lookup.rows[0].order_id]);
        await client.query(`UPDATE orders SET payment_status=$2,version=version+1
          WHERE id=$1`, [lookup.rows[0].order_id,
          balance.rows[0].refunded_all ? 'REFUNDED' : 'PARTIALLY_REFUNDED']);
        if (balance.rows[0].refunded_all && order.rows[0].status === 'CANCEL_REQUESTED') {
          await client.query(`UPDATE orders SET status='CANCELED',version=version+1
            WHERE id=$1 AND status='CANCEL_REQUESTED' AND NOT EXISTS (
              SELECT 1 FROM order_items oi JOIN inventory_reservations r
              ON r.order_item_id=oi.id WHERE oi.order_id=$1
                AND r.status IN ('HELD','ISSUED')) AND NOT EXISTS (
              SELECT 1 FROM shipments s WHERE s.order_id=$1
                AND s.shipment_type='OUTBOUND' AND s.status NOT IN
                  ('DRAFT','PENDING','CANCELED'))`, [lookup.rows[0].order_id]);
        }
      } else {
        await client.query(`UPDATE refunds SET status='FAILED',failure_reason=$2
          WHERE id=$1`, [refundId, evidenceNote]);
      }
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'REFUND_SETTLED','refunds',$2,$3::json)`,
      [actorId, refundId, JSON.stringify({ status: input.status, bankReference,
        evidenceNote, operationKey: key, fingerprint })]);
      return { refundId, status: input.status, changed: true };
    });
  }
}
