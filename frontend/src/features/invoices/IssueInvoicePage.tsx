import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { issueInvoice } from './invoices.api';

export default function IssueInvoicePage() {
  const session = useOutletContext<AuthSession>();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [orderId, setOrderId] = useState(params.get('orderId') ?? '');
  const [invoiceType, setInvoiceType] = useState<'ORIGINAL' | 'ADJUSTMENT'>(
    params.get('invoiceType') === 'ADJUSTMENT' ? 'ADJUSTMENT' : 'ORIGINAL',
  );
  const [returnRequestId, setReturnRequestId] = useState(params.get('returnRequestId') ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      key.current ??= crypto.randomUUID();
      const result = await issueInvoice({ orderId, invoiceType,
        ...(invoiceType === 'ADJUSTMENT' ? { returnRequestId } : {}) },
      session.csrfToken, key.current);
      navigate(`/management/invoices/${result.invoice.id}`, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể phát hành chứng từ.');
    } finally { setBusy(false); }
  }
  return <main className="management-main">
    <Link className="management-back-link" to="/management/orders">← Đơn online</Link>
    <div className="management-title-row"><div><p className="eyebrow">Bán hàng / Chứng từ</p>
      <h1>Phát hành chứng từ nội bộ</h1></div></div>
    <section className="management-section">
      <p>Chứng từ gốc chỉ lập sau bàn giao/hoàn tất và thu đủ tiền. Điều chỉnh cần yêu cầu đổi trả đã hoàn tất; chứng từ gốc vẫn được giữ nguyên. Đây không phải hóa đơn điện tử pháp lý.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <form className="management-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="invoice-order-id">ID đơn hàng</label>
        <input id="invoice-order-id" required pattern="[1-9][0-9]*" value={orderId}
          onChange={(event) => { key.current = null; setOrderId(event.target.value); }} />
        <label htmlFor="invoice-type">Loại chứng từ</label>
        <select id="invoice-type" value={invoiceType} onChange={(event) => {
          key.current = null; setInvoiceType(event.target.value as 'ORIGINAL' | 'ADJUSTMENT');
        }}>
          <option value="ORIGINAL">Chứng từ gốc</option>
          <option value="ADJUSTMENT">Điều chỉnh đổi trả</option>
        </select>
        {invoiceType === 'ADJUSTMENT' && <><label htmlFor="invoice-return-id">ID yêu cầu đổi trả</label>
          <input id="invoice-return-id" required pattern="[1-9][0-9]*"
            value={returnRequestId} onChange={(event) => {
              key.current = null; setReturnRequestId(event.target.value);
            }} /></>}
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? 'Đang phát hành…' : 'Phát hành chứng từ'}</button>
      </form></section>
  </main>;
}
