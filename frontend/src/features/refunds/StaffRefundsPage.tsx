import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatVnd } from '../payments/payments.api';
import { listRefunds, type Refund } from './refunds.api';

export default function StaffRefundsPage() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; refunds: Refund[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    listRefunds(page).then((result) => {
      if (active) { setData(result); setError(''); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải hoàn tiền.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page]);
  return <main className="management-main">
    <div className="management-title-row"><div><p className="eyebrow">Kế toán / Hoàn tiền</p>
      <h1>Khoản hoàn tiền</h1><p>Chỉ xác nhận đã chi sau khi đối chiếu sao kê ngân hàng thật.</p></div>
      <Link className="primary-button" to="/management/refunds/new">Tạo yêu cầu hoàn</Link></div>
    <section className="management-section"><h2>Lịch sử yêu cầu</h2>
      {loading && <p role="status">Đang tải hoàn tiền…</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {!loading && data?.refunds.length === 0 && <p className="management-empty">Chưa có yêu cầu hoàn tiền.</p>}
      {!loading && data && data.refunds.length > 0 &&
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>Đơn</th><th>Số tiền</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>{data.refunds.map((refund) => <tr key={refund.id}>
            <td data-label="Đơn"><strong>{refund.orderCode}</strong></td>
            <td data-label="Số tiền">{formatVnd(refund.amount)}</td>
            <td data-label="Trạng thái">{refund.status === 'PENDING' ? 'Chờ chi' :
              refund.status === 'SUCCESS' ? 'Đã chi' : refund.status === 'FAILED' ?
                'Chi thất bại' : refund.status}</td>
            <td data-label="Thao tác"><Link to={`/management/refunds/${refund.id}`}>Xem khoản hoàn</Link></td>
          </tr>)}</tbody></table></div>}
      {data && data.total > 20 && <nav className="management-pagination" aria-label="Phân trang hoàn tiền">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </main>;
}
