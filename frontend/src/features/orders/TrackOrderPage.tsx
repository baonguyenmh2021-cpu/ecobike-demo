import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { money } from '../products/products.api';
import StoreHeader from '../products/StoreHeader';
import { cancelOrder, getTracking, requestTrackingCode, verifyTrackingCode,
  type TrackingDetail } from './tracking.api';
import './tracking.css';

const labels: Record<string, string> = {
  PLACED: 'Đã đặt', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao', DELIVERED: 'Đã giao', COMPLETED: 'Hoàn tất',
  CANCELED: 'Đã hủy', CANCEL_REQUESTED: 'Chờ hoàn tiền để hủy',
  UNPAID: 'Chưa thanh toán', PAID: 'Đã thanh toán',
  PARTIALLY_PAID: 'Thanh toán một phần', PICKUP: 'Nhận tại cửa hàng',
  DELIVERY: 'Giao hàng', PENDING: 'Đang chờ', FAILED: 'Không thành công',
};
const label = (value: string) => labels[value] ?? value;

export default function TrackOrderPage() {
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get('code') ?? '');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [challenge, setChallenge] = useState(false);
  const [detail, setDetail] = useState<TrackingDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice(''); setDetail(null);
    try {
      const result = await getTracking(code.trim());
      setDetail(result); setChallenge(false);
    } catch (cause) {
      if (!(cause instanceof ApiRequestError) || cause.status !== 403) {
        setError(cause instanceof Error ? cause.message : 'Không thể tra cứu đơn.');
        return;
      }
      if (!email.trim()) {
        setError('Nhập email gắn với đơn để nhận mã xác minh, hoặc đăng nhập đúng tài khoản.');
        return;
      }
      try {
        await requestTrackingCode(code.trim(), email.trim());
        setChallenge(true);
        setNotice('Nếu mã đơn và email khớp, mã xác minh đã được gửi.');
      } catch (sendError) {
        setError(sendError instanceof Error ? sendError.message : 'Không thể gửi mã.');
      }
    } finally { setBusy(false); }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await verifyTrackingCode(code.trim(), email.trim(), otp);
      const result = await getTracking(code.trim());
      setDetail(result); setChallenge(false); setNotice('Email đã được xác minh cho đơn này.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xác minh.');
    } finally { setBusy(false); }
  }

  async function cancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await cancelOrder(detail.code, reason.trim(), detail.cancellationToken);
      setDetail(await getTracking(detail.code));
      setNotice(result.refundStatus === 'PENDING'
        ? 'Yêu cầu hủy đã ghi nhận. Khoản đã thu chờ hoàn tiền riêng; đơn chưa hủy hoàn tất.'
        : 'Đơn đã hủy và hàng giữ đã được giải phóng.');
      setReason('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể yêu cầu hủy đơn.');
    } finally { setBusy(false); }
  }

  return <div className="store-page"><StoreHeader /><main className="store-main tracking-main">
    <Link className="back-link" to="/">← Về cửa hàng</Link>
    <p className="eyebrow">Cửa hàng / Đơn hàng</p><h1>Tra cứu đơn hàng</h1>
    <p>Đăng nhập đúng tài khoản sở hữu đơn, hoặc dùng mã đơn và email đã cung cấp khi đặt hàng.</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    <form className="tracking-form" onSubmit={(event) => void lookup(event)}>
      <label htmlFor="trackingCode">Mã đơn hàng</label>
      <input id="trackingCode" required maxLength={60} value={code}
        onChange={(event) => { setCode(event.target.value); setDetail(null); setChallenge(false); }} />
      <label htmlFor="trackingEmail">Email gắn với đơn (khách mua nhanh)</label>
      <input id="trackingEmail" type="email" maxLength={254} value={email}
        onChange={(event) => { setEmail(event.target.value); setDetail(null); setChallenge(false); }} />
      <button type="submit" className="primary-button" disabled={busy}>
        {busy ? 'Đang tra cứu…' : 'Tra cứu'}</button>
    </form>
    {challenge && !detail && <form className="tracking-form tracking-challenge"
      onSubmit={(event) => void verify(event)}>
      <h2>Xác minh email cho đơn này</h2>
      <label htmlFor="trackingOtp">Mã xác minh 6 chữ số</label>
      <input id="trackingOtp" required inputMode="numeric" pattern="[0-9]{6}"
        maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value)} />
      <button type="submit" className="primary-button" disabled={busy}>
        {busy ? 'Đang xác minh…' : 'Xác minh và xem đơn'}</button>
    </form>}
    {detail && <section className="tracking-detail" aria-labelledby="tracking-title">
      <div className="tracking-head"><div><p className="eyebrow">{detail.code}</p>
        <h2 id="tracking-title">Thông tin đơn hàng</h2></div>
        <p>Đặt lúc {new Date(detail.placedAt).toLocaleString('vi-VN')}</p></div>
      <div className="tracking-statuses"><div><span>Xử lý đơn</span><strong>{label(detail.status)}</strong></div>
        <div><span>Thanh toán</span><strong>{label(detail.paymentStatus)}</strong></div>
        <div><span>Nhận hàng</span><strong>{label(detail.fulfillmentMethod)}</strong></div></div>
      <h3>Sản phẩm</h3>
      {detail.items.map((item) => <div className="tracking-line" key={item.sku}>
        <span>{item.name} × {item.quantity}<small>{item.sku}</small></span>
        <strong>{money(Number(item.unitPrice) * item.quantity)}</strong></div>)}
      <div className="tracking-line tracking-total"><span>Tổng cộng</span>
        <strong>{money(Number(detail.total))}</strong></div>
      <h3>Giao hàng</h3>
      {detail.shipments.length === 0 ? <p>Chưa có chuyến giao hàng.</p> :
        detail.shipments.map((shipment, index) => <p key={index}>
          {label(shipment.status)}{shipment.trackingCode ? ` · ${shipment.trackingCode}` : ''}</p>)}
      {detail.holdExpiresAt && detail.status === 'PLACED' &&
        <p>Giữ hàng đến {new Date(detail.holdExpiresAt).toLocaleString('vi-VN')}.</p>}
      <p><Link to={`/feedback/new?code=${encodeURIComponent(detail.code)}`}>
        Gửi phản hồi về đơn này</Link></p>
      {['DELIVERED', 'COMPLETED', 'RETURNED'].includes(detail.status) &&
        <p><Link to={`/returns/new?code=${encodeURIComponent(detail.code)}`}>
          Yêu cầu đổi trả đơn này (UC15)</Link></p>}
      {['PLACED', 'CONFIRMED'].includes(detail.status) &&
        <form className="tracking-form tracking-challenge" onSubmit={(event) => void cancel(event)}>
          <h3>Yêu cầu hủy đơn</h3>
          <p>Chỉ hủy trực tiếp trước khi xuất kho hoặc bàn giao vận chuyển. Khoản đã thu sẽ chờ quy trình hoàn tiền.</p>
          <label htmlFor="cancelReason">Lý do hủy</label>
          <textarea id="cancelReason" required minLength={5} maxLength={500}
            value={reason} onChange={(event) => setReason(event.target.value)} />
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Đang xử lý…' : 'Xác nhận yêu cầu hủy'}</button>
        </form>}
    </section>}
  </main></div>;
}
