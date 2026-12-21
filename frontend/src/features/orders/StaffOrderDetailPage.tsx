import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { money } from '../products/products.api';
import { confirmStaffOrder, getStaffOrder, type StaffOrderDetail } from './staff-orders.api';
import { ApiRequestError } from '../../services/http-client';
import { useOptionalSession } from '../auth/session-context';
import OrderHoldStatus, { useOrderHold } from './OrderHoldStatus';
import OrderNextStep from './OrderNextStep';

const labels: Record<string, string> = {
  PLACED: 'Mới đặt', CONFIRMED: 'Đã xác nhận', CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền', UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán', DELIVERY: 'Giao hàng', PICKUP: 'Nhận tại cửa hàng',
  HELD: 'Đang giữ', RELEASED: 'Đã trả giữ', ISSUED: 'Đã xuất kho',
  PICKED: 'Đã soạn hàng', HANDED_OVER: 'Đã bàn giao', DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất', RETURNED: 'Đã trả hàng', PARTIALLY_PAID: 'Thanh toán một phần',
  REFUNDED: 'Đã hoàn tiền', FAILED: 'Không thành công',
};
const label = (value: string | null) => value ? labels[value] ?? value : 'Chưa giữ';

function StaffOrderDetailContent({ id }: { id: string }) {
  const session = useOutletContext<AuthSession>();
  const handleAuthError = useOptionalSession()?.handleAuthError;
  const [detail, setDetail] = useState<StaffOrderDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const active = useRef(true);
  const busyRef = useRef(false);
  const readGeneration = useRef(0);
  const reading = useRef(false);
  const hold = useOrderHold(detail?.holdExpiresAt ?? null, detail?.status ?? '');
  const load = useCallback(async () => {
    const generation = ++readGeneration.current;
    reading.current = true;
    setLoading(true);
    setError('');
    try {
      const result = await getStaffOrder(id);
      if (!active.current || generation !== readGeneration.current) return false;
      setDetail(result);
      return true;
    } catch (cause) {
      if (!active.current || generation !== readGeneration.current) return false;
      if (!handleAuthError?.(cause)) {
        setError(cause instanceof Error ? cause.message : 'Không thể tải đơn.');
      }
      return false;
    } finally {
      if (active.current && generation === readGeneration.current) {
        reading.current = false;
        setLoading(false);
      }
    }
  }, [id, handleAuthError]);
  useEffect(() => {
    active.current = true;
    void load();
    const recheck = () => {
      if (!reading.current && !busyRef.current && document.visibilityState !== 'hidden') void load();
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      active.current = false;
      readGeneration.current++;
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [load]);
  async function confirm() {
    if (busyRef.current || reading.current || hold.expired || !hold.valid || detail?.status !== 'PLACED') return;
    busyRef.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await confirmStaffOrder(id, session.csrfToken);
      if (!active.current) return;
      if (result.status === 'CONFIRMED') {
        setDetail((previous) => previous ? { ...previous, status: 'CONFIRMED' } : previous);
        setNotice('Đơn đã được xác nhận. Hàng đang giữ không tăng thêm.');
      }
      await load();
    } catch (cause) {
      if (!active.current || handleAuthError?.(cause)) return;
      if (cause instanceof ApiRequestError && cause.status === 409) {
        await load(); // Read again; never retry a business mutation or guess the cause of 409.
        if (!active.current) return;
      }
      setError(cause instanceof Error ? cause.message : 'Không thể xác nhận đơn.');
    } finally {
      busyRef.current = false;
      if (active.current) setBusy(false);
    }
  }
  return <main className="management-main">
    <Link className="management-back-link" to="/management/orders">← Danh sách đơn</Link>
    <div className="management-title-row"><div><p className="eyebrow">Bán hàng / Đơn online</p>
      <h1>{detail?.code ?? 'Chi tiết đơn'}</h1></div></div>
    <div className="order-screen-actions"><button type="button" className="secondary-button-inline" disabled={busy || loading} onClick={() => void load()}>Tải lại thông tin đơn</button></div>
    {loading && <p role={notice ? undefined : 'status'}>Đang tải thông tin đơn…</p>}
    {error && <div role="alert" className="form-error"><p>{error}</p><p>Tải lại thông tin và kiểm tra trạng thái trước khi tiếp tục.</p></div>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {detail && <><OrderHoldStatus expiresAt={detail.holdExpiresAt} status={detail.status} />
      <section className="management-section"><h2>Thông tin đơn</h2>
      <p>Trạng thái: <strong>{label(detail.status)}</strong> · Thanh toán: {label(detail.paymentStatus)}</p>
      <p>Người nhận: {detail.receiverName} · {detail.receiverPhone ?? 'Chưa có số điện thoại'}</p>
      <p>Nhận hàng: {label(detail.fulfillmentMethod)} · {detail.shippingAddress ?? 'Tại cửa hàng'}</p>
      <p>Tổng: <strong>{money(detail.total)}</strong></p>
      <p>Giữ hàng đến: {detail.holdExpiresAt
        ? new Date(detail.holdExpiresAt).toLocaleString('vi-VN') : 'Không có'}</p></section>
      <OrderNextStep status={detail.status} paymentStatus={detail.paymentStatus} fulfillmentMethod={detail.fulfillmentMethod} holdExpired={hold.expired} />
      <section className="management-section"><h2>Sản phẩm và giữ hàng</h2>
        {detail.items.map((item) => <p key={item.id}>{item.name} × {item.quantity}
          {' '}· {item.sku} · {hold.expired && item.reservationStatus === 'HELD' ? 'Giữ hàng đã hết hạn' : label(item.reservationStatus)}</p>)}</section>
      {detail.status === 'PLACED' && <section className="management-section">
        <h2>Xác nhận</h2><p>Hệ thống kiểm tra quyền, tiền, thông tin nhận và toàn bộ giữ hàng ngay lúc xác nhận.</p>
        <p>Đơn chọn chuyển khoản cần đối soát đủ tiền trước khi xác nhận.</p>
        <button className="primary-button" disabled={busy || loading || Boolean(error) || hold.expired || !hold.valid} onClick={() => void confirm()}>
          {busy ? 'Đang kiểm tra…' : 'Xác nhận đơn'}</button>
      </section>}
      {detail.status === 'CONFIRMED' && <p>Đã xác nhận. Nhân viên kho tiếp tục chuẩn bị, gán số khung nếu là xe và xuất hàng.</p>}
      {session.permissions.includes('UC22') && detail.paymentStatus === 'PAID' &&
        ['HANDED_OVER','DELIVERED','COMPLETED'].includes(detail.status) &&
        <p><Link to={`/management/invoices/new?orderId=${id}`}>Phát hành chứng từ nội bộ</Link></p>}
    </>}
  </main>;
}

export default function StaffOrderDetailPage() {
  const { id = '' } = useParams();
  return <StaffOrderDetailContent key={id} id={id} />;
}
