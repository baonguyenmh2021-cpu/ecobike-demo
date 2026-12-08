import { requestJson } from '../../services/http-client';
import type { ExpensePeriodProjection } from '../expenses/expenses.api';

export interface ProfitChannelSummary {
  channel: string;
  salesRevenue: string;
  returnsRevenue: string;
  netRevenue: string;
  vat: string;
  shipping: string;
  delivered: number;
  placed: number;
  soldCogs: string;
  reversedCogs: string;
  netCogs: string;
  revenueIssues: number;
  costIssues: number;
  issues: number;
  grossComplete: boolean;
  grossProfit: string | null;
  knownValidGrossProfit: string;
  grossMarginPct: string | null;
  grossMarginStatus: 'OK' | 'INCOMPLETE' | 'NOT_APPLICABLE';
}

export interface ProfitRevenueEntry {
  type: string;
  id: string;
  orderId: string;
  code: string;
  channel: string;
  at: string;
  amount: string | null;
  vat: string | null;
  valid: boolean;
}

export interface ProfitCostEntry {
  type: string;
  id: string;
  orderId: string;
  code: string;
  channel: string;
  at: string;
  amount: string | null;
  valid: boolean;
}

export interface ProfitReport {
  at: string;
  timezone: string;
  from: string;
  to: string;
  channel: string;
  page: number;
  costPage: number;
  pageSize: number;
  basis: 'ACCRUAL_SNAPSHOT_NOT_CASH';
  revenueTotal: number;
  revenueEntries: ProfitRevenueEntry[];
  costTotal: number;
  costEntries: ProfitCostEntry[];
  channels: ProfitChannelSummary[];
  totals: {
    salesRevenue: string;
    returnsRevenue: string;
    netRevenue: string;
    soldCogs: string;
    reversedCogs: string;
    netCogs: string;
    delivered: number;
    placed: number;
    revenueIssues: number;
    costIssues: number;
  };
  grossComplete: boolean;
  grossProfit: {
    status: 'COMPLETE' | 'INCOMPLETE';
    amount: string | null;
    knownValidAmount: string;
  };
  grossMargin: {
    status: 'OK' | 'INCOMPLETE' | 'NOT_APPLICABLE';
    percentage: string | null;
    nonPositiveRevenue: boolean;
  };
  operatingExpenses: ExpensePeriodProjection | {
    storageReady?: boolean;
    status: string;
    amount: string | null;
    onlineAmount?: string | null;
    posAmount?: string | null;
    unallocatedAmount?: string | null;
    hasUnallocated?: boolean;
    totalAllocations?: number;
    entries?: Array<{
      allocationId: string;
      expenseCode: string;
      expenseCategory: string;
      channelScope: string;
      serviceDate: string;
      periodMonth: string;
      scheduledAmount: string;
      onlineAmount: string;
      posAmount: string;
      unallocatedAmount: string;
      effectiveStatus: string;
    }>;
  };
  operatingProfit: {
    status: string;
    amount: string | null;
  };
  operatingMargin: {
    status: string;
    percentage: string | null;
  };
  expensePage?: number;
  diagnostics: {
    timing: { sales: number; returns: number };
    viewDiagnostics: { mismatchedSales: number };
    posting: { payments: number; refunds: number; orphans: number };
  };
  complete: false;
}

export function getProfitReport(query: string) {
  return requestJson<ProfitReport>(query ? `/reports/profit?${query}` : '/reports/profit');
}
