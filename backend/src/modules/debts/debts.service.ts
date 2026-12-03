import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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

  async detail(id: string, page: number) {
    const result=await this.database.query<DebtRow & {payments:unknown[]; payment_count:number;ledger_paid:string;ledger_valid:boolean}>(`
      SELECT d.*,COALESCE(c.full_name,s.name) AS party_name,
        d.total_amount-d.paid_amount AS outstanding,
        (d.due_at IS NOT NULL AND d.due_at<now() AND d.total_amount>d.paid_amount) AS overdue,
        (SELECT count(*)::int FROM debt_payments WHERE debt_id=d.id) AS payment_count,
        (SELECT COALESCE(sum(amount),0)::text FROM debt_payments WHERE debt_id=d.id) AS ledger_paid,
        NOT EXISTS (SELECT 1 FROM debt_payments p LEFT JOIN cash_transactions x ON x.id=p.cash_transaction_id
          WHERE p.debt_id=d.id AND (x.id IS NULL OR x.source_type<>'DEBT_PAYMENT' OR x.source_id<>p.id
            OR x.amount<>p.amount OR x.status<>'POSTED'
            OR x.txn_type<>CASE WHEN d.party_type='SUPPLIER' THEN 'OUT' ELSE 'IN' END)) AS ledger_valid,
        COALESCE((SELECT json_agg(history ORDER BY history."paidAt" DESC,history.id::bigint DESC) FROM (
          SELECT p.id::text AS id,p.amount::text AS amount,p.paid_at AS "paidAt",
            u.username AS "paidBy",x.id::text AS "cashTransactionId",x.cash_account AS "cashAccount",x.status AS "cashStatus"
          FROM debt_payments p LEFT JOIN users u ON u.id=p.paid_by
          LEFT JOIN cash_transactions x ON x.id=p.cash_transaction_id
          WHERE p.debt_id=d.id ORDER BY p.paid_at DESC,p.id DESC LIMIT 20 OFFSET $2
        ) history),'[]'::json) AS payments
      FROM debts d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN suppliers s ON s.id=d.supplier_id
      WHERE d.id=$1`,[id,(page-1)*20]);
    const row=result.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy khoản công nợ.');
    return {id:row.id,partyType:row.party_type,partyName:row.party_name,
      sourceType:row.source_type,sourceId:row.source_id,dueAt:row.due_at,status:row.status,
      totalAmount:row.total_amount,paidAmount:row.paid_amount,outstanding:row.outstanding,
      overdue:row.overdue,ledgerPaid:row.ledger_paid,
      ledgerConsistent:row.ledger_valid && parseCents(row.ledger_paid)===parseCents(row.paid_amount),
      page,pageSize:20,total:row.payment_count,payments:row.payments};
  }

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
      SELECT * FROM rows ORDER BY overdue DESC,due_at NULLS LAST,id DESC LIMIT 20 OFFSET $4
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
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      const operationKey = `debt-payment:${id}:${key.toLowerCase()}`;
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [operationKey]);
      if(!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actorId])).rowCount)throw new ConflictException('Nhân viên không còn hoạt động.');
      const prior = await client.query<{ id: string; amount: string; cash_account: string; paid_by:string }>(
        `SELECT p.id,p.amount,c.cash_account,p.paid_by FROM debt_payments p JOIN cash_transactions c
          ON c.id=p.cash_transaction_id WHERE c.operation_key=$1 AND c.source_type='DEBT_PAYMENT'
          AND c.source_id=p.id AND p.debt_id=$2`, [operationKey, id]);
      if (prior.rows[0]) {
        if (parseCents(prior.rows[0].amount) !== parseCents(amount) || prior.rows[0].cash_account !== input.cashAccount || prior.rows[0].paid_by!==actorId) {
          throw new ConflictException('Khóa thanh toán đã dùng với dữ liệu khác.');
        }
        return { debtPaymentId: prior.rows[0].id, amount: prior.rows[0].amount, changed: false };
      }
      const anchor=(await client.query('SELECT party_type,supplier_id,source_type,source_id FROM debts WHERE id=$1',[id])).rows[0];
      let sourcePo=anchor?.source_type==='PURCHASE_ORDER'?anchor.source_id:null;
      if(anchor?.source_type==='GOODS_RECEIPT')sourcePo=(await client.query('SELECT purchase_order_id FROM goods_receipts WHERE id=$1',[anchor.source_id])).rows[0]?.purchase_order_id;
      if(sourcePo)await client.query('SELECT id FROM purchase_orders WHERE id=$1 FOR UPDATE',[sourcePo]);
      if(anchor?.source_type==='GOODS_RECEIPT')await client.query('SELECT id FROM goods_receipts WHERE id=$1 FOR SHARE',[anchor.source_id]);
      const debt = await client.query<{ party_type: string; supplier_id:string; source_type:string; source_id:string; total_amount: string; paid_amount: string; status: string }>(
        `SELECT party_type,supplier_id,source_type,source_id,total_amount,paid_amount,status FROM debts WHERE id=$1 FOR UPDATE`, [id]);
      if (!debt.rows[0]) throw new ConflictException('Không tìm thấy công nợ.');
      if(!anchor||['party_type','supplier_id','source_type','source_id'].some(field=>anchor[field]!==debt.rows[0][field as keyof typeof debt.rows[0]]))throw new ConflictException('Nguồn công nợ đã thay đổi.');
      if (debt.rows[0].party_type !== 'SUPPLIER') throw new ConflictException('UC41 chỉ thanh toán công nợ nhà cung cấp.');
      if(!['OPEN','PARTIALLY_PAID'].includes(debt.rows[0].status))throw new ConflictException('Khoản công nợ không còn ở trạng thái được chi.');
      const total = parseCents(debt.rows[0].total_amount);
      const paid = parseCents(debt.rows[0].paid_amount);
      const requested = parseCents(amount);
      const source = debt.rows[0].source_type === 'PURCHASE_ORDER'
        ? await client.query(`SELECT id FROM purchase_orders WHERE id=$1 AND supplier_id=$2 FOR SHARE`, [debt.rows[0].source_id,debt.rows[0].supplier_id])
        : debt.rows[0].source_type === 'GOODS_RECEIPT'
          ? await client.query(`SELECT g.id FROM goods_receipts g JOIN purchase_orders p ON p.id=g.purchase_order_id
              WHERE g.id=$1 AND p.supplier_id=$2 FOR SHARE OF g,p`,[debt.rows[0].source_id,debt.rows[0].supplier_id])
          : null;
      if (!source?.rowCount) throw new ConflictException('Chứng từ nguồn không hợp lệ hoặc không thuộc nhà cung cấp.');
      const ledger=await client.query<{paid:string;invalid:number}>(`SELECT COALESCE(sum(p.amount),0)::text AS paid,
        count(*) FILTER (WHERE c.id IS NULL OR c.source_type<>'DEBT_PAYMENT' OR c.source_id<>p.id
          OR c.txn_type<>'OUT' OR c.status<>'POSTED' OR c.amount<>p.amount)::int AS invalid
        FROM debt_payments p LEFT JOIN cash_transactions c ON c.id=p.cash_transaction_id WHERE p.debt_id=$1`,[id]);
      if (parseCents(ledger.rows[0].paid)!==paid || ledger.rows[0].invalid>0) {
        throw new ConflictException('Sổ thanh toán và công nợ không khớp; cần đối chiếu trước khi chi tiếp.');
      }
      if (requested <= 0n || requested > total - paid) throw new ConflictException('Số tiền vượt số dư công nợ.');
      const payment = await client.query<{ id: string }>(
        `INSERT INTO debt_payments(debt_id,amount,paid_by,paid_at) VALUES ($1,$2,$3,now()) RETURNING id`,
        [id, amount, actorId]);
      await client.query(`INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by)
        VALUES ('OUT',$1,now(),$2,'DEBT_PAYMENT',$3,$4,'POSTED',$5)`,
      [amount, input.cashAccount, payment.rows[0].id, operationKey, actorId]);
      const nextPaid = paid + requested;
      const nextStatus = nextPaid === total ? 'PAID' : 'PARTIALLY_PAID';
      await client.query(`UPDATE debts SET paid_amount=$2,status=$3 WHERE id=$1`, [id, amountNumber(nextPaid), nextStatus]);
      const cash = await client.query<{ id: string }>(`SELECT id FROM cash_transactions WHERE operation_key=$1`, [operationKey]);
      await client.query(`UPDATE debt_payments SET cash_transaction_id=$2 WHERE id=$1`, [payment.rows[0].id, cash.rows[0].id]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json)
        VALUES ($1,'SUPPLIER_DEBT_PAID','debts',$2,$3::json,$4::json)`, [actorId,id,
        JSON.stringify({paidAmount:debt.rows[0].paid_amount,status:debt.rows[0].status}),
        JSON.stringify({paidAmount:amountNumber(nextPaid),status:nextStatus,
          debtPaymentId:payment.rows[0].id,cashTransactionId:cash.rows[0].id})]);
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
