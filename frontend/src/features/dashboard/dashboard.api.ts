import { requestJson } from '../../services/http-client';

export type DashboardKpiKey = 'revenue' | 'cash' | 'inventory' | 'approvals';

export interface DashboardKpiError {
  status: 'ERROR';
  message: string;
}

export interface DashboardRevenueChannel {
  channel: string;
  sales: string;
  returns: string;
  net: string;
  delivered: number;
  issues: number;
}

export interface DashboardRevenueKpi {
  status: 'OK';
  basis: 'PERIOD';
  asOf: string;
  from: string;
  to: string;
  timezone: string;
  channel: string;
  source: { code: string; tables: string[] };
  complete: boolean;
  timing: { sales: number; returns: number };
  mismatchedSales: number;
  total: {
    sales: string;
    returns: string;
    net: string;
    delivered: number;
  };
  channels: DashboardRevenueChannel[];
}

export interface DashboardCashChannel {
  channel: string;
  collected: string;
  refunded: string;
  net: string;
}

export interface DashboardCashKpi {
  status: 'OK';
  basis: 'PERIOD';
  scope: 'ORDER_PAYMENTS_AND_REFUNDS';
  asOf: string;
  from: string;
  to: string;
  timezone: string;
  channel: string;
  source: { code: string; tables: string[] };
  complete: boolean;
  unposted: { payments: number; refunds: number; orphans: number };
  total: {
    collected: string;
    refunded: string;
    net: string;
  };
  channels: DashboardCashChannel[];
}

export interface DashboardInventoryKind {
  kind: string;
  skus: number;
  onHand: string;
  reserved: string;
  quarantine: string;
  available: string;
  lowSkus: number;
}

export interface DashboardInventoryKpi {
  status: 'OK';
  basis: 'CURRENT';
  asOf: string;
  periodFiltered: false;
  channelFiltered: false;
  source: { code: string; tables: string[] };
  complete: boolean;
  missingInventorySkus: number;
  total: {
    skus: number;
    available: string;
    lowSkus: number;
  };
  kinds: DashboardInventoryKind[];
}

export interface DashboardApprovalTypeSummary {
  type: string;
  pending: number;
  expired: number;
  oldestAt: string;
}

export interface DashboardApprovalsKpi {
  status: 'OK';
  basis: 'CURRENT';
  asOf: string;
  periodFiltered: false;
  channelFiltered: false;
  source: { code: string; tables: string[] };
  complete: boolean;
  total: {
    pending: number;
    expired: number;
  };
  types: DashboardApprovalTypeSummary[];
}

export interface OwnerDashboardResponse {
  asOf: string;
  timezone: string;
  from: string;
  to: string;
  channel: string;
  requested: DashboardKpiKey[];
  kpis: {
    revenue?: DashboardRevenueKpi | DashboardKpiError;
    cash?: DashboardCashKpi | DashboardKpiError;
    inventory?: DashboardInventoryKpi | DashboardKpiError;
    approvals?: DashboardApprovalsKpi | DashboardKpiError;
  };
}

export function getOwnerDashboard(params: {
  from?: string;
  to?: string;
  channel?: string;
  kpis?: DashboardKpiKey[];
}) {
  const query = new URLSearchParams();
  if (params.from) {
    query.set('from', params.from);
  }
  if (params.to) {
    query.set('to', params.to);
  }
  if (params.channel) {
    query.set('channel', params.channel);
  }
  if (params.kpis?.length) {
    query.set('kpis', params.kpis.join(','));
  }
  const serialized = query.toString();
  return requestJson<OwnerDashboardResponse>(
    serialized ? `/dashboard?${serialized}` : '/dashboard',
  );
}
