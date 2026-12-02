import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatVnd } from '../payments/payments.api';
import { getRefund, settleRefund, type Refund } from './refunds.api';

export default function StaffRefundDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const [refund, setRefund] = useState<Refund | null>(null);
  const [status, setStatus] = useState<'SUCCESS' | 'FAILED'>('SUCCESS');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const key = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    getRefund(id).then((result) => { if (active) { setRefund(result); setError(''); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message :
        'Không thể tải khoản hoàn.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      key.current ??= crypto.randomUUID();
      const result = await settleRefund(id, { status,
        ...(status === 'SUCCESS' ? { bankReference: reference } : {}),
        evidenceNote: note }, session.csrfToken, key.current);
      setRefund(await getRefund(id)); key.current = null;
      setNotice(result.status === 'SUCCESS' ? 'Đã ghi nhận chi tiền và bút toán sổ tiền.' :
        'Đã ghi nhận giao dịch chi thất bại. Chưa ghi bút toán chi.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xác nhận hoàn tiền.');
    } finally { setBusy(false); }
  }
  return <main className="management-main">
    <Link className="management-back-link" to="/management/refunds">← Hoàn tiền</Link>
    <div className="management-title-row"><div><p className="eyebrow">Kế toán / Hoàn tiền</p>
      <h1>Khoản hoàn #{id}</h1></div></div>
    {loading && <p role="status">Đang tải khoản hoàn…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {refund && <><section className="management-section"><h2>Chứng từ hoàn</h2>
      <p>Đơn: <strong>{refund.orderCode}</strong> · Khoản đã thu: {refund.paymentId}</p>
      <p>Số tiền: <strong>{formatVnd(refund.amount)}</strong> · Trạng thái: {refund.status}</p>
      {refund.bankReference && <p>Mã chi ngân hàng: {refund.bankReference}</p>}
      {refund.failureReason && <p>Lý do chi thất bại: {refund.failureReason}</p>}
    </section>
      {refund.status === 'PENDING' && <section className="management-section">
        <h2>Đối chiếu kết quả chi</h2>
        <p>Chỉ chọn đã chi khi giao dịch ra ngân hàng đã hoàn tất và được đối chiếu thực tế.</p>
        <form className="management-form" onSubmit={(event) => void submit(event)}>
          <fieldset><legend>Kết quả</legend>
            <div className="management-radio-options">
            <label><input type="radio" name="refund-result" checked={status === 'SUCCESS'}
              onChange={() => { key.current = null; setStatus('SUCCESS'); }} /> Đã chi</label>
            <label><input type="radio" name="refund-result" checked={status === 'FAILED'}
              onChange={() => { key.current = null; setStatus('FAILED'); }} /> Chi thất bại</label>
            </div>
          </fieldset>
          {status === 'SUCCESS' && <><label htmlFor="refund-bank-reference">Mã giao dịch chi ngân hàng</label>
            <input id="refund-bank-reference" required minLength={6} maxLength={80}
              pattern="[A-Za-z0-9/_-]{6,80}" value={reference}
              onChange={(event) => { key.current = null; setReference(event.target.value); }} /></>}
          <label htmlFor="refund-evidence">Căn cứ đối chiếu kết quả</label>
          <textarea id="refund-evidence" required minLength={10} maxLength={500}
            value={note} onChange={(event) => { key.current = null; setNote(event.target.value); }} />
          <button className="primary-button" disabled={busy} type="submit">
            {busy ? 'Đang ghi nhận…' : 'Ghi nhận kết quả chi'}</button>
        </form></section>}
    </>}
  </main>;
}
