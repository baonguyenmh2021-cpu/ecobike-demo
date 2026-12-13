import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestJson } from '../../services/http-client';
import { useOptionalSession } from '../auth/session-context';
import CustomerAccountLayout from '../customers/CustomerAccountLayout';
import { money } from '../products/products.api';
import './history.css';

interface History {
  page: number;
  pageSize: number;
  total: number;
  orders: Array<{
    code: string;
    status: string;
    paymentStatus: string;
    total: string;
    placedAt: string;
    itemCount: number;
    invoiceCode: string | null;
  }>;
}

const statuses: Record<string, string> = {
  PLACED: 'Đã đặt',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền để hủy',
};

const paymentLabels: Record<string, string> = {
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  PARTIALLY_PAID: 'Thanh toán một phần',
  REFUNDED: 'Đã hoàn tiền',
};

function OrderHistoryContent() {
  const [params, setParams] = useSearchParams();
  const sessionCtx = useOptionalSession();
  const handleAuthError = sessionCtx?.handleAuthError;

  const month = params.get('month') ?? '';
  const status = params.get('status') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);

  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    if (month) query.set('month', month);
    if (status) query.set('status', status);
    setLoading(true);
    setError('');
    requestJson<History>(`/customers/me/orders?${query}`, { signal: controller.signal })
      .then((result) => {
        setData(result);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        if (handleAuthError?.(cause)) return;
        setData(null);
        setError(cause instanceof Error ? cause.message : 'Không thể tải lịch sử.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [month, status, page, retryCount, handleAuthError]);

  function filter(nextMonth: string, nextStatus: string, nextPage = 1) {
    const query: Record<string, string> = { page: String(nextPage) };
    if (nextMonth) query.month = nextMonth;
    if (nextStatus) query.status = nextStatus;
    setParams(query);
  }

  const hasFilters = Boolean(month || status);

  return (
    <section className="customer-panel">
      <div className="history-filters">
        <label>
          Tháng
          <input
            type="month"
            value={month}
            onChange={(event) => filter(event.target.value, status)}
          />
        </label>
        <label>
          Trạng thái
          <select
            value={status}
            onChange={(event) => filter(month, event.target.value)}
          >
            <option value="">Tất cả</option>
            {Object.entries(statuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {hasFilters && (
          <button
            type="button"
            className="customer-secondary-btn"
            onClick={() => setParams({ page: '1' })}
          >
            Xóa bộ lọc
          </button>
        )}
      </div>

      {loading && (
        <div role="status" aria-label="Đang tải lịch sử đơn hàng">
          <div className="customer-skeleton-line" style={{ width: '42%', marginBottom: 14 }} />
          <div className="customer-skeleton-block" style={{ height: 140 }} />
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="form-error">
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button-inline"
            onClick={() => setRetryCount((value) => value + 1)}
          >
            Thử lại tải đơn hàng
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <>
          <p role="status" className="history-total">
            {data.total} đơn hàng
          </p>

          {data.orders.length === 0 ? (
            <div className="customer-empty">
              <p>Chưa có đơn hàng trong bộ lọc này.</p>
              {hasFilters ? (
                <button
                  type="button"
                  className="customer-secondary-btn"
                  onClick={() => setParams({ page: '1' })}
                >
                  Xem toàn bộ đơn hàng
                </button>
              ) : (
                <Link
                  className="primary-button"
                  to="/products"
                  style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
                >
                  Khám phá sản phẩm
                </Link>
              )}
            </div>
          ) : (
            <div className="history-list">
              {data.orders.map((order) => (
                <article key={order.code} className="history-order">
                  <div>
                    <strong>{order.code}</strong>
                    <small>{new Date(order.placedAt).toLocaleString('vi-VN')}</small>
                  </div>
                  <div>
                    <span className="customer-status-badge">
                      {statuses[order.status] ?? order.status}
                    </span>
                    <small>
                      {paymentLabels[order.paymentStatus] ?? order.paymentStatus} · {order.itemCount} sản phẩm
                    </small>
                  </div>
                  <div>
                    <strong>{money(Number(order.total))}</strong>
                    <small>
                      {order.invoiceCode
                        ? `Hóa đơn ${order.invoiceCode}`
                        : 'Chưa phát hành hóa đơn'}
                    </small>
                  </div>
                  <Link to={`/account/orders/${encodeURIComponent(order.code)}`}>
                    Xem chi tiết
                  </Link>
                </article>
              ))}
            </div>
          )}

          {data.total > data.pageSize && (
            <nav className="history-pages" aria-label="Phân trang đơn hàng">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => filter(month, status, page - 1)}
              >
                Trang trước
              </button>
              <span>
                Trang {page} / {Math.ceil(data.total / data.pageSize)}
              </span>
              <button
                type="button"
                disabled={page * data.pageSize >= data.total}
                onClick={() => filter(month, status, page + 1)}
              >
                Trang sau
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export default function OrderHistoryPage() {
  return (
    <CustomerAccountLayout
      eyebrow="Tài khoản / Đơn hàng"
      title="Lịch sử mua hàng"
      subtitle="Chỉ hiển thị các đơn gắn với tài khoản của bạn. Nếu đặt hàng không đăng nhập, dùng trang Tra cứu đơn theo mã và email."
      requireFull
      requiredPermission="UC16"
    >
      {() => <OrderHistoryContent />}
    </CustomerAccountLayout>
  );
}
