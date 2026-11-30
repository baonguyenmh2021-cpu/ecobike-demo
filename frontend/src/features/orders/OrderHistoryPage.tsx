import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError, requestJson } from '../../services/http-client';
import { money } from '../products/products.api';
import StoreHeader from '../products/StoreHeader';
import './history.css';

interface History {
  page: number; pageSize: number; total: number;
  orders: Array<{ code: string; status: string; paymentStatus: string;
    total: string; placedAt: string; itemCount: number; invoiceCode: string | null }>;
}
const statuses: Record<string, string> = {
  PLACED: 'Đã đặt', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao', DELIVERED: 'Đã giao', COMPLETED: 'Hoàn tất', CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền để hủy',
};

export default function OrderHistoryPage() {
  const [params, setParams] = useSearchParams();
  const month = params.get('month') ?? '';
  const status = params.get('status') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    if (month) query.set('month', month);
    if (status) query.set('status', status);
    setLoading(true); setError('');
    requestJson<History>(`/customers/me/orders?${query}`, { signal: controller.signal })
      .then(setData).catch((cause) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(cause instanceof ApiRequestError && cause.status === 401
          ? 'Đăng nhập để xem lịch sử mua hàng.'
          : cause instanceof Error ? cause.message : 'Không thể tải lịch sử.');
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [month, status, page]);
  function filter(nextMonth: string, nextStatus: string, nextPage = 1) {
    const query: Record<string, string> = { page: String(nextPage) };
    if (nextMonth) query.month = nextMonth;
    if (nextStatus) query.status = nextStatus;
    setParams(query);
  }
  return <div className="store-page"><StoreHeader /><main className="store-main tracking-main history-main">
    <Link className="back-link" to="/account">← Tài khoản</Link>
    <p className="eyebrow">Tài khoản / Đơn hàng</p><h1>Lịch sử mua hàng</h1>
    <p>Chỉ hiển thị đơn thuộc tài khoản của bạn. Khách mua nhanh tra cứu từng đơn bằng mã và email.</p>
    <div className="history-filters">
      <label>Tháng <input type="month" value={month} onChange={(e) => filter(e.target.value, status)} /></label>
      <label>Trạng thái <select value={status} onChange={(e) => filter(month, e.target.value)}>
        <option value="">Tất cả</option>{Object.entries(statuses).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    {loading && <p role="status">Đang tải lịch sử…</p>}
    {error && <p role="alert" className="form-error">{error} <Link to="/login">Đăng nhập</Link></p>}
    {!loading && data && <>
      <p role="status">{data.total} đơn hàng</p>
      {data.orders.length === 0 && <p>Chưa có đơn hàng trong bộ lọc này.</p>}
      <div className="history-list">{data.orders.map((order) =>
        <article key={order.code} className="history-order">
          <div><strong>{order.code}</strong><small>{new Date(order.placedAt).toLocaleString('vi-VN')}</small></div>
          <div><span>{statuses[order.status] ?? order.status}</span><small>{order.itemCount} sản phẩm</small></div>
          <div><strong>{money(Number(order.total))}</strong><small>{order.invoiceCode ? `Hóa đơn ${order.invoiceCode}` : 'Chưa phát hành hóa đơn'}</small></div>
          <Link to={`/track-order?code=${encodeURIComponent(order.code)}`}>Xem chi tiết</Link>
        </article>)}</div>
      {data.total > data.pageSize && <nav className="history-pages" aria-label="Phân trang đơn hàng">
        <button disabled={page <= 1} onClick={() => filter(month, status, page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / data.pageSize)}</span>
        <button disabled={page * data.pageSize >= data.total} onClick={() => filter(month, status, page + 1)}>Trang sau</button>
      </nav>}
    </>}
  </main></div>;
}
