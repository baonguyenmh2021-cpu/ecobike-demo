import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalSession } from '../auth/session-context';
import { money } from '../products/products.api';
import { cancelOrder, getTracking, type TrackingDetail } from './tracking.api';
import './tracking.css';
import OrderHoldStatus, { useOrderHold } from './OrderHoldStatus';
import OrderNextStep from './OrderNextStep';
import BankTransferInstructions from '../payments/BankTransferInstructions';

const labels: Record<string, string> = {
  PLACED: 'Đã đặt',
  CONFIRMED: 'Đã xác nhận',
  PICKED: 'Đã soạn hàng',
  HANDED_OVER: 'Đã bàn giao',
  RETURNED: 'Đã trả hàng',
  PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền để hủy',
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  PARTIALLY_PAID: 'Thanh toán một phần',
  REFUNDED: 'Đã hoàn tiền',
  PICKUP: 'Nhận tại cửa hàng',
  DELIVERY: 'Giao hàng',
  PENDING: 'Đang chờ',
  FAILED: 'Không thành công',
};

const label = (value: string) => labels[value] ?? value;

interface OrderDetailPanelProps {
  detail: TrackingDetail;
  onDetailChange: (next: TrackingDetail) => void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}

function OrderDetailPanelContent({
  detail,
  onDetailChange,
  onNotice,
  onError,
}: OrderDetailPanelProps) {
  const sessionCtx = useOptionalSession();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const hold = useOrderHold(detail.holdExpiresAt, detail.status);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function cancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      const msg = 'Vui lòng nhập lý do hủy từ 5 ký tự trở lên.';
      if (onError) onError(msg);
      else setError(msg);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    if (onError) onError('');
    if (onNotice) onNotice('');
    try {
      const result = await cancelOrder(detail.code, trimmedReason, detail.cancellationToken);
      if (!mounted.current) return;
      const updated = await getTracking(detail.code);
      if (!mounted.current) return;
      onDetailChange(updated);
      const successMsg =
        result.refundStatus === 'PENDING'
          ? 'Yêu cầu hủy đã ghi nhận. Khoản đã thu chờ hoàn tiền riêng; đơn chưa hủy hoàn tất.'
          : 'Đơn đã hủy và hàng giữ đã được giải phóng.';
      if (onNotice) onNotice(successMsg);
      else setNotice(successMsg);
      setReason('');
    } catch (cause) {
      if (!mounted.current) return;
      if (sessionCtx?.handleAuthError(cause)) return;
      const errMsg = cause instanceof Error ? cause.message : 'Không thể yêu cầu hủy đơn.';
      if (onError) onError(errMsg);
      else setError(errMsg);
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className="tracking-detail" aria-labelledby="tracking-title">
      <div className="tracking-head">
        <div>
          <p className="eyebrow">{detail.code}</p>
          <h2 id="tracking-title">Thông tin đơn hàng</h2>
        </div>
        <p>Đặt lúc {new Date(detail.placedAt).toLocaleString('vi-VN')}</p>
      </div>

      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}

      <OrderHoldStatus expiresAt={detail.holdExpiresAt} status={detail.status} customer />
      <div className="tracking-statuses">
        <div>
          <span>Xử lý đơn</span>
          <strong>{label(detail.status)}</strong>
        </div>
        <div>
          <span>Thanh toán</span>
          <strong>{label(detail.paymentStatus)}</strong>
        </div>
        <div>
          <span>Nhận hàng</span>
          <strong>{label(detail.fulfillmentMethod)}</strong>
        </div>
      </div>

      <div className="tracking-meta-grid">
        <div>
          <span>Người nhận</span>
          <strong>{detail.receiverName}</strong>
        </div>
        <div>
          <span>Số điện thoại</span>
          <strong>{detail.receiverPhone ?? 'Chưa cung cấp'}</strong>
        </div>
        {detail.shippingAddress && (
          <div className="tracking-meta-full">
            <span>Địa chỉ nhận hàng</span>
            <strong>{detail.shippingAddress}</strong>
          </div>
        )}
      </div>

      <h3>Sản phẩm</h3>
      {detail.items.map((item) => (
        <div className="tracking-line" key={`${item.sku}-${item.name}`}>
          <span>
            {item.name} × {item.quantity}
            <small>{item.sku}</small>
          </span>
          <strong>{money(Number(item.unitPrice) * item.quantity)}</strong>
        </div>
      ))}

      <div className="tracking-summary">
        <div className="tracking-line">
          <span>Tạm tính</span>
          <strong>{money(Number(detail.subtotal))}</strong>
        </div>
        {Number(detail.discountAmount) > 0 && (
          <div className="tracking-line">
            <span>Giảm giá</span>
            <strong>-{money(Number(detail.discountAmount))}</strong>
          </div>
        )}
        {Number(detail.shippingFee) > 0 && (
          <div className="tracking-line">
            <span>Phí vận chuyển</span>
            <strong>{money(Number(detail.shippingFee))}</strong>
          </div>
        )}
        {Number(detail.taxAmount) > 0 && (
          <div className="tracking-line">
            <span>Thuế VAT</span>
            <strong>{money(Number(detail.taxAmount))}</strong>
          </div>
        )}
        <div className="tracking-line tracking-total">
          <span>Tổng cộng</span>
          <strong>{money(Number(detail.total))}</strong>
        </div>
      </div>

      {detail.bankTransfer && <BankTransferInstructions key={detail.code}
        amountDue={detail.bankTransfer.amountDue} reference={detail.bankTransfer.reference}
        disabledReason={detail.status === 'PLACED' && (!hold.valid || hold.expired)
          ? 'Đơn đã hết hạn giữ hàng hoặc chưa xác định được thời hạn. Liên hệ cửa hàng trước khi chuyển tiền.' : null} />}

      <h3>Giao hàng</h3>
      {detail.shipments.length === 0 ? (
        <p>Chưa có chuyến giao hàng.</p>
      ) : (
        detail.shipments.map((shipment, index) => (
          <p key={`${shipment.status}-${index}`}>
            {label(shipment.status)}
            {shipment.trackingCode ? ` · ${shipment.trackingCode}` : ''}
            {shipment.deliveredAt
              ? ` · Giao lúc ${new Date(shipment.deliveredAt).toLocaleString('vi-VN')}`
              : ''}
          </p>
        ))
      )}

      <OrderNextStep status={detail.status} paymentStatus={detail.paymentStatus} fulfillmentMethod={detail.fulfillmentMethod} holdExpired={hold.expired} />

      <div className="tracking-actions-links">
        <Link to={`/feedback/new?code=${encodeURIComponent(detail.code)}`}>
          Gửi phản hồi về đơn này
        </Link>
        {['DELIVERED', 'COMPLETED', 'RETURNED'].includes(detail.status) && (
          <Link to={`/returns/new?code=${encodeURIComponent(detail.code)}`}>
            Yêu cầu đổi trả đơn này
          </Link>
        )}
      </div>

      {['PLACED', 'CONFIRMED'].includes(detail.status) && (
        <form
          className="tracking-form tracking-challenge"
          onSubmit={(event) => void cancel(event)}
        >
          <h3>Yêu cầu hủy đơn</h3>
          <p>
            Chỉ hủy trực tiếp trước khi xuất kho hoặc bàn giao vận chuyển. Khoản đã thu sẽ chờ quy trình hoàn tiền.
          </p>
          <label htmlFor="cancelReason">Lý do hủy</label>
          <textarea
            id="cancelReason"
            required
            minLength={5}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Đang xử lý…' : 'Xác nhận yêu cầu hủy'}
          </button>
        </form>
      )}
    </section>
  );
}

export default function OrderDetailPanel(props: OrderDetailPanelProps) {
  return <OrderDetailPanelContent key={props.detail.code} {...props} />;
}
