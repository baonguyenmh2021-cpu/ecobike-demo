import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import '../dashboard/dashboard.css';
import './inventory-report.css';
import ProfitExport from './ProfitExport';
import { getProfitReport, type ProfitReport } from './profit-report.api';

const timestampFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const formatMoney = (value: string | null) =>
  value === null
    ? 'Chưa xác định'
    : `${value.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} VND`;

const formatMargin = (
  status: 'OK' | 'INCOMPLETE' | 'NOT_APPLICABLE',
  percentage: string | null,
) => {
  if (status === 'OK' && percentage !== null) {
    return `${percentage}%`;
  }
  if (status === 'NOT_APPLICABLE') {
    return 'N/A (doanh thu thuần <= 0)';
  }
  return 'Chưa xác định';
};

function Pager({
  label,
  page,
  total,
  change,
}: {
  label: string;
  page: number;
  total: number;
  change: (nextPage: number) => void;
}) {
  return (
    <nav className="management-pagination" aria-label={label}>
      <button type="button" disabled={page <= 1} onClick={() => change(page - 1)}>
        Trang trước
      </button>
      <span>
        Trang {page} / {Math.max(1, Math.ceil(total / 20))}
      </span>
      <button type="button" disabled={page * 20 >= total} onClick={() => change(page + 1)}>
        Trang sau
      </button>
    </nav>
  );
}

