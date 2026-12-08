import ReportExportPanel from './ReportExportPanel';

export default function ProfitExport({
  from,
  to,
  channel,
}: {
  from: string;
  to: string;
  channel: string;
}) {
  return (
    <ReportExportPanel
      from={from}
      to={to}
      channel={channel}
      endpointPath="/api/reports/profit/export"
      filePrefix="ecobike-profit"
      requiredPermissions={['UC59', 'UC45']}
      description="Xuất báo cáo lợi nhuận toàn bộ dòng theo kỳ/kênh đã áp dụng (UC59 + UC45). File đọc snapshot mới tại lúc tải; chi phí vận hành và lợi nhuận hoạt động ghi rõ trạng thái chưa khả dụng."
    />
  );
}
