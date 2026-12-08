import { BadRequestException } from '@nestjs/common';
import { revenueReportQuery } from './revenue-report.query';

export function financeReportQuery(q: Record<string, unknown>, now = new Date()) {
  const { costPage, cashPage, expensePage, ...base } = q;
  const page = (v: unknown) => {
    if (v === undefined) return 1;
    if (typeof v !== 'string' || !/^[1-9]\d{0,5}$/.test(v)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    return Number(v);
  };
  return {
    ...revenueReportQuery(base, now),
    costPage: page(costPage),
    cashPage: page(cashPage),
    expensePage: page(expensePage),
  };
}

export type FinanceReportQuery = ReturnType<typeof financeReportQuery>;
