import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestJson } from '../../services/http-client';

interface Notice {
  id: string; sku: string; name: string; status: 'OPEN' | 'RESOLVED' | 'INVALIDATED';
  available: string; minimum: number; shortfall: string; createdAt: string; closedAt: string | null;
}
interface History {total: number; entries: Notice[]}
const labels = {OPEN: 'Đang cảnh báo', RESOLVED: 'Đã phục hồi', INVALIDATED: 'Cần đối soát'};

export default function StockNotificationsPage() {
  const [page, setPage] = useState(1), [status, setStatus] = useState(''), [retry, setRetry] = useState(0);
  const [data, setData] = useState<History | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setData(null);
    requestJson<History>(`/inventory/alerts/notifications?${new URLSearchParams({page: String(page), status})}`)
      .then(value => { if (active) setData(value); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải thông báo.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status, retry]);
  return <main className="management-main"><h1>Lịch sử cảnh báo tồn thấp</h1>
    <p>Mỗi đợt tồn thấp chỉ ghi một thông báo nội bộ. Số lượng bên dưới là ảnh chụp tại lúc mở cảnh báo.</p>
    <Link to="/management/inventory/alerts">Xem tồn kho hiện tại</Link>
    <section className="management-section"><div className="reconciliation-filters">
      <label htmlFor="notice-status">Trạng thái cảnh báo</label>
      <select id="notice-status" value={status} onChange={event => { setPage(1); setStatus(event.target.value); }}>
        <option value="">Tất cả</option><option value="OPEN">Đang cảnh báo</option>
        <option value="RESOLVED">Đã phục hồi</option><option value="INVALIDATED">Cần đối soát</option>
      </select><button onClick={() => setRetry(value => value + 1)}>Tải lại</button>
    </div></section>
    {loading && <p role="status">Đang tải lịch sử…</p>}{error && <p role="alert" className="form-error">{error}</p>}
    {data && <section className="management-section"><h2>Các đợt cảnh báo · {data.total}</h2>
      {!data.entries.length ? <p>Chưa có thông báo phù hợp.</p> : <div className="management-table-scroll">
        <table className="management-table feedback-table"><thead><tr><th>Sản phẩm</th><th>Mở cảnh báo</th>
          <th>Khả dụng lúc mở</th><th>Ngưỡng lúc mở</th><th>Thiếu so với ngưỡng</th><th>Trạng thái</th><th>Đóng cảnh báo</th></tr></thead>
          <tbody>{data.entries.map(row => <tr key={row.id}>
            <td data-label="Sản phẩm">{row.sku}<br />{row.name}</td>
            <td data-label="Mở cảnh báo">{new Date(row.createdAt).toLocaleString('vi-VN')}</td>
            <td data-label="Khả dụng lúc mở">{row.available}</td><td data-label="Ngưỡng lúc mở">{row.minimum}</td>
            <td data-label="Thiếu so với ngưỡng">{row.shortfall}</td><td data-label="Trạng thái">{labels[row.status]}</td>
            <td data-label="Đóng cảnh báo">{row.closedAt ? new Date(row.closedAt).toLocaleString('vi-VN') : 'Chưa đóng'}</td>
          </tr>)}</tbody></table></div>}
      {data.total > 20 && <nav className="management-pagination" aria-label="Phân trang thông báo">
        <button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(value => value + 1)}>Trang sau</button>
      </nav>}
    </section>}
  </main>;
}
