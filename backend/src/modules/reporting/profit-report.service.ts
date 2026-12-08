import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { readCostReportOnClient } from './cost-report.source';
import { requireActiveOwnerOnClient } from './owner-report-access';
import type { ProfitReportQuery } from './profit-report.query';
import {
  decimalToCents,
  percentRatio,
  subtractDecimals,
  sumDecimals,
  sumIntegers,
} from './report-decimal';
import { RevenueReportService } from './revenue-report.service';

export interface ProfitReadOptions {
  exportAll?: boolean;
  requireExportPermission?: boolean;
}

@Injectable()
export class ProfitReportService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly revenue: RevenueReportService,
  ) {}

  read(
    actor: string,
    token: string | null,
    q: ProfitReportQuery,
    options: ProfitReadOptions = {},
  ) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC59');
      if (options.requireExportPermission) {
        await this.sessions.requirePermissionOnClient(client, token, actor, 'UC45');
      }
      await requireActiveOwnerOnClient(
        client,
        actor,
        'Chỉ Owner đang hoạt động với phiên đầy đủ mới được xem báo cáo lợi nhuận UC59.',
      );

      const pageSize = options.exportAll ? 5001 : 20;
      return this.readOnClient(client, q, pageSize);
    });
  }

  async readOnClient(client: PoolClient, q: ProfitReportQuery, pageSize = 20) {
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

    const channels = revenue.summary.map((revRow) => {
      const costRow = costs.find((item) => item.channel === revRow.channel) ?? {
        channel: revRow.channel,
        sold: '0.00',
        reversed: '0.00',
        net: '0.00',
        issues: 0,
      };
      const issues = revRow.issues + costRow.issues;
      const channelComplete = issues === 0;
      const knownGrossProfit = subtractDecimals(revRow.net, costRow.net);
      const margin = channelComplete ? percentRatio(knownGrossProfit, revRow.net) : null;
      const marginStatus = !channelComplete
        ? ('INCOMPLETE' as const)
        : margin === null
          ? ('NOT_APPLICABLE' as const)
          : ('OK' as const);

      return {
        channel: revRow.channel,
        salesRevenue: revRow.sales,
        returnsRevenue: revRow.returns,
        netRevenue: revRow.net,
        vat: revRow.vat,
        shipping: revRow.shipping,
        delivered: revRow.delivered,
        placed: revRow.placed,
        soldCogs: costRow.sold,
        reversedCogs: costRow.reversed,
        netCogs: costRow.net,
        revenueIssues: revRow.issues,
        costIssues: costRow.issues,
        issues,
        grossComplete: channelComplete,
        grossProfit: channelComplete ? knownGrossProfit : null,
        knownValidGrossProfit: knownGrossProfit,
        grossMarginPct: margin,
        grossMarginStatus: marginStatus,
      };
    });

    const totalSalesRevenue = sumDecimals(channels.map((ch) => ch.salesRevenue));
    const totalReturnsRevenue = sumDecimals(channels.map((ch) => ch.returnsRevenue));
    const totalNetRevenue = sumDecimals(channels.map((ch) => ch.netRevenue));
    const totalSoldCogs = sumDecimals(channels.map((ch) => ch.soldCogs));
    const totalReversedCogs = sumDecimals(channels.map((ch) => ch.reversedCogs));
    const totalNetCogs = sumDecimals(channels.map((ch) => ch.netCogs));
    const totalGrossAmount = subtractDecimals(totalNetRevenue, totalNetCogs);

    const revenueIssues = Number(sumIntegers(channels.map((ch) => ch.revenueIssues)));
    const costIssues = Number(sumIntegers(channels.map((ch) => ch.costIssues)));
    const grossComplete = revenueIssues === 0 && costIssues === 0;

    const totalMarginPct = grossComplete
      ? percentRatio(totalGrossAmount, totalNetRevenue)
      : null;
    const totalMarginStatus = !grossComplete
      ? ('INCOMPLETE' as const)
      : totalMarginPct === null
        ? ('NOT_APPLICABLE' as const)
        : ('OK' as const);

    const salesAndReturnEntries = revenue.entries.filter(
      (entry) => entry.type === 'SALE' || entry.type === 'RETURN',
    );

    return {
      at: revenue.at,
      timezone: 'Asia/Ho_Chi_Minh',
      from: q.from,
      to: q.to,
      channel: q.channel,
      page: q.page,
      costPage: q.costPage,
      pageSize,
      basis: 'ACCRUAL_SNAPSHOT_NOT_CASH' as const,
      revenueTotal: revenue.total,
      revenueEntries: salesAndReturnEntries,
      costTotal,
      costEntries,
      channels,
      totals: {
        salesRevenue: totalSalesRevenue,
        returnsRevenue: totalReturnsRevenue,
        netRevenue: totalNetRevenue,
        soldCogs: totalSoldCogs,
        reversedCogs: totalReversedCogs,
        netCogs: totalNetCogs,
        delivered: Number(sumIntegers(channels.map((ch) => ch.delivered))),
        placed: Number(sumIntegers(channels.map((ch) => ch.placed))),
        revenueIssues,
        costIssues,
      },
      grossComplete,
      grossProfit: {
        status: grossComplete ? ('COMPLETE' as const) : ('INCOMPLETE' as const),
        amount: grossComplete ? totalGrossAmount : null,
        knownValidAmount: totalGrossAmount,
      },
      grossMargin: {
        status: totalMarginStatus,
        percentage: totalMarginPct,
        nonPositiveRevenue: decimalToCents(totalNetRevenue) <= 0n,
      },
      operatingExpenses: {
        status: 'STORAGE_REVIEW_REQUIRED' as const,
        amount: null,
      },
      operatingProfit: {
        status: 'INCOMPLETE_EXPENSES' as const,
        amount: null,
      },
      operatingMargin: {
        status: 'INCOMPLETE_EXPENSES' as const,
        percentage: null,
      },
      diagnostics: {
        timing: revenue.timing,
        viewDiagnostics: revenue.viewDiagnostics,
        posting: revenue.posting,
      },
      complete: false as const,
    };
  }
}
