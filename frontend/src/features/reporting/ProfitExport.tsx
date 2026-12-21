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
      description="Xuất báo cáo lợi nhuận toàn bộ dòng theo kỳ/kênh đã áp dụng. Dữ liệu được cập nhật khi tải file; chi phí và lợi nhuận vận hành chưa xác định sẽ được ghi rõ."
    />
  );
}
