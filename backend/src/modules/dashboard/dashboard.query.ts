import { BadRequestException } from '@nestjs/common';
import { revenueReportQuery } from '../reporting/revenue-report.query';

export const DASHBOARD_KPIS = ['revenue', 'cash', 'inventory', 'approvals'] as const;

export type DashboardKpi = (typeof DASHBOARD_KPIS)[number];

const ALLOWED_KEYS = ['from', 'to', 'channel', 'kpis'];

function parseKpis(value: unknown): DashboardKpi[] {
  if (value === undefined) {
    return [...DASHBOARD_KPIS];
  }
  if (typeof value !== 'string' || value.length === 0 || value.length > 60) {
    throw new BadRequestException('Danh sách KPI không hợp lệ.');
  }

  const requested = value.split(',');
  const unique = new Set(requested);
  if (unique.size !== requested.length) {
    throw new BadRequestException('Danh sách KPI bị lặp.');
  }

  for (const name of requested) {
    if (!(DASHBOARD_KPIS as readonly string[]).includes(name)) {
      throw new BadRequestException('Danh sách KPI không hợp lệ.');
    }
  }

  // Keep a stable server order regardless of the client order.
  return DASHBOARD_KPIS.filter((name) => unique.has(name));
}

export function dashboardQuery(query: Record<string, unknown>, now = new Date()) {
  const unknownKey = Object.keys(query).find((key) => !ALLOWED_KEYS.includes(key));
  if (unknownKey !== undefined) {
    throw new BadRequestException('Bộ lọc dashboard không được hỗ trợ.');
  }

  for (const key of ALLOWED_KEYS) {
    const value = query[key];
    if (value !== undefined && typeof value !== 'string') {
      throw new BadRequestException('Bộ lọc dashboard không hợp lệ.');
    }
  }

  const periodInput: Record<string, unknown> = {};
  if (query.from !== undefined) {
    periodInput.from = query.from;
  }
  if (query.to !== undefined) {
    periodInput.to = query.to;
  }
  if (query.channel !== undefined) {
    periodInput.channel = query.channel;
  }

  const period = revenueReportQuery(periodInput, now);

  return {
    from: period.from,
    to: period.to,
    channel: period.channel,
    kpis: parseKpis(query.kpis),
  };
}

export type DashboardQuery = ReturnType<typeof dashboardQuery>;
