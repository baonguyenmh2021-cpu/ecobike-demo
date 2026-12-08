import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { provisionalSharedAllocation } from './expense-allocation.policy';
import { centsToDecimal, decimalToCents } from './report-decimal';

export interface MonthlySaleWeight {
  month: string;
  onlineSale: string;
  posSale: string;
  invalidSales: number;
  undatedSalesInMonth: number;
}

export interface ExpenseScheduleProjection {
  allocationId: string;
  expenseId: string;
  expenseCode: string;
  expenseCategory: string;
  channelScope: 'ONLINE' | 'POS' | 'SHARED';
  documentRef: string;
  description: string;
  expenseStatus: string;
  correctionOfId: string | null;
  serviceDate: string;
  periodMonth: string;
  scheduledAmount: string;
  onlineAmount: string;
  posAmount: string;
  unallocatedAmount: string;
  effectiveStatus: 'PROVISIONAL' | 'UNALLOCATED' | 'FROZEN';
  periodClosed: boolean;
}

export interface ExpensePeriodProjection {
  storageReady: boolean;
  status:
    | 'STORAGE_REVIEW_REQUIRED'
    | 'OPEN_PERIOD_UNCLOSED'
    | 'PROVISIONAL'
    | 'PROVISIONAL_UNALLOCATED'
    | 'COMPLETE';
  amount: string | null;
  directOrAllocatedAmount: string | null;
  onlineAmount: string | null;
  posAmount: string | null;
  unallocatedAmount: string | null;
  closedMonthsComplete: boolean;
  hasProvisional: boolean;
  hasUnallocated: boolean;
  months: Array<{
    periodMonth: string;
    status: 'OPEN' | 'CLOSED';
    onlineSale: string;
    posSale: string;
    totalExpense: string;
    version: number;
    closedAt: Date | null;
  }>;
  totalAllocations: number;
  entries: ExpenseScheduleProjection[];
}

