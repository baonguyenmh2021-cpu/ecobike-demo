import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatVnd, listBankOrders, type BankOrder } from './payments.api';

export default function StaffPaymentsPage() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; orders: BankOrder[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    listBankOrders(page).then((result) => {
      if (active) { setData(result); setError(''); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải đơn chờ đối chiếu.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page]);
  return <main className="management-main">
    <div className="management-title-row"><div><p className="eyebrow">Kế toán / Chuyển khoản</p>
      <h1>Đối chiếu thanh toán</h1><p>Chỉ ghi nhận tiền sau khi kiểm tra giao dịch trên sao kê thực tế.</p></div>
      <span className="management-count">{data?.total ?? 0} đơn chờ</span></div>
    <section className="management-section"><h2>Đơn chờ xác nhận thu</h2>
      {loading && <p role="status">Đang tải đơn…</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {!loading && data?.orders.length === 0 && <p className="management-empty">Không có đơn chuyển khoản chờ đối chiếu.</p>}
      {!loading && data && data.orders.length > 0 &&
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>Mã đơn</th><th>Người nhận</th><th>Trạng thái</th><th>Còn phải thu</th><th>Thao tác</th></tr></thead>
          <tbody>{data.orders.map((order) => <tr key={order.id}>
            <td data-label="Mã đơn"><strong>{order.code}</strong></td>
            <td data-label="Người nhận">{order.receiverName}</td>
            <td data-label="Trạng thái">{order.paymentStatus === 'PARTIALLY_PAID' ?
              'Đã thu một phần' : 'Chưa thu'}</td>
            <td data-label="Còn phải thu">{formatVnd(order.remaining)}</td>
            <td data-label="Thao tác"><Link to={`/management/payments/${order.id}`}>Đối chiếu</Link></td>
          </tr>)}</tbody></table></div>}
      {data && data.total > 20 && <nav className="management-pagination" aria-label="Phân trang thanh toán">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </main>;
}
