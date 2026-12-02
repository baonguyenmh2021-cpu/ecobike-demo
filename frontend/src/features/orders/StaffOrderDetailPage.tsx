import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { money } from '../products/products.api';
import { confirmStaffOrder, getStaffOrder, type StaffOrderDetail } from './staff-orders.api';

const labels: Record<string, string> = {
  PLACED: 'Mới đặt', CONFIRMED: 'Đã xác nhận', CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền', UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán', DELIVERY: 'Giao hàng', PICKUP: 'Nhận tại cửa hàng',
  HELD: 'Đang giữ', RELEASED: 'Đã trả giữ', ISSUED: 'Đã xuất kho',
};
const label = (value: string | null) => value ? labels[value] ?? value : 'Chưa giữ';

export default function StaffOrderDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const [detail, setDetail] = useState<StaffOrderDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    getStaffOrder(id).then((value) => { if (active) setDetail(value); })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải đơn.');
      });
    return () => { active = false; };
  }, [id]);
  async function confirm() {
    setBusy(true); setError(''); setNotice('');
    try {
      await confirmStaffOrder(id, session.csrfToken);
      setDetail(await getStaffOrder(id));
      setNotice('Đơn đã được xác nhận. Hàng đang giữ không tăng thêm.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xác nhận đơn.');
    } finally { setBusy(false); }
  }
  return <main className="management-main">
    <Link className="management-back-link" to="/management/orders">← Danh sách đơn</Link>
    <div className="management-title-row"><div><p className="eyebrow">Bán hàng / Đơn online</p>
      <h1>{detail?.code ?? 'Chi tiết đơn'}</h1></div></div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {detail && <><section className="management-section"><h2>Thông tin đơn</h2>
      <p>Trạng thái: <strong>{label(detail.status)}</strong> · Thanh toán: {label(detail.paymentStatus)}</p>
      <p>Người nhận: {detail.receiverName} · {detail.receiverPhone ?? 'Chưa có số điện thoại'}</p>
      <p>Nhận hàng: {label(detail.fulfillmentMethod)} · {detail.shippingAddress ?? 'Tại cửa hàng'}</p>
      <p>Tổng: <strong>{money(Number(detail.total))}</strong></p>
      <p>Giữ hàng đến: {detail.holdExpiresAt
        ? new Date(detail.holdExpiresAt).toLocaleString('vi-VN') : 'Không có'}</p></section>
      <section className="management-section"><h2>Sản phẩm và giữ hàng</h2>
        {detail.items.map((item) => <p key={item.id}>{item.name} × {item.quantity}
          {' '}· {item.sku} · {label(item.reservationStatus)}</p>)}</section>
      {detail.status === 'PLACED' && <section className="management-section">
        <h2>Xác nhận</h2><p>Hệ thống kiểm tra quyền, tiền, thông tin nhận và toàn bộ giữ hàng ngay lúc xác nhận.</p>
        <button className="primary-button" disabled={busy} onClick={() => void confirm()}>
          {busy ? 'Đang kiểm tra…' : 'Xác nhận đơn'}</button>
      </section>}
      {detail.status === 'CONFIRMED' && <p>Đã xác nhận. Gán số khung và xuất kho tiếp tục tại UC28/32.</p>}
      {session.permissions.includes('UC22') && detail.paymentStatus === 'PAID' &&
        ['HANDED_OVER','DELIVERED','COMPLETED'].includes(detail.status) &&
        <p><Link to={`/management/invoices/new?orderId=${id}`}>Phát hành chứng từ nội bộ</Link></p>}
    </>}
  </main>;
}
