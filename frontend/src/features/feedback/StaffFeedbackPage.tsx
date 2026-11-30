import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listFeedback, type FeedbackRow } from './staff-feedback.api';

const labels: Record<string, string> = {
  OPEN: 'Mới tiếp nhận', IN_PROGRESS: 'Đang xử lý', RESOLVED: 'Đã giải quyết',
};

export default function StaffFeedbackPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [data, setData] = useState<{ total: number; feedback: FeedbackRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    listFeedback(page, status).then((result) => {
      if (active) { setData(result); setError(''); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải phản hồi.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status]);
  return <main className="management-main">
    <div className="management-title-row"><div><p className="eyebrow">Hỗ trợ / Phản hồi</p>
      <h1>Quản lý phản hồi</h1><p>Theo dõi phiếu, người xử lý và hạn SLA.</p></div>
      <span className="management-count">{data?.total ?? 0} phiếu</span></div>
    <section className="management-section">
      <div className="management-section-head"><h2>Hàng đợi phản hồi</h2>
        <label>Trạng thái <select value={status} onChange={(event) => {
          setPage(1); setStatus(event.target.value);
        }}><option value="">Tất cả</option>{Object.entries(labels).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</select></label></div>
      {loading && <p role="status">Đang tải phản hồi…</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {!loading && data && data.feedback.length === 0 &&
        <p className="management-empty">Không có phiếu phù hợp.</p>}
      {!loading && data && data.feedback.length > 0 && <div className="management-table-scroll">
        <table className="management-table feedback-table"><thead><tr><th>Mã phiếu</th><th>Đơn</th>
          <th>Trạng thái</th><th>Hạn xử lý</th><th>Thao tác</th></tr></thead><tbody>
          {data.feedback.map((item) => <tr key={item.id}><td data-label="Mã phiếu"><strong>{item.code}</strong>
            <small>{item.type === 'COMPLAINT' ? 'Khiếu nại' : 'Phản hồi'}</small></td>
            <td data-label="Đơn">{item.orderCode ?? '—'}</td>
            <td data-label="Trạng thái">{labels[item.status] ?? item.status}</td>
            <td data-label="Hạn xử lý">{item.dueAt ? new Date(item.dueAt).toLocaleString('vi-VN') : 'Chưa đặt'}</td>
            <td data-label="Thao tác"><Link to={`/management/feedback/${item.id}`}>Xử lý</Link></td></tr>)}</tbody></table>
      </div>}
      {data && data.total > 20 && <nav className="management-pagination" aria-label="Phân trang phản hồi">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </main>;
}
