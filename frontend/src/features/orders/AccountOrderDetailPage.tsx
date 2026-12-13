import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { useOptionalSession } from '../auth/session-context';
import CustomerAccountLayout from '../customers/CustomerAccountLayout';
import OrderDetailPanel from './OrderDetailPanel';
import { getTracking, type TrackingDetail } from './tracking.api';

function AccountOrderDetailContent({ code }: { code: string }) {
  const sessionCtx = useOptionalSession();
  const handleAuthError = sessionCtx?.handleAuthError;
  const [detail, setDetail] = useState<TrackingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const loadOrder = useCallback(async (isCurrent: () => boolean) => {
    if (!code) {
      setForbidden(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const result = await getTracking(code);
      if (!isCurrent()) return;
      setDetail(result);
    } catch (cause) {
      if (!isCurrent()) return;
      if (handleAuthError?.(cause)) return;
      if (cause instanceof ApiRequestError && (cause.status === 403 || cause.status === 404)) {
        setDetail(null);
        setForbidden(true);
        return;
      }
      setDetail(null);
      setError(cause instanceof Error ? cause.message : 'Không thể tải thông tin đơn hàng.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [code, handleAuthError]);

  useEffect(() => {
    let current = true;
    void loadOrder(() => current);
    return () => { current = false; };
  }, [loadOrder, retryCount]);

  return (
    <section className="customer-panel">
      <div style={{ marginBottom: 16 }}>
        <Link className="customer-text-link" to="/account/orders">
          ← Quay lại đơn mua của tôi
        </Link>
      </div>

      {loading && (
        <div role="status" aria-label="Đang tải chi tiết đơn hàng">
          <div className="customer-skeleton-line" style={{ width: '40%', marginBottom: 12 }} />
          <div className="customer-skeleton-block" style={{ height: 180 }} />
        </div>
      )}

      {!loading && forbidden && (
        <div role="alert" className="form-error">
          <p>
            Không tìm thấy đơn hàng <strong>{code}</strong> hoặc đơn hàng này không thuộc tài khoản của bạn.
          </p>
          <p>Nếu đây là đơn mua nhanh không đăng nhập, hãy tra cứu bằng mã đơn và email tại trang Tra cứu đơn.</p>
          <Link className="customer-text-link" to={`/track-order?code=${encodeURIComponent(code)}`}>
            Mở trang Tra cứu đơn hàng →
          </Link>
        </div>
      )}

      {!loading && !forbidden && error && (
        <div role="alert" className="form-error">
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button-inline"
            onClick={() => setRetryCount((value) => value + 1)}
          >
            Thử lại tải chi tiết đơn
          </button>
        </div>
      )}

      {!loading && !forbidden && !error && detail && (
        <OrderDetailPanel detail={detail} onDetailChange={setDetail} />
      )}
    </section>
  );
}

export default function AccountOrderDetailPage() {
  const { code = '' } = useParams();

  return (
    <CustomerAccountLayout
      eyebrow="Tài khoản / Chi tiết đơn"
      title={code ? `Đơn hàng ${code}` : 'Chi tiết đơn hàng'}
      subtitle="Xem sản phẩm, thanh toán, trạng thái giao hàng và thao tác hậu mãi trên đơn hàng thuộc tài khoản."
      requireFull
      requiredPermission="UC16"
    >
      {() => <AccountOrderDetailContent key={code} code={code} />}
    </CustomerAccountLayout>
  );
}
