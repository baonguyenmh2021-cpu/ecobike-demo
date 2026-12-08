import { Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { requireActiveOwnerOnClient } from '../reporting/owner-report-access';
import {
  subtractDecimals,
  sumDecimals,
  sumIntegers,
} from '../reporting/report-decimal';
import { RevenueReportService } from '../reporting/revenue-report.service';
import type { DashboardKpi, DashboardQuery } from './dashboard.query';

const TIMEZONE = 'Asia/Ho_Chi_Minh';

type RevenueReport = Awaited<ReturnType<RevenueReportService['readOnClient']>>;

type Outcome<T> = { ok: true; value: T } | { ok: false };

interface KpiError {
  status: 'ERROR';
  message: string;
}

function kpiError(message: string): KpiError {
  return { status: 'ERROR', message };
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly revenue: RevenueReportService,
  ) {}

  read(actor: string, token: string | null, query: DashboardQuery) {
    return this.tx.run(async (client) => {
      // One read-only snapshot for every KPI; GET never repairs or writes data.
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC54');
      await requireActiveOwnerOnClient(
        client,
        actor,
        'Chỉ Owner đang hoạt động với phiên đầy đủ mới được xem dashboard tổng quan UC54.',
      );

      const asOf = (
        await client.query<{ asOf: Date }>('SELECT transaction_timestamp() AS "asOf"')
      ).rows[0].asOf;

      const wanted = new Set<DashboardKpi>(query.kpis);
      const kpis: Partial<Record<DashboardKpi, unknown>> = {};

      if (wanted.has('revenue') || wanted.has('cash')) {
        const report = await this.isolated(client, 'revenue', () =>
          this.revenue.readOnClient(
            { from: query.from, to: query.to, channel: query.channel, page: 1 },
            client,
            1,
          ),
        );

        if (wanted.has('revenue')) {
          kpis.revenue = report.ok
            ? this.revenueKpi(report.value, query)
            : kpiError('Không thể tổng hợp KPI doanh thu. Vui lòng thử lại.');
        }
        if (wanted.has('cash')) {
          kpis.cash = report.ok
            ? this.cashKpi(report.value, query)
            : kpiError('Không thể tổng hợp KPI tiền thu. Vui lòng thử lại.');
        }
      }

      if (wanted.has('inventory')) {
        const inventory = await this.isolated(client, 'inventory', () =>
          this.inventoryKpi(client, asOf),
        );
        kpis.inventory = inventory.ok
          ? inventory.value
          : kpiError('Không thể tổng hợp KPI tồn khả dụng. Vui lòng thử lại.');
      }

      if (wanted.has('approvals')) {
        const approvals = await this.isolated(client, 'approvals', () =>
          this.approvalsKpi(client, asOf),
        );
        kpis.approvals = approvals.ok
          ? approvals.value
          : kpiError('Không thể tổng hợp KPI yêu cầu chờ duyệt. Vui lòng thử lại.');
      }

      return {
        asOf,
        timezone: TIMEZONE,
        from: query.from,
        to: query.to,
        channel: query.channel,
        requested: query.kpis,
        kpis,
      };
    });
  }

  /**
   * A failing KPI is rolled back to its savepoint and reported as ERROR so the
   * other KPIs still render. Values are never replaced by an invented zero.
   */
  private async isolated<T>(
    client: PoolClient,
    name: string,
    work: () => Promise<T>,
  ): Promise<Outcome<T>> {
    const savepoint = `dashboard_${name}`;
    await client.query(`SAVEPOINT ${savepoint}`);
    try {
      const value = await work();
      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
      return { ok: true, value };
    } catch {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      this.logger.warn(`Dashboard KPI ${name} could not be composed.`);
      return { ok: false };
    }
  }

  private revenueKpi(report: RevenueReport, query: DashboardQuery) {
    const channels = report.summary.map((row) => ({
      channel: row.channel,
      sales: row.sales,
      returns: row.returns,
      net: row.net,
      delivered: row.delivered,
      issues: row.issues,
    }));

    return {
      status: 'OK' as const,
      basis: 'PERIOD' as const,
      asOf: report.at,
      from: query.from,
      to: query.to,
      timezone: TIMEZONE,
      channel: query.channel,
      source: {
        code: 'REVENUE_EVENTS',
        tables: ['orders', 'order_items', 'return_requests'],
      },
      complete: report.complete,
      timing: report.timing,
      mismatchedSales: report.viewDiagnostics.mismatchedSales,
      total: {
        sales: sumDecimals(channels.map((row) => row.sales)),
        returns: sumDecimals(channels.map((row) => row.returns)),
        net: sumDecimals(channels.map((row) => row.net)),
        delivered: Number(sumIntegers(channels.map((row) => row.delivered))),
      },
      channels,
    };
  }

  private cashKpi(report: RevenueReport, query: DashboardQuery) {
    const channels = report.summary.map((row) => ({
      channel: row.channel,
      collected: row.collected,
      refunded: row.refunded,
      net: subtractDecimals(row.collected, row.refunded),
    }));
    const collected = sumDecimals(channels.map((row) => row.collected));
    const refunded = sumDecimals(channels.map((row) => row.refunded));
    const cashComplete =
      report.posting.payments === 0 &&
      report.posting.refunds === 0 &&
      report.posting.orphans === 0;

    return {
      status: 'OK' as const,
      basis: 'PERIOD' as const,
      scope: 'ORDER_PAYMENTS_AND_REFUNDS' as const,
      asOf: report.at,
      from: query.from,
      to: query.to,
      timezone: TIMEZONE,
      channel: query.channel,
      source: {
        code: 'POSTED_CASH',
        tables: ['cash_transactions', 'payments', 'refunds'],
      },
      complete: cashComplete,
      unposted: {
        payments: report.posting.payments,
        refunds: report.posting.refunds,
        orphans: report.posting.orphans,
      },
      total: {
        collected,
        refunded,
        net: subtractDecimals(collected, refunded),
      },
      channels,
    };
  }

  private async inventoryKpi(client: PoolClient, asOf: Date) {
    // Sellable ACTIVE SKUs only; quantities only, no valuation or unit cost.
    const kinds = (
      await client.query<{
        kind: string;
        skus: number;
        onHand: string;
        reserved: string;
        quarantine: string;
        available: string;
        lowSkus: number;
      }>(
        `SELECT p.product_kind AS kind,
                count(*)::int AS skus,
                COALESCE(sum(i.quantity_on_hand::bigint), 0)::text AS "onHand",
                COALESCE(sum(i.reserved_quantity::bigint), 0)::text AS reserved,
                COALESCE(sum(i.quarantine_quantity::bigint), 0)::text AS quarantine,
                COALESCE(
                  sum(i.quantity_on_hand::bigint - i.reserved_quantity - i.quarantine_quantity),
                  0
                )::text AS available,
                count(*) FILTER (
                  WHERE i.quantity_on_hand::bigint - i.reserved_quantity - i.quarantine_quantity
                        < i.min_quantity
                )::int AS "lowSkus"
         FROM products p
         JOIN inventories i ON i.product_id = p.id
         WHERE p.status = 'ACTIVE'
         GROUP BY p.product_kind
         ORDER BY p.product_kind`,
      )
    ).rows;

    const missing = (
      await client.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM products p
         WHERE p.status = 'ACTIVE'
           AND NOT EXISTS (SELECT 1 FROM inventories i WHERE i.product_id = p.id)`,
      )
    ).rows[0].count;

    return {
      status: 'OK' as const,
      basis: 'CURRENT' as const,
      asOf,
      periodFiltered: false,
      channelFiltered: false,
      source: {
        code: 'INVENTORIES',
        tables: ['inventories', 'products'],
      },
      complete: missing === 0,
      missingInventorySkus: missing,
      total: {
        skus: Number(sumIntegers(kinds.map((row) => row.skus))),
        available: sumIntegers(kinds.map((row) => row.available)),
        lowSkus: Number(sumIntegers(kinds.map((row) => row.lowSkus))),
      },
      kinds,
    };
  }

  private async approvalsKpi(client: PoolClient, asOf: Date) {
    const types = (
      await client.query<{
        type: string;
        pending: number;
        expired: number;
        oldestAt: Date;
      }>(
        `SELECT a.approval_type AS type,
                count(*)::int AS pending,
                count(*) FILTER (
                  WHERE a.expires_at IS NOT NULL AND a.expires_at <= $1
                )::int AS expired,
                min(a.created_at) AS "oldestAt"
         FROM approval_requests a
         WHERE a.status IN ('SUBMITTED', 'PENDING')
         GROUP BY a.approval_type
         ORDER BY a.approval_type`,
        [asOf],
      )
    ).rows;

    return {
      status: 'OK' as const,
      basis: 'CURRENT' as const,
      asOf,
      periodFiltered: false,
      channelFiltered: false,
      source: {
        code: 'APPROVAL_REQUESTS',
        tables: ['approval_requests'],
      },
      complete: true,
      total: {
        pending: Number(sumIntegers(types.map((row) => row.pending))),
        expired: Number(sumIntegers(types.map((row) => row.expired))),
      },
      types,
    };
  }
}
