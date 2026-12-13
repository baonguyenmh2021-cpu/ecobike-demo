import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../products/products.api';
import { listStaffOrders, type StaffOrderRow } from './staff-orders.api';
import { useOptionalSession } from '../auth/session-context';

const labels: Record<string, string> = {
  PLACED: 'Mới đặt', CONFIRMED: 'Đã xác nhận', CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền', PICKED: 'Đã soạn hàng',
  HANDED_OVER: 'Đã bàn giao', COMPLETED: 'Hoàn tất',
  DELIVERED: 'Đã giao', RETURNED: 'Đã trả hàng',
};
const paymentLabels: Record<string, string> = {
  UNPAID: 'Chưa thanh toán', PAID: 'Đã thanh toán',
  PARTIALLY_PAID: 'Thanh toán một phần', FAILED: 'Thanh toán lỗi',
  REFUNDED: 'Đã hoàn tiền', PARTIALLY_REFUNDED: 'Hoàn tiền một phần',
};

export default function StaffOrdersPage() {
  const handleAuthError = useOptionalSession()?.handleAuthError;
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [data, setData] = useState<{ total: number; orders: StaffOrderRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(null);
    setError('');
    listStaffOrders(page, status).then((result) => {
      if (active) { setData(result); setError(''); }
    }).catch((cause) => {
      if (active && !handleAuthError?.(cause)) setError(cause instanceof Error ? cause.message : 'Không thể tải đơn online.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status, attempt, handleAuthError]);
  return <main className="management-main">
    <div className="management-title-row"><div><p className="eyebrow">Bán hàng / Đơn online</p>
      <h1>Đơn hàng trực tuyến</h1><p>Kiểm tra giữ hàng và thông tin trước khi xác nhận.</p></div>
      <span className="management-count">{loading ? 'Đang tải…' : error ? 'Chưa tải được danh sách' : `${data?.total ?? 0} đơn`}</span></div>
    <section className="management-section"><div className="management-section-head">
      <h2>Danh sách đơn</h2><label>Trạng thái <select value={status}
        onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
        <option value="">Tất cả</option>{Object.entries(labels).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</select></label></div>
      {loading && <p role="status">Đang tải đơn…</p>}
      {error && <div role="alert" className="form-error"><p>{error}</p><button type="button" className="secondary-button-inline" onClick={() => setAttempt((value) => value + 1)}>Thử lại tải danh sách</button></div>}
      {!loading && data && !data.orders.length &&
        <p className="management-empty">{status ? 'Chưa có đơn trong bộ lọc này.' : 'Chưa có đơn hàng trực tuyến.'}</p>}
      {!loading && !error && data && data.orders.length > 0 &&
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>Mã đơn</th><th>Trạng thái</th><th>Thanh toán</th>
            <th>Tổng</th><th>Thao tác</th></tr></thead><tbody>{data.orders.map((order) =>
            <tr key={order.id}><td data-label="Mã đơn"><strong>{order.code}</strong>
              <small>{new Date(order.placedAt).toLocaleString('vi-VN')}</small></td>
              <td data-label="Trạng thái">{labels[order.status] ?? order.status}</td>
              <td data-label="Thanh toán">{paymentLabels[order.paymentStatus] ?? order.paymentStatus}</td>
              <td data-label="Tổng">{money(order.total)}</td>
              <td data-label="Thao tác"><Link to={`/management/orders/${order.id}`}>
                Xử lý</Link></td></tr>)}</tbody></table></div>}
      {!loading && !error && data && data.total > 20 && <nav className="management-pagination" aria-label="Phân trang đơn">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </main>;
}
