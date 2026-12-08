import ReportExportPanel from './ReportExportPanel';

export default function FinanceExport({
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
      endpointPath="/api/reports/export"
      filePrefix="ecobike-finance"
      requiredPermissions={['UC44', 'UC45']}
      description="Xuất toàn bộ dòng theo kỳ/kênh đã áp dụng, không theo trang. File đọc snapshot mới tại lúc tải; thời điểm chốt được ghi trong file. Chi phí và lợi nhuận hoạt động vẫn chưa xác định."
    />
  );
}
