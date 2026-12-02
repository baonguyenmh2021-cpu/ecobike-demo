import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { PayDebtDto } from './dto/pay-debt.dto';

interface DebtRow {
  id: string; party_type: string; customer_id: string | null; supplier_id: string | null;
  party_name: string; source_type: string; source_id: string; due_at: string | null;
  total_amount: string; paid_amount: string; outstanding: string; status: string;
  overdue: boolean; total_count: number;
}

@Injectable()
export class DebtsService {
  constructor(private readonly database: DatabaseService, private readonly transactions: TransactionService,
    private readonly sessions: SessionService) {}

  tokenFromCookie(cookie: string | undefined) { return this.sessions.tokenFromCookie(cookie); }
  requireCsrf(token: string, csrf: string | undefined) { this.sessions.requireCsrf(token, csrf); }

  async list(page: number, partyType: string | null, status: string | null, overdue: boolean | null) {
    if (!Number.isInteger(page) || page < 1) throw new BadRequestException('Trang không hợp lệ.');
    const result = await this.database.query<DebtRow>(`WITH rows AS (
      SELECT d.id,d.party_type,d.customer_id,d.supplier_id,
        COALESCE(c.full_name,s.name) AS party_name,d.source_type,d.source_id,d.due_at,
        d.total_amount,d.paid_amount,d.total_amount-d.paid_amount AS outstanding,d.status,
        (d.due_at IS NOT NULL AND d.due_at < now() AND d.total_amount>d.paid_amount) AS overdue
      FROM debts d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN suppliers s ON s.id=d.supplier_id
      WHERE ($1::text IS NULL OR d.party_type=$1)
        AND ($2::text IS NULL OR d.status=$2)
        AND ($3::boolean IS NULL OR (d.due_at IS NOT NULL AND d.due_at < now() AND d.total_amount>d.paid_amount)=$3)
        AND d.paid_amount <= d.total_amount
    ), total AS (SELECT count(*)::int AS total_count FROM rows), page AS (
      SELECT * FROM rows ORDER BY overdue DESC,d.due_at NULLS LAST,d.id DESC LIMIT 20 OFFSET $4
    ) SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [partyType, status, overdue, (page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      debts: result.rows.filter((row) => row.id).map((row) => ({
        id: row.id, partyType: row.party_type, partyId: row.customer_id ?? row.supplier_id,
        partyName: row.party_name, sourceType: row.source_type, sourceId: row.source_id,
        dueAt: row.due_at, totalAmount: row.total_amount, paidAmount: row.paid_amount,
        outstanding: row.outstanding, status: row.status, overdue: row.overdue,
      })) };
  }

  async pay(id: string, input: PayDebtDto, key: string, actorId: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    const amount = input.amount;
    return this.transactions.run(async (client) => {
      const operationKey = `debt-payment:${id}:${key.toLowerCase()}`;
      const prior = await client.query<{ id: string; amount: string }>(
        `SELECT id,amount FROM debt_payments WHERE cash_transaction_id IN
          (SELECT source_id FROM cash_transactions WHERE operation_key=$1)`, [operationKey]);
      if (prior.rows[0]) return { debtPaymentId: prior.rows[0].id, amount: prior.rows[0].amount, changed: false };
      const debt = await client.query<{ party_type: string; total_amount: string; paid_amount: string; status: string }>(
        `SELECT party_type,total_amount,paid_amount,status FROM debts WHERE id=$1 FOR UPDATE`, [id]);
      if (!debt.rows[0]) throw new ConflictException('Không tìm thấy công nợ.');
      if (debt.rows[0].party_type !== 'SUPPLIER') throw new ConflictException('UC41 chỉ thanh toán công nợ nhà cung cấp.');
      const total = parseCents(debt.rows[0].total_amount);
      const paid = parseCents(debt.rows[0].paid_amount);
      const requested = parseCents(amount);
      if (requested <= 0n || requested > total - paid) throw new ConflictException('Số tiền vượt số dư công nợ.');
      const payment = await client.query<{ id: string }>(
        `INSERT INTO debt_payments(debt_id,amount,paid_by,paid_at) VALUES ($1,$2,$3,now()) RETURNING id`,
        [id, amount, actorId]);
      await client.query(`INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by)
        VALUES ('OUT',$1,now(),$2,'DEBT_PAYMENT',$3,$4,'POSTED',$5)`,
      [amount, input.cashAccount, payment.rows[0].id, operationKey, actorId]);
      const nextPaid = paid + requested;
      const nextStatus = nextPaid === total ? 'PAID' : 'PARTIAL';
      await client.query(`UPDATE debts SET paid_amount=$2,status=$3 WHERE id=$1`, [id, amountNumber(nextPaid), nextStatus]);
      const cash = await client.query<{ id: string }>(`SELECT id FROM cash_transactions WHERE operation_key=$1`, [operationKey]);
      await client.query(`UPDATE debt_payments SET cash_transaction_id=$2 WHERE id=$1`, [payment.rows[0].id, cash.rows[0].id]);
      return { debtPaymentId: payment.rows[0].id, amount, status: nextStatus, changed: true };
    });
  }
}

function amountNumber(value: bigint) {
  const whole = value / 100n;
  const fraction = String(value % 100n).padStart(2, '0');
  return `${whole}.${fraction}`;
}
function parseCents(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}
