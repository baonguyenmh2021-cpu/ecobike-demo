import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { confirmBankTransfer, formatVnd, getBankOrder,
  type BankOrderDetail } from './payments.api';

export default function StaffPaymentDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const [detail, setDetail] = useState<BankOrderDetail | null>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const key = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    getBankOrder(id).then((result) => {
      if (active) { setDetail(result); setAmount(result.remaining.replace(/\.00$/, '')); setError(''); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải thanh toán.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      key.current ??= crypto.randomUUID();
      const result = await confirmBankTransfer(id, { amount, bankReference: reference,
        evidenceNote: note }, session.csrfToken, key.current);
      const refreshed = await getBankOrder(id);
      setDetail(refreshed); setAmount(refreshed.remaining.replace(/\.00$/, ''));
      setReference(''); setNote(''); key.current = null;
      setNotice(result.changed ? 'Đã ghi nhận khoản chuyển và bút toán sổ tiền.' :
        'Khoản chuyển đã được ghi nhận trước đó.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xác nhận khoản chuyển.');
    } finally { setBusy(false); }
  }
  const canConfirm = detail && Number(detail.remaining) > 0 &&
    ['PLACED','CONFIRMED','PICKED','HANDED_OVER','DELIVERED','COMPLETED'].includes(detail.status) &&
    (detail.status !== 'PLACED' || (detail.holdExpiresAt &&
      new Date(detail.holdExpiresAt) > new Date()));
  return <main className="management-main">
    <Link className="management-back-link" to="/management/payments">← Đơn chờ đối chiếu</Link>
    <div className="management-title-row"><div><p className="eyebrow">Kế toán / Chuyển khoản</p>
      <h1>{detail?.code ?? 'Chi tiết thanh toán'}</h1></div></div>
    {loading && <p role="status">Đang tải thanh toán…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {detail && <><section className="management-section"><h2>Khoản phải thu</h2>
      <p>Người nhận: {detail.receiverName} · Đơn: {detail.status}</p>
      <p>Tổng đơn: <strong>{formatVnd(detail.total)}</strong> · Đã ghi nhận: <strong>{formatVnd(detail.paid)}</strong></p>
      <p>Còn phải thu: <strong>{formatVnd(detail.remaining)}</strong></p>
      {detail.status === 'PLACED' && detail.holdExpiresAt &&
        <p>Giữ hàng đến {new Date(detail.holdExpiresAt).toLocaleString('vi-VN')}.</p>}</section>
      {canConfirm && <section className="management-section"><h2>Xác nhận chuyển khoản</h2>
        <p>Đối chiếu sao kê thật trước khi ghi nhận. Không nhập số tài khoản đầy đủ vào ghi chú.</p>
        <form className="management-form" onSubmit={(event) => void confirm(event)}>
          <label htmlFor="payment-amount">Số tiền thực nhận (VND)</label>
          <input id="payment-amount" inputMode="numeric" required pattern="[1-9][0-9]{0,15}"
            value={amount} onChange={(event) => { key.current = null; setAmount(event.target.value); }} />
          <label htmlFor="bank-reference">Mã giao dịch ngân hàng</label>
          <input id="bank-reference" required minLength={6} maxLength={80}
            pattern="[A-Za-z0-9/_-]{6,80}" value={reference}
            onChange={(event) => { key.current = null; setReference(event.target.value); }} />
          <label htmlFor="evidence-note">Căn cứ đối chiếu</label>
          <textarea id="evidence-note" required minLength={10} maxLength={500}
            value={note} onChange={(event) => { key.current = null; setNote(event.target.value); }} />
          <button className="primary-button" disabled={busy} type="submit">
            {busy ? 'Đang ghi nhận…' : 'Xác nhận đã thu'}</button>
        </form></section>}
      {!canConfirm && Number(detail.remaining) > 0 &&
        <p role="status">Đơn hoặc thời gian giữ hàng không còn hợp lệ để ghi nhận tiền.</p>}
      <section className="management-section"><h2>Khoản đã ghi nhận</h2>
        {!detail.payments.length && <p>Chưa có khoản chuyển nào được xác nhận.</p>}
        {detail.payments.map((payment) => <p key={payment.id}>
          {formatVnd(payment.amount)} · {payment.bankReference} · {new Date(payment.paidAt).toLocaleString('vi-VN')}
          {session.permissions.includes('UC42') && detail.status === 'CANCEL_REQUESTED' &&
            <> · <Link to={`/management/refunds/new?paymentId=${payment.id}`}>Tạo yêu cầu hoàn</Link></>}
        </p>)}</section>
      {detail.paymentStatus === 'PAID' && session.permissions.includes('UC20') &&
        <p><Link to={`/management/orders/${id}`}>Tiếp tục xác nhận đơn hàng</Link></p>}
    </>}
  </main>;
}
