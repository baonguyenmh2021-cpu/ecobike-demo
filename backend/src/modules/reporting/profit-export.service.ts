import { BadRequestException, Injectable } from '@nestjs/common';
import { profitExportQuery } from './profit-report.query';
import { ProfitReportService } from './profit-report.service';
import { renderPdf, renderWorkbook } from './report-export.service';

type Section = { name: string; headers: string[]; rows: string[][] };
type ProfitReport = Awaited<ReturnType<ProfitReportService['readOnClient']>>;

const displayValue = (v: unknown) =>
  v === null || v === undefined
    ? 'Chưa xác định'
    : v instanceof Date
      ? v.toISOString()
      : String(v);

const pickRows = (data: Record<string, unknown>[], keys: string[]) =>
  data.map((row) => keys.map((key) => displayValue(row[key])));

export function profitExportSections(d: ProfitReport): Section[] {
  const grossLabel =
    d.grossProfit.status === 'COMPLETE'
      ? displayValue(d.grossProfit.amount)
      : 'Chưa xác định - thiếu nguồn doanh thu hoặc giá vốn';
  const grossMarginLabel =
    d.grossMargin.status === 'OK'
      ? `${d.grossMargin.percentage}%`
      : d.grossMargin.status === 'NOT_APPLICABLE'
        ? 'N/A (doanh thu thuần <= 0)'
        : 'Chưa xác định - thiếu nguồn doanh thu hoặc giá vốn';

  return [
    {
      name: 'Phạm vi',
      headers: ['Tiêu chí', 'Giá trị'],
      rows: [
        ['EcoBike', 'Báo cáo lợi nhuận nội bộ - UC59 / UC45'],
        ['Snapshot / asOf', displayValue(d.at)],
        ['Múi giờ', d.timezone],
        ['Từ ngày (gồm)', d.from],
        ['Đến ngày (không gồm)', d.to],
        ['Kênh', d.channel],
        ['Tiền tệ', 'VND - số tiền dạng văn bản chính xác'],
        ['Cơ sở hạch toán', 'Doanh thu thuần hàng giao trừ COGS snapshot; không đồng nhất tiền mặt'],
        ['Trạng thái lợi nhuận gộp', d.grossComplete ? 'ĐẦY ĐỦ' : 'CHƯA ĐẦY ĐỦ'],
        ['Trạng thái toàn báo cáo', 'CHƯA ĐẦY ĐỦ (thiếu chi phí vận hành xác nhận)'],
        ['Chi phí vận hành', 'Chưa khả dụng - chưa có chứng từ và lịch phân bổ xác nhận'],
        ['Lợi nhuận hoạt động', 'Chưa khả dụng'],
        ['Nguồn bán lệch view', displayValue(d.diagnostics.viewDiagnostics.mismatchedSales)],
        ['Thiếu ngày sự kiện', JSON.stringify(d.diagnostics.timing)],
        ['Lưu ý', 'Bản xuất đọc snapshot mới tại thời điểm tải; không tự sửa dữ liệu khi đọc.'],
        ['Pháp lý', 'Quản trị nội bộ; không phải báo cáo tài chính hoặc báo cáo thuế chính thức.'],
      ],
    },
    {
      name: 'Tổng hợp lợi nhuận',
      headers: ['Chỉ tiêu', 'Giá trị', 'Trạng thái'],
      rows: [
        ['Doanh thu bán hoàn tất', d.totals.salesRevenue, 'SNAPSHOT'],
        ['Giảm trả thương mại', d.totals.returnsRevenue, 'SNAPSHOT'],
        ['Doanh thu thuần trước VAT', d.totals.netRevenue, 'SNAPSHOT'],
        ['Giá vốn hàng bán (COGS)', d.totals.soldCogs, 'SNAPSHOT'],
        ['Đảo giá vốn trả hàng', d.totals.reversedCogs, 'SNAPSHOT'],
        ['Giá vốn ròng', d.totals.netCogs, 'SNAPSHOT'],
        ['Lợi nhuận gộp', grossLabel, d.grossProfit.status],
        ['Biên lợi nhuận gộp (%)', grossMarginLabel, d.grossMargin.status],
        ['Chi phí vận hành', 'Chưa khả dụng', d.operatingExpenses.status],
        ['Lợi nhuận hoạt động', 'Chưa khả dụng', d.operatingProfit.status],
        ['Biên lợi nhuận hoạt động (%)', 'Chưa khả dụng', d.operatingMargin.status],
      ],
    },
    {
      name: 'Lợi nhuận theo kênh',
      headers: [
        'Kênh',
        'Doanh thu thuần',
        'Giá vốn ròng',
        'Lợi nhuận gộp',
        'Biên gộp (%)',
        'Đủ bằng chứng gộp',
        'Cần đối soát',
      ],
      rows: d.channels.map((ch) => [
        ch.channel,
        ch.netRevenue,
        ch.netCogs,
        ch.grossComplete ? displayValue(ch.grossProfit) : 'Chưa xác định',
        ch.grossMarginStatus === 'OK'
          ? `${ch.grossMarginPct}%`
          : ch.grossMarginStatus === 'NOT_APPLICABLE'
            ? 'N/A'
            : 'Chưa xác định',
        String(ch.grossComplete),
        String(ch.issues),
      ]),
    },
    {
      name: 'Sự kiện doanh thu',
      headers: ['Loại', 'ID', 'Đơn', 'Kênh', 'Thời điểm UTC', 'Giá trị', 'VAT', 'Hợp lệ'],
      rows: pickRows(d.revenueEntries as unknown as Record<string, unknown>[], [
        'type',
        'id',
        'code',
        'channel',
        'at',
        'amount',
        'vat',
        'valid',
      ]),
    },
    {
      name: 'Sự kiện giá vốn',
      headers: ['Loại', 'ID', 'Đơn', 'Kênh', 'Thời điểm UTC', 'Giá vốn', 'Hợp lệ'],
      rows: pickRows(d.costEntries as unknown as Record<string, unknown>[], [
        'type',
        'id',
        'code',
        'channel',
        'at',
        'amount',
        'valid',
      ]),
    },
  ];
}

@Injectable()
export class ProfitExportService {
  constructor(private readonly profit: ProfitReportService) {}

  async read(actor: string, token: string | null, q: Record<string, unknown>) {
    const { format, query } = profitExportQuery(q);
    const data = await this.profit.read(actor, token, query, {
      exportAll: true,
      requireExportPermission: true,
    });
    if (Math.max(data.revenueTotal, data.costTotal) > 5000) {
      throw new BadRequestException(
        'Báo cáo vượt 5000 dòng mỗi nguồn. Hãy thu hẹp kỳ hoặc kênh. Không có dòng nào bị cắt khỏi file.',
      );
    }

    const sections = profitExportSections(data);
    return {
      buffer: await (format === 'xlsx' ? renderWorkbook(sections) : renderPdf(sections)),
      filename: `ecobike-profit-${query.from}-${query.to}-${query.channel}.${format}`,
      type:
        format === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf',
    };
  }
}