export default function ProfitReportPage() {
  const [params, setParams] = useSearchParams();
  const query = params.toString();

  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [channel, setChannel] = useState(params.get('channel') ?? 'ALL');

  const [data, setData] = useState<ProfitReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const next = new URLSearchParams(query);
    setFrom(next.get('from') ?? '');
    setTo(next.get('to') ?? '');
    setChannel(next.get('channel') ?? 'ALL');
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);

    getProfitReport(query)
      .then((response) => {
        if (!active) return;
        setData(response);
        setFrom(response.from);
        setTo(response.to);
        setChannel(response.channel);
      })
      .catch((cause) => {
        if (!active) return;
        setError(
          cause instanceof Error ? cause.message : 'Không thể tải báo cáo lợi nhuận.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, retryCount]);

  function changePage(key: 'page' | 'costPage', nextPage: number) {
    const next = new URLSearchParams(query);
    next.set(key, String(nextPage));
    if (data) {
      next.set('from', data.from);
      next.set('to', data.to);
    }
    setParams(next);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams({ channel });
    if (from) next.set('from', from);
    if (to) next.set('to', to);
    if (next.toString() === query) {
      setRetryCount((v) => v + 1);
    } else {
      setParams(next);
    }
  }

  return (
    <main className="management-main">
      <h1>Báo cáo lợi nhuận</h1>
      <p>
        Lợi nhuận gộp = doanh thu thuần hàng giao − giá vốn (COGS) snapshot. Xe dùng{' '}
        <code>actual_cost</code>, phụ kiện dùng giá vốn bình quân đã lưu; trả hàng đảo tương
        ứng theo snapshot, không đồng nhất với tiền thu/chi.
      </p>

      <section className="management-section" aria-label="Bộ lọc lợi nhuận">
        <h2>Kỳ &amp; kênh bán</h2>
        <form
          className="reconciliation-filters inventory-report-filters"
          onSubmit={handleSubmit}
        >
          <label>
            Từ ngày
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            Đến ngày (không gồm)
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <label>
            Kênh bán
            <select
              value={channel}
              onChange={(event) => setChannel(event.target.value)}
            >
              <option value="ALL">Tất cả</option>
              <option value="ONLINE">Online</option>
              <option value="POS">Tại quầy</option>
            </select>
          </label>
          <button type="submit" className="primary-button">
            Xem lợi nhuận
          </button>
          <button type="button" onClick={() => setRetryCount((v) => v + 1)}>
            Tải lại
          </button>
        </form>
        <p className="dashboard-note">
          Kỳ [từ ngày, đến ngày), giờ Việt Nam. Ngày kết thúc không được tính gộp.
        </p>
      </section>

      {loading && <p role="status">Đang tổng hợp lợi nhuận…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {data && (
        <>
          <ProfitExport
            key={`${data.from}/${data.to}/${data.channel}`}
            from={data.from}
            to={data.to}
            channel={data.channel}
          />

          <p className="dashboard-note">
            Snapshot: {timestampFormatter.format(new Date(data.at))} · {data.from} đến
            trước {data.to} ({data.channel})
          </p>

          <section className="management-section">
            <h2>Báo cáo chưa đầy đủ</h2>
            <p>
              Chi phí vận hành: Chưa xác định. Lợi nhuận hoạt động: Chưa xác định.
            </p>
            <p>
              Chưa có chứng từ chi phí được kế toán xác nhận và lịch phân bổ tháng theo đề
              xuất lưu trữ chi phí. Không mặc định các khoản này bằng 0.
            </p>
            {!data.grossComplete && (
              <p className="dashboard-warning">
                Nguồn doanh thu hoặc giá vốn trong kỳ chưa đầy đủ (lỗi doanh thu:{' '}
                {data.totals.revenueIssues} · lỗi giá vốn: {data.totals.costIssues}). Lợi
                nhuận gộp chính thức giữ trạng thái Chưa xác định.
              </p>
            )}
            {(data.diagnostics.timing.sales > 0 ||
              data.diagnostics.timing.returns > 0 ||
              data.diagnostics.viewDiagnostics.mismatchedSales > 0) && (
              <p className="dashboard-note">
                Đối soát bổ sung: {data.diagnostics.timing.sales} đơn giao /{' '}
                {data.diagnostics.timing.returns} trả hàng thiếu mốc ngày (toàn cửa
                hàng, chưa phân kỳ) · {data.diagnostics.viewDiagnostics.mismatchedSales} đơn
                trong kỳ sử dụng tổng giảm giá ở cấp đơn thay vì view.
              </p>
            )}
          </section>

          <section className="management-section" aria-label="Chỉ số lợi nhuận tổng hợp">
            <h2>Tổng hợp lợi nhuận</h2>
            <dl className="dashboard-facts">
              <div>
                <dt>Doanh thu thuần trước VAT</dt>
                <dd>{formatMoney(data.totals.netRevenue)}</dd>
              </div>
              <div>
                <dt>Giá vốn ròng (COGS snapshot)</dt>
                <dd>{formatMoney(data.totals.netCogs)}</dd>
              </div>
              <div>
                <dt>Lợi nhuận gộp</dt>
                <dd>{formatMoney(data.grossProfit.amount)}</dd>
              </div>
              <div>
                <dt>Biên lợi nhuận gộp</dt>
                <dd>
                  {formatMargin(data.grossMargin.status, data.grossMargin.percentage)}
                </dd>
              </div>
              <div>
                <dt>Chi phí vận hành</dt>
                <dd>Chưa xác định</dd>
              </div>
              <div>
                <dt>Lợi nhuận hoạt động</dt>
                <dd>Chưa xác định</dd>
              </div>
            </dl>
          </section>

          <section className="management-section">
            <h2>Lợi nhuận gộp theo kênh</h2>
            <div
              className="management-table-scroll"
              role="region"
              aria-label="Tổng hợp lợi nhuận theo kênh"
              tabIndex={0}
            >
              <table className="management-table feedback-table">
                <thead>
                  <tr>
                    <th>Kênh</th>
                    <th>Doanh thu thuần</th>
                    <th>Giá vốn ròng</th>
                    <th>Lợi nhuận gộp</th>
                    <th>Biên gộp</th>
                    <th>Cần đối soát</th>
                  </tr>
                </thead>
                <tbody>
                  {data.channels.map((row) => (
                    <tr key={row.channel}>
                      <td data-label="Kênh">{row.channel}</td>
                      <td data-label="Doanh thu thuần">{formatMoney(row.netRevenue)}</td>
                      <td data-label="Giá vốn ròng">{formatMoney(row.netCogs)}</td>
                      <td data-label="Lợi nhuận gộp">
                        {formatMoney(row.grossProfit)}
                      </td>
                      <td data-label="Biên gộp">
                        {formatMargin(row.grossMarginStatus, row.grossMarginPct)}
                      </td>
                      <td data-label="Cần đối soát">{row.issues}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="management-section">
            <h2>
              Sự kiện doanh thu &amp; giảm trả · trang {data.page} ({data.revenueEntries.length}{' '}
              dòng)
            </h2>
            {!data.revenueEntries.length ? (
              <p className="management-empty">
                Không có sự kiện bán hoặc trả trong trang này.
              </p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Nguồn</th>
                      <th>Ngày ghi nhận</th>
                      <th>Giá trị</th>
                      <th>VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.revenueEntries.map((entry) => (
                      <tr key={`${entry.type}-${entry.id}`}>
                        <td data-label="Nguồn">
                          {entry.type} #{entry.id} · {entry.code}
                        </td>
                        <td data-label="Ngày ghi nhận">
                          {timestampFormatter.format(new Date(entry.at))}
                        </td>
                        <td data-label="Giá trị">
                          {formatMoney(entry.amount)}
                          {!entry.valid && ' · Cần đối soát'}
                        </td>
                        <td data-label="VAT">{formatMoney(entry.vat)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              label="Phân trang doanh thu lợi nhuận"
              page={data.page}
              total={data.revenueTotal}
              change={(nextPage) => changePage('page', nextPage)}
            />
          </section>

          <section className="management-section">
            <h2>Nguồn giá vốn (COGS) · {data.costTotal}</h2>
            {!data.costEntries.length ? (
              <p className="management-empty">Không có sự kiện giá vốn trong trang này.</p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Nguồn</th>
                      <th>Ngày ghi nhận</th>
                      <th>Giá vốn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.costEntries.map((entry) => (
                      <tr key={`${entry.type}-${entry.id}`}>
                        <td data-label="Nguồn">
                          {entry.type} #{entry.id} · {entry.code}
                        </td>
                        <td data-label="Ngày ghi nhận">
                          {timestampFormatter.format(new Date(entry.at))}
                        </td>
                        <td data-label="Giá vốn">
                          {formatMoney(entry.amount)}
                          {!entry.valid && ' · Cần đối soát'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              label="Phân trang giá vốn lợi nhuận"
              page={data.costPage}
              total={data.costTotal}
              change={(nextPage) => changePage('costPage', nextPage)}
            />
          </section>

          <p className="dashboard-note">
            Báo cáo quản trị nội bộ, không đồng nhất với tiền thu/chi và không phải báo cáo
            tài chính hoặc báo cáo thuế chính thức.
          </p>
        </>
      )}
    </main>
  );
}
