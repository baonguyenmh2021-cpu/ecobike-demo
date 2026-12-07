import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { createRefund } from './refunds.api';

export default function NewRefundPage() {
  const session = useOutletContext<AuthSession>();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [paymentId, setPaymentId] = useState(params.get('paymentId') ?? '');
  const [amount, setAmount] = useState(params.get('amount') ?? '');
  const [returnRequestId, setReturnRequestId] = useState(params.get('returnRequestId') ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      key.current ??= crypto.randomUUID();
      const result = await createRefund({ paymentId, amount,
        ...(returnRequestId ? { returnRequestId } : {}), reason },
      session.csrfToken, key.current);
      navigate(`/management/refunds/${result.refundId}`, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tạo khoản hoàn.');
    } finally { setBusy(false); }
  }
  const resetKey = () => { key.current = null; };
  return <main className="management-main">
    <Link className="management-back-link" to="/management/refunds">← Hoàn tiền</Link>
    <div className="management-title-row"><div><p className="eyebrow">Kế toán / Hoàn tiền</p>
      <h1>Tạo yêu cầu hoàn</h1></div></div>
    <section className="management-section"><p>Chỉ tạo từ đơn đang yêu cầu hủy hoặc đổi trả đã hoàn tất kiểm tra chất lượng. Yêu cầu mới ở trạng thái chờ, chưa ghi chi tiền.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <form className="management-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="refund-payment-id">ID khoản đã thu</label>
        <input id="refund-payment-id" required pattern="[1-9][0-9]*" value={paymentId}
          onChange={(event) => { resetKey(); setPaymentId(event.target.value); }} />
        <label htmlFor="refund-amount">Số tiền hoàn (VND)</label>
        <input id="refund-amount" required inputMode="numeric" pattern="[1-9][0-9]{0,15}"
          value={amount} onChange={(event) => { resetKey(); setAmount(event.target.value); }} />
        <label htmlFor="refund-return-id">ID đổi trả đã hoàn tất (nếu có)</label>
        <input id="refund-return-id" pattern="[1-9][0-9]*" value={returnRequestId}
          onChange={(event) => { resetKey(); setReturnRequestId(event.target.value); }} />
        <label htmlFor="refund-reason">Lý do và căn cứ hoàn</label>
        <textarea id="refund-reason" required minLength={10} maxLength={500} value={reason}
          onChange={(event) => { resetKey(); setReason(event.target.value); }} />
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? 'Đang tạo…' : 'Tạo khoản chờ hoàn'}</button>
      </form></section>
  </main>;
}
