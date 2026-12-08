import { BadRequestException } from '@nestjs/common';
import { revenueReportQuery } from './revenue-report.query';

function parsePage(value: unknown) {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value)) {
    throw new BadRequestException('Trang không hợp lệ.');
  }
  return Number(value);
}

export function profitReportQuery(q: Record<string, unknown>, now = new Date()) {
  const { costPage, expensePage, ...base } = q;
  if ('cashPage' in q || 'format' in q) {
    throw new BadRequestException('Bộ lọc báo cáo lợi nhuận không hợp lệ.');
  }
  return {
    ...revenueReportQuery(base, now),
    costPage: parsePage(costPage),
    expensePage: parsePage(expensePage),
  };
}

export type ProfitReportQuery = ReturnType<typeof profitReportQuery>;

export function profitExportQuery(q: Record<string, unknown>, now = new Date()) {
  const { format, ...filters } = q;
  if (format !== 'xlsx' && format !== 'pdf') {
    throw new BadRequestException('Định dạng phải là xlsx hoặc pdf.');
  }
  if (Object.keys(filters).some((key) => !['from', 'to', 'channel'].includes(key))) {
    throw new BadRequestException(
      'Chỉ nhận kỳ và kênh; file xuất gồm toàn bộ dòng trong phạm vi.',
    );
  }
  return {
    format,
    query: profitReportQuery(filters, now),
  } as const;
}
