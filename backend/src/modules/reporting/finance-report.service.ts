import { Injectable, Optional } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { readCostReportOnClient } from './cost-report.source';
import { ExpenseReadService } from './expense-read.service';
import type { FinanceReportQuery } from './finance-report.query';
import { subtractDecimals, sumDecimals } from './report-decimal';
import { RevenueReportService } from './revenue-report.service';

const cashSources = `WITH cash AS (
 SELECT c.*, COALESCE(po.channel, ro.channel, deo.channel) AS channel
 FROM cash_transactions c
 LEFT JOIN payments p ON c.source_type='PAYMENT' AND p.id=c.source_id
 LEFT JOIN orders po ON po.id=p.order_id
 LEFT JOIN refunds r ON c.source_type='REFUND' AND r.id=c.source_id
 LEFT JOIN orders ro ON ro.id=r.order_id
 LEFT JOIN debt_payments dp ON c.source_type='DEBT_PAYMENT' AND dp.id=c.source_id AND dp.cash_transaction_id=c.id
 LEFT JOIN debts d ON d.id=dp.debt_id AND d.party_type='CUSTOMER' AND d.source_type='ORDER'
 LEFT JOIN orders deo ON deo.id=d.source_id
 WHERE c.status='POSTED'
   AND c.txn_date >= $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
   AND c.txn_date < $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
), selected AS (SELECT * FROM cash WHERE $3::text='ALL' OR channel=$3)`;

@Injectable()
export class FinanceReportService {
  private readonly expenseReader: ExpenseReadService;

  constructor(
    private readonly db: DatabaseService,
    private readonly revenue: RevenueReportService,
    @Optional() expenseRead?: ExpenseReadService,
  ) {
    this.expenseReader = expenseRead ?? new ExpenseReadService();
  }

  async read(q: FinanceReportQuery, exportAll = false) {
    const pageSize = exportAll ? 5001 : 20;
    const client = await this.db.acquireClient();
    const params = [q.from, q.to, q.channel];
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const revenue = await this.revenue.readOnClient(
        { from: q.from, to: q.to, channel: q.channel, page: q.page },
        client,
        pageSize,
      );
      const { costs, costTotal, costEntries } = await readCostReportOnClient(
        client,
        q,
        q.costPage,
        pageSize,
      );
      const expenseProjection = await this.expenseReader.readPeriodSummaryOnClient(
        client,
        q,
        q.expensePage ?? 1,
        pageSize,
      );
      const cash = (
        await client.query(
          cashSources +
            ` SELECT
              COALESCE(sum(amount) FILTER(WHERE txn_type='IN'),0)::text AS inflow,
              COALESCE(sum(amount) FILTER(WHERE txn_type='OUT'),0)::text AS outflow,
              (COALESCE(sum(amount) FILTER(WHERE txn_type='IN'),0)-COALESCE(sum(amount) FILTER(WHERE txn_type='OUT'),0))::text AS net,
              count(*) FILTER(WHERE txn_type NOT IN ('IN','OUT'))::int AS issues,
              (SELECT count(*)::int FROM cash WHERE channel IS NULL) AS unallocated,
              (SELECT count(*)::int FROM selected) AS total
              FROM selected`,
          params,
        )
      ).rows[0];
      const cashEntries = (
        await client.query(
          cashSources +
            ` SELECT s.id::text AS id, s.txn_type AS direction, s.amount::text AS amount,
                     s.txn_date AS at, s.cash_account AS account, s.source_type AS source,
                     s.source_id::text AS "sourceId", s.reversal_of_id::text AS "reversalOfId"
              FROM selected s
              ORDER BY s.txn_date DESC, s.id DESC
              LIMIT $5 OFFSET $4`,
          [...params, (q.cashPage - 1) * pageSize, pageSize],
        )
      ).rows;
      const debtRows = (
        await client.query(
          `SELECT d.party_type AS party,
                  count(*)::int AS count,
                  COALESCE(sum(d.total_amount),0)::text AS total,
                  COALESCE(sum(d.paid_amount),0)::text AS paid,
                  COALESCE(sum(d.total_amount-d.paid_amount),0)::text AS outstanding,
                  count(*) FILTER(WHERE d.paid_amount>d.total_amount OR d.party_type NOT IN ('CUSTOMER','SUPPLIER'))::int AS issues
           FROM debts d
           GROUP BY d.party_type
           ORDER BY d.party_type`,
        )
      ).rows;
      const viewDiagnostics = revenue.viewDiagnostics;
      await client.query('COMMIT');

      const cashComplete =
        cash.issues === 0 && (q.channel === 'ALL' || cash.unallocated === 0);
      const grossComplete =
        revenue.summary.every((row) => row.issues === 0) &&
        costs.every((row) => row.issues === 0);
      const totalNetRevenue = sumDecimals(revenue.summary.map((row) => row.net));
      const totalNetCogs = sumDecimals(costs.map((row) => row.net));
      const grossAmount = subtractDecimals(totalNetRevenue, totalNetCogs);

      let operatingProfit: { status: string; amount: string | null };
      if (!expenseProjection.storageReady || expenseProjection.amount === null) {
        operatingProfit = { status: 'INCOMPLETE_EXPENSES', amount: null };
      } else if (!grossComplete) {
        operatingProfit = { status: 'INCOMPLETE_COGS_OR_REVENUE', amount: null };
      } else if (expenseProjection.status === 'COMPLETE') {
        operatingProfit = {
          status: 'COMPLETE',
          amount: subtractDecimals(grossAmount, expenseProjection.amount),
        };
      } else {
        operatingProfit = {
          status: 'PROVISIONAL',
          amount: subtractDecimals(grossAmount, expenseProjection.amount),
        };
      }

      const complete =
        revenue.complete &&
        cashComplete &&
        grossComplete &&
        expenseProjection.status === 'COMPLETE';

      return {
        at: revenue.at,
        ...q,
        timezone: 'Asia/Ho_Chi_Minh',
        revenue,
        costs,
        costTotal,
        costEntries,
        cash: {
          ...cash,
          entries: cashEntries,
          basis: 'POSTED_LEDGER',
          unallocatedScope: 'STORE_PERIOD',
          complete: cashComplete,
        },
        viewDiagnostics,
        expenses: expenseProjection,
        debts: {
          basis: 'CURRENT_BALANCE',
          asOf: revenue.at,
          scope: 'STORE',
          periodFiltered: false,
          channelFiltered: false,
          rows: debtRows,
        },
        operatingProfit,
        complete,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
