import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable,
  NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { ReconcileTransactionDto } from './dto/reconcile-transaction.dto';
import type { PoolClient } from 'pg';

interface ReconciliationRow {
  id: string;
  gateway: string;
  period_date: string | Date;
  payment_id: string | null;
  refund_id: string | null;
  expected_amount: string;
  gateway_amount: string;
  gateway_fee: string | null;
  status: string;
  external_ref: string | null;
  source_reference?: string | null;
  source_date?: Date | null;
  total_count?: number;
}

interface SourceRow {
  id: string;
  amount: string;
  status: string;
  reference: string | null;
  occurred_at: Date | null;
  gateway: string;
}

@Injectable()
export class ReconciliationService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService) {}

  async list(page: number, periodDate: string | null, status: string | null) {
    if (periodDate) this.validPeriod(periodDate);
    const result = await this.database.query<ReconciliationRow>(`WITH matches AS (
      SELECT r.id,r.gateway,r.period_date::text AS period_date,r.payment_id,r.refund_id,
        r.expected_amount,r.gateway_amount,r.gateway_fee,r.status,r.external_ref,
        COALESCE(p.gateway_txn_id,f.gateway_ref) AS source_reference,
        COALESCE(p.paid_at,f.completed_at) AS source_date
      FROM payment_reconciliations r
      LEFT JOIN payments p ON p.id=r.payment_id
      LEFT JOIN refunds f ON f.id=r.refund_id
      WHERE ($1::date IS NULL OR r.period_date=$1::date)
        AND ($2::text IS NULL OR r.status=$2)
    ), total AS (SELECT count(*)::int AS total_count FROM matches), page AS (
      SELECT * FROM matches ORDER BY period_date DESC,id DESC LIMIT 20 OFFSET $3)
    SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [periodDate, status, (page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      reconciliations: result.rows.filter((row) => row.id).map((row) => this.view(row)) };
  }

  private view(row: ReconciliationRow) {
    return { id: row.id, sourceType: row.payment_id ? 'PAYMENT' : 'REFUND',
      sourceId: row.payment_id ?? row.refund_id, gateway: row.gateway,
      periodDate: row.period_date, expectedAmount: row.expected_amount,
      gatewayAmount: row.gateway_amount, gatewayFee: row.gateway_fee ?? '0',
      status: row.status, externalReference: row.external_ref,
      sourceReference: row.source_reference ?? null,
      sourceDate: row.source_date ?? null };
  }

  private validPeriod(value: string) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new BadRequestException('Kỳ đối soát không phải ngày hợp lệ.');
    }
    const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok',
      year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const today = Object.fromEntries(todayParts.map((part) => [part.type, part.value]));
    if (value > `${today.year}-${today.month}-${today.day}`) {
      throw new BadRequestException('Không thể đối soát kỳ trong tương lai.');
    }
    return value;
  }

  private money(value: string) {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  }

  async reconcile(input: ReconcileTransactionDto, idempotencyKey: string,
    actorId: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(idempotencyKey)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    if (BigInt(input.sourceId) > 9223372036854775807n) {
      throw new BadRequestException('ID giao dịch nguồn không hợp lệ.');
    }
    const periodDate = this.validPeriod(input.periodDate);
    const gateway = input.gateway.trim().toUpperCase();
    const externalReference = input.externalReference.trim().toUpperCase();
    const gatewayAmount = input.gatewayAmount;
    const gatewayFee = input.gatewayFee ?? '0';
    const operationKey = `UC39:${idempotencyKey.toLowerCase()}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({
      sourceType: input.sourceType, sourceId: input.sourceId, gateway,
      periodDate, externalReference, gatewayAmount, gatewayFee,
    })).digest('hex');

    return this.transactions.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`reconciliation-operation:${operationKey}`]);
      const prior = await client.query<{ entity_id: string; fingerprint: string;
        status: string }>(`SELECT entity_id,after_json->>'fingerprint' AS fingerprint,
          after_json->>'status' AS status FROM audit_logs
        WHERE action='PAYMENT_RECONCILED' AND entity='payment_reconciliations'
          AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`, [operationKey]);
      if (prior.rows[0]) {
        if (prior.rows[0].fingerprint !== fingerprint) {
          throw new ConflictException('Khóa đối soát đã dùng với dữ liệu khác.');
        }
        return { reconciliationId: prior.rows[0].entity_id,
          status: prior.rows[0].status, changed: false };
      }
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`reconciliation-source:${input.sourceType}:${input.sourceId}:${gateway}:${periodDate}`]);
      const source = await this.source(client, input.sourceType, input.sourceId);
      const actor = await client.query(`SELECT 1 FROM employees WHERE user_id=$1
        AND status='ACTIVE'`, [actorId]);
      if (!actor.rowCount) throw new ConflictException('Kế toán chưa có hồ sơ nhân viên hoạt động.');
      if (source.status !== 'SUCCESS') {
        throw new ConflictException('Chỉ đối soát giao dịch nguồn đã thành công.');
      }
      if (!source.reference || !source.occurred_at) {
        throw new ConflictException('Giao dịch nguồn thiếu mã hoặc thời điểm hoàn tất.');
      }
      const sourcePeriod = (await client.query<{ period: string }>(`
        SELECT ($1::timestamptz AT TIME ZONE 'Asia/Bangkok')::date::text AS period`,
      [source.occurred_at])).rows[0].period;
      const reasons: string[] = [];
      if (source.gateway.toUpperCase() !== gateway) reasons.push('GATEWAY');
      if (source.reference.toUpperCase() !== externalReference) reasons.push('REFERENCE');
      if (this.money(source.amount) !== this.money(gatewayAmount)) reasons.push('AMOUNT');
      if (this.money(gatewayFee) !== 0n) reasons.push('FEE');
      if (sourcePeriod !== periodDate) reasons.push('PERIOD');
      const status = reasons.length ? 'MISMATCH' : 'MATCHED';
      const existing = await client.query<ReconciliationRow>(`
        SELECT * FROM payment_reconciliations WHERE gateway=$1 AND period_date=$2
          AND (($3::text='PAYMENT' AND payment_id=$4) OR
            ($3::text='REFUND' AND refund_id=$4))
        FOR UPDATE`, [gateway, periodDate, input.sourceType, input.sourceId]);
      let reconciliationId: string;
      if (existing.rows[0]) {
        reconciliationId = existing.rows[0].id;
        await client.query(`UPDATE payment_reconciliations SET expected_amount=$2,
          gateway_amount=$3,gateway_fee=$4,status=$5,external_ref=$6 WHERE id=$1`,
        [reconciliationId, source.amount, gatewayAmount, gatewayFee, status,
          externalReference]);
      } else {
        const inserted = await client.query<{ id: string }>(`
          INSERT INTO payment_reconciliations(gateway,period_date,payment_id,refund_id,
            expected_amount,gateway_amount,gateway_fee,status,external_ref)
          VALUES ($1,$2,CASE WHEN $3::text='PAYMENT' THEN $4::bigint END,
            CASE WHEN $3::text='REFUND' THEN $4::bigint END,$5,$6,$7,$8,$9) RETURNING id`,
        [gateway, periodDate, input.sourceType, input.sourceId, source.amount,
          gatewayAmount, gatewayFee, status, externalReference]);
        reconciliationId = inserted.rows[0].id;
      }
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,
        before_json,after_json) VALUES ($1,'PAYMENT_RECONCILED',
        'payment_reconciliations',$2,$3::json,$4::json)`, [actorId,
        reconciliationId, existing.rows[0] ? JSON.stringify({
          gatewayAmount: existing.rows[0].gateway_amount,
          gatewayFee: existing.rows[0].gateway_fee,
          status: existing.rows[0].status,
          externalReference: existing.rows[0].external_ref,
        }) : null, JSON.stringify({ operationKey, fingerprint, status,
          mismatchReasons: reasons, sourceType: input.sourceType,
          sourceId: input.sourceId, sourceReference: source.reference,
          sourcePeriod, expectedAmount: source.amount, gatewayAmount,
          gatewayFee, externalReference })]);
      return { reconciliationId, status, mismatchReasons: reasons, changed: true };
    });
  }

  private async source(client: PoolClient, type: 'PAYMENT' | 'REFUND', id: string) {
    const result = type === 'PAYMENT'
      ? await client.query<SourceRow>(`SELECT id,amount,status,
          gateway_txn_id AS reference,paid_at AS occurred_at,method AS gateway
        FROM payments WHERE id=$1 FOR UPDATE`, [id])
      : await client.query<SourceRow>(`SELECT r.id,r.amount,r.status,
          r.gateway_ref AS reference,r.completed_at AS occurred_at,p.method AS gateway
        FROM refunds r JOIN payments p ON p.id=r.payment_id
        WHERE r.id=$1 FOR UPDATE OF r,p`, [id]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy giao dịch nguồn.');
    return result.rows[0];
  }
}