export function enumerateVietnamMonths(from: string, to: string): string[] {
  const months: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));

  while (true) {
    const start = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
    if (start >= to) break;
    months.push(start.slice(0, 7));
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

export function monthDateBounds(month: string): { start: string; nextStart: string } {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const nextYear = m === 12 ? year + 1 : year;
  const nextMonth = m === 12 ? 1 : m + 1;
  return {
    start: `${month}-01`,
    nextStart: `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01`,
  };
}

export function allocateSignedAmount(
  scheduledCents: bigint,
  channelScope: 'ONLINE' | 'POS' | 'SHARED',
  onlineSaleCents: bigint,
  posSaleCents: bigint,
): {
  onlineCents: bigint;
  posCents: bigint;
  unallocatedCents: bigint;
  status: 'PROVISIONAL' | 'UNALLOCATED';
} {
  if (channelScope === 'ONLINE') {
    return {
      onlineCents: scheduledCents,
      posCents: 0n,
      unallocatedCents: 0n,
      status: 'PROVISIONAL',
    };
  }
  if (channelScope === 'POS') {
    return {
      onlineCents: 0n,
      posCents: scheduledCents,
      unallocatedCents: 0n,
      status: 'PROVISIONAL',
    };
  }

  const sign = scheduledCents < 0n ? -1n : 1n;
  const absAmount = scheduledCents < 0n ? -scheduledCents : scheduledCents;
  const split = provisionalSharedAllocation(absAmount, onlineSaleCents, posSaleCents);
  return {
    onlineCents: sign * split.online,
    posCents: sign * split.pos,
    unallocatedCents: sign * split.unallocated,
    status: split.status,
  };
}

@Injectable()
export class ExpenseReadService {
  async hasExpenseStorage(client: PoolClient): Promise<boolean> {
    const check = await client.query<{ present: boolean }>(
      `SELECT (
         to_regclass('public.operating_expenses') IS NOT NULL
         AND to_regclass('public.expense_allocations') IS NOT NULL
         AND to_regclass('public.expense_period_closures') IS NOT NULL
       ) AS present`,
    );
    return Boolean(check.rows[0]?.present);
  }

  async readMonthlySaleWeightOnClient(
    client: PoolClient,
    month: string,
  ): Promise<MonthlySaleWeight> {
    const { start, nextStart } = monthDateBounds(month);
    const row = (
      await client.query<{
        onlineSale: string;
        posSale: string;
        invalidSales: number;
        undatedSalesInMonth: number;
      }>(
        `WITH bounds AS (
           SELECT $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS lo,
                  $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS hi
         ), item_totals AS (
           SELECT i.order_id,
                  count(*) AS n,
                  sum(i.quantity::numeric * i.unit_price) AS gross
           FROM order_items i
           GROUP BY i.order_id
         ), valid_sales AS (
           SELECT o.channel,
                  (s.gross - o.discount_amount) AS net_sale,
                  (COALESCE(s.n, 0) > 0 AND s.gross = o.subtotal AND s.gross >= o.discount_amount) AS valid
           FROM orders o
           LEFT JOIN item_totals s ON s.order_id = o.id
           CROSS JOIN bounds b
           WHERE CASE WHEN o.channel = 'POS' THEN o.completed_at ELSE o.delivered_at END >= b.lo
             AND CASE WHEN o.channel = 'POS' THEN o.completed_at ELSE o.delivered_at END < b.hi
         )
         SELECT
           COALESCE(sum(net_sale) FILTER (WHERE valid AND channel = 'ONLINE'), 0)::text AS "onlineSale",
           COALESCE(sum(net_sale) FILTER (WHERE valid AND channel = 'POS'), 0)::text AS "posSale",
           count(*) FILTER (WHERE NOT valid)::int AS "invalidSales",
           (
             SELECT count(*)::int
             FROM orders o2, bounds b2
             WHERE o2.status IN ('DELIVERED', 'COMPLETED', 'RETURNED')
               AND CASE WHEN o2.channel = 'POS' THEN o2.completed_at ELSE o2.delivered_at END IS NULL
               AND o2.placed_at >= b2.lo
               AND o2.placed_at < b2.hi
           ) AS "undatedSalesInMonth"
         FROM valid_sales`,
        [start, nextStart],
      )
    ).rows[0];

    return {
      month,
      onlineSale: row?.onlineSale ?? '0.00',
      posSale: row?.posSale ?? '0.00',
      invalidSales: row?.invalidSales ?? 0,
      undatedSalesInMonth: row?.undatedSalesInMonth ?? 0,
    };
  }

  async readPeriodSummaryOnClient(
    client: PoolClient,
    q: { from: string; to: string; channel: string },
    page = 1,
    pageSize = 20,
  ): Promise<ExpensePeriodProjection> {
    if (!(await this.hasExpenseStorage(client))) {
      return {
        storageReady: false,
        status: 'STORAGE_REVIEW_REQUIRED',
        amount: null,
        directOrAllocatedAmount: null,
        onlineAmount: null,
        posAmount: null,
        unallocatedAmount: null,
        closedMonthsComplete: false,
        hasProvisional: false,
        hasUnallocated: false,
        months: [],
        totalAllocations: 0,
        entries: [],
      };
    }

    const monthsList = enumerateVietnamMonths(q.from, q.to);
    const closureRows = (
      await client.query<{
        periodMonth: string;
        status: 'OPEN' | 'CLOSED';
        version: number;
        onlineSale: string;
        posSale: string;
        totalExpense: string;
        closedAt: Date | null;
      }>(
        `SELECT period_month AS "periodMonth",
                status,
                version,
                online_sale_amount::text AS "onlineSale",
                pos_sale_amount::text AS "posSale",
                total_expense_amount::text AS "totalExpense",
                closed_at AS "closedAt"
         FROM expense_period_closures
         WHERE period_month = ANY($1::char(7)[])
         ORDER BY period_month ASC`,
        [monthsList],
      )
    ).rows;

    const rawLines = (
      await client.query<{
        allocationId: string;
        expenseId: string;
        expenseCode: string;
        expenseCategory: string;
        channelScope: 'ONLINE' | 'POS' | 'SHARED';
        documentRef: string;
        description: string;
        expenseStatus: string;
        correctionOfId: string | null;
        serviceDate: string;
        periodMonth: string;
        scheduledAmount: string;
        onlineAmount: string;
        posAmount: string;
        unallocatedAmount: string;
        allocationStatus: 'PROVISIONAL' | 'UNALLOCATED' | 'FROZEN';
      }>(
        `SELECT ea.id::text AS "allocationId",
                oe.id::text AS "expenseId",
                oe.code AS "expenseCode",
                oe.expense_category AS "expenseCategory",
                oe.channel_scope AS "channelScope",
                oe.document_ref AS "documentRef",
                oe.description,
                oe.status AS "expenseStatus",
                oe.correction_of_id::text AS "correctionOfId",
                ea.service_date::text AS "serviceDate",
                ea.period_month AS "periodMonth",
                ea.scheduled_amount::text AS "scheduledAmount",
                ea.online_amount::text AS "onlineAmount",
                ea.pos_amount::text AS "posAmount",
                ea.unallocated_amount::text AS "unallocatedAmount",
                ea.allocation_status AS "allocationStatus"
         FROM expense_allocations ea
         JOIN operating_expenses oe ON oe.id = ea.expense_id
         WHERE ea.service_date >= $1::date
           AND ea.service_date < $2::date
           AND ($3::text = 'ALL' OR oe.channel_scope = $3 OR oe.channel_scope = 'SHARED')
         ORDER BY ea.service_date DESC, ea.id DESC`,
        [q.from, q.to, q.channel],
      )
    ).rows;

    const closureMap = new Map(closureRows.map((row) => [row.periodMonth, row]));
    const weightMap = new Map<string, { online: bigint; pos: bigint }>();
    const monthSummaries: ExpensePeriodProjection['months'] = [];
    const monthsWithSharedOpen = new Set(
      rawLines
        .filter(
          (row) =>
            row.channelScope === 'SHARED' &&
            closureMap.get(row.periodMonth)?.status !== 'CLOSED',
        )
        .map((row) => row.periodMonth),
    );

    for (const month of monthsList) {
      const closure = closureMap.get(month);
      if (closure?.status === 'CLOSED') {
        weightMap.set(month, {
          online: decimalToCents(closure.onlineSale),
          pos: decimalToCents(closure.posSale),
        });
        monthSummaries.push({
          periodMonth: month,
          status: 'CLOSED',
          onlineSale: closure.onlineSale,
          posSale: closure.posSale,
          totalExpense: closure.totalExpense,
          version: closure.version,
          closedAt: closure.closedAt,
        });
      } else {
        let onlineSale = '0.00';
        let posSale = '0.00';
        if (monthsWithSharedOpen.has(month)) {
          const live = await this.readMonthlySaleWeightOnClient(client, month);
          onlineSale = live.onlineSale;
          posSale = live.posSale;
          weightMap.set(month, {
            online: decimalToCents(onlineSale),
            pos: decimalToCents(posSale),
          });
        }
        monthSummaries.push({
          periodMonth: month,
          status: 'OPEN',
          onlineSale,
          posSale,
          totalExpense: closure?.totalExpense ?? '0.00',
          version: closure?.version ?? 0,
          closedAt: null,
        });
      }
    }

    let onlineCents = 0n;
    let posCents = 0n;
    let unallocatedCents = 0n;
    let hasProvisional = false;
    let hasUnallocated = false;

    const projected: ExpenseScheduleProjection[] = [];

    for (const row of rawLines) {
      const closure = closureMap.get(row.periodMonth);
      const isClosed = closure?.status === 'CLOSED';
      let lineOnline: bigint;
      let linePos: bigint;
      let lineUnallocated: bigint;
      let effectiveStatus: 'PROVISIONAL' | 'UNALLOCATED' | 'FROZEN';

      if (isClosed) {
        lineOnline = decimalToCents(row.onlineAmount);
        linePos = decimalToCents(row.posAmount);
        lineUnallocated = decimalToCents(row.unallocatedAmount);
        effectiveStatus = 'FROZEN';
      } else {
        const w = weightMap.get(row.periodMonth) ?? { online: 0n, pos: 0n };
        const split = allocateSignedAmount(
          decimalToCents(row.scheduledAmount),
          row.channelScope,
          w.online,
          w.pos,
        );
        lineOnline = split.onlineCents;
        linePos = split.posCents;
        lineUnallocated = split.unallocatedCents;
        effectiveStatus = split.status;
        hasProvisional = true;
      }

      if (lineUnallocated !== 0n) {
        hasUnallocated = true;
      }

      onlineCents += lineOnline;
      posCents += linePos;
      unallocatedCents += lineUnallocated;

      projected.push({
        allocationId: row.allocationId,
        expenseId: row.expenseId,
        expenseCode: row.expenseCode,
        expenseCategory: row.expenseCategory,
        channelScope: row.channelScope,
        documentRef: row.documentRef,
        description: row.description,
        expenseStatus: row.expenseStatus,
        correctionOfId: row.correctionOfId,
        serviceDate: row.serviceDate,
        periodMonth: row.periodMonth,
        scheduledAmount: row.scheduledAmount,
        onlineAmount: centsToDecimal(lineOnline),
        posAmount: centsToDecimal(linePos),
        unallocatedAmount: centsToDecimal(lineUnallocated),
        effectiveStatus,
        periodClosed: isClosed,
      });
    }

    const totalStoreCents = onlineCents + posCents + unallocatedCents;
    const reportedCents =
      q.channel === 'ONLINE'
        ? onlineCents
        : q.channel === 'POS'
          ? posCents
          : totalStoreCents;

    const allMonthsClosed =
      monthsList.length > 0 &&
      monthsList.every((m) => closureMap.get(m)?.status === 'CLOSED');

    const offset = Math.max(0, (page - 1) * pageSize);
    const pagedEntries = projected.slice(offset, offset + pageSize);

    let status: ExpensePeriodProjection['status'];
    let amount: string | null;
    let closedMonthsComplete = false;

    if (allMonthsClosed) {
      if (q.channel !== 'ALL' && unallocatedCents !== 0n) {
        status = 'PROVISIONAL_UNALLOCATED';
        amount = centsToDecimal(reportedCents);
      } else {
        status = 'COMPLETE';
        amount = centsToDecimal(reportedCents);
        closedMonthsComplete = true;
      }
    } else if (projected.length > 0) {
      status = 'PROVISIONAL';
      amount = centsToDecimal(reportedCents);
    } else {
      status = 'OPEN_PERIOD_UNCLOSED';
      amount = null;
    }

    return {
      storageReady: true,
      status,
      amount,
      directOrAllocatedAmount: centsToDecimal(reportedCents),
      onlineAmount: centsToDecimal(onlineCents),
      posAmount: centsToDecimal(posCents),
      unallocatedAmount: centsToDecimal(unallocatedCents),
      closedMonthsComplete,
      hasProvisional,
      hasUnallocated,
      months: monthSummaries,
      totalAllocations: projected.length,
      entries: pagedEntries,
    };
  }
}
