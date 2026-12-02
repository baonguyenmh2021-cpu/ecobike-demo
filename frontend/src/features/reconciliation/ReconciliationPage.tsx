import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatVnd } from '../payments/payments.api';
import { listReconciliations, reconcileTransaction, type ReconcileInput,
  type Reconciliation } from './reconciliation.api';

const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const initialInput = (): ReconcileInput => ({ sourceType: 'PAYMENT', sourceId: '',
  gateway: 'BANK_TRANSFER', periodDate: today(), externalReference: '',
  gatewayAmount: '', gatewayFee: '0' });

export default function ReconciliationPage() {
  const session = useOutletContext<AuthSession>();
  const [input, setInput] = useState<ReconcileInput>(initialInput);
  const [page, setPage] = useState(1);
  const [periodFilter, setPeriodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [data, setData] = useState<{ total: number;
    reconciliations: Reconciliation[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const request = useRef<{ fingerprint: string; key: string } | null>(null);

  const load = () => {
    setLoading(true);
    listReconciliations(page, periodFilter, statusFilter).then((result) => {
      setData(result); setError('');
    }).catch((cause) => {
      setError(cause instanceof Error ? cause.message : 'Không thể tải dữ liệu đối soát.');
    }).finally(() => setLoading(false));
  };

  useEffect(load, [page, periodFilter, statusFilter]);

  const change = <K extends keyof ReconcileInput>(key: K, value: ReconcileInput[K]) => {
    setInput((current) => ({ ...current, [key]: value }));
    request.current = null; setNotice(''); setError('');
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    const fingerprint = JSON.stringify(input);
    if (!request.current || request.current.fingerprint !== fingerprint) {
      request.current = { fingerprint, key: crypto.randomUUID() };
    }
    try {
      const result = await reconcileTransaction(input, session.csrfToken,
        request.current.key);
      setNotice(result.status === 'MATCHED'
        ? 'Giao dịch khớp sao kê theo mã, số tiền, phí và kỳ.'
        : `Đã lưu sai lệch để xử lý: ${(result.mismatchReasons ?? []).join(', ')}.`);
      request.current = null;
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận đối soát.');
    } finally { setBusy(false); }
  }

  return <main className="management-main">
    <div className="management-title-row"><div>
      <p className="eyebrow">Kế toán / Đối soát</p>
      <h1>Đối soát giao dịch</h1>
      <p>So sánh sao kê với khoản thu hoặc hoàn tiền. Sai lệch được ghi nhận, chứng từ nguồn được giữ nguyên.</p>
    </div><span className="management-count">{data?.total ?? 0} kết quả</span></div>

    <section className="management-section">
      <h2>Ghi nhận một dòng sao kê</h2>
      {error && <p role="alert" className="form-error">{error}</p>}
      {notice && <p role="status" className="form-success">{notice}</p>}
      <form className="management-form reconciliation-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="reconciliation-source-type">Loại chứng từ nguồn</label>
        <select id="reconciliation-source-type" value={input.sourceType}
          onChange={(event) => change('sourceType', event.target.value as 'PAYMENT' | 'REFUND')}>
          <option value="PAYMENT">Khoản thu</option><option value="REFUND">Khoản hoàn tiền</option>
        </select>
        <label htmlFor="reconciliation-source-id">ID chứng từ nguồn</label>
        <input id="reconciliation-source-id" inputMode="numeric" pattern="[1-9][0-9]*"
          required value={input.sourceId} onChange={(event) => change('sourceId', event.target.value)} />
        <label htmlFor="reconciliation-gateway">Kênh thanh toán</label>
        <input id="reconciliation-gateway" maxLength={50} required value={input.gateway}
          onChange={(event) => change('gateway', event.target.value)} />
        <label htmlFor="reconciliation-period">Kỳ sao kê</label>
        <input id="reconciliation-period" type="date" max={today()} required
          value={input.periodDate} onChange={(event) => change('periodDate', event.target.value)} />
        <label htmlFor="reconciliation-reference">Mã trên sao kê</label>
        <input id="reconciliation-reference" maxLength={150} required
          value={input.externalReference}
          onChange={(event) => change('externalReference', event.target.value)} />
        <label htmlFor="reconciliation-amount">Số tiền trên sao kê (VND)</label>
        <input id="reconciliation-amount" inputMode="decimal" required
          pattern="(0|[1-9][0-9]*)(\.[0-9]{1,2})?" value={input.gatewayAmount}
          onChange={(event) => change('gatewayAmount', event.target.value)} />
        <label htmlFor="reconciliation-fee">Phí cổng (VND)</label>
        <input id="reconciliation-fee" inputMode="decimal" required
          pattern="(0|[1-9][0-9]*)(\.[0-9]{1,2})?" value={input.gatewayFee}
          onChange={(event) => change('gatewayFee', event.target.value)} />
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? 'Đang đối soát…' : 'Ghi nhận kết quả'}
        </button>
      </form>
    </section>

    <section className="management-section">
      <div className="management-section-head"><div><h2>Lịch sử đối soát</h2>
        <p>Lọc theo kỳ và kết quả để xử lý các dòng sai lệch.</p></div>
        <div className="reconciliation-filters">
          <label>Kỳ <input type="date" max={today()} value={periodFilter}
            onChange={(event) => { setPage(1); setPeriodFilter(event.target.value); }} /></label>
          <label>Kết quả <select value={statusFilter}
            onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}>
            <option value="">Tất cả</option><option value="MATCHED">Khớp</option>
            <option value="MISMATCH">Sai lệch</option></select></label>
        </div>
      </div>
      {loading && <p role="status">Đang tải đối soát…</p>}
      {!loading && data?.reconciliations.length === 0 &&
        <p className="management-empty">Chưa có kết quả đối soát phù hợp.</p>}
      {!loading && data && data.reconciliations.length > 0 &&
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>Nguồn</th><th>Kỳ</th><th>Mã sao kê</th><th>Chứng từ</th>
            <th>Sao kê</th><th>Phí</th><th>Kết quả</th></tr></thead>
          <tbody>{data.reconciliations.map((row) => <tr key={row.id}>
            <td data-label="Nguồn">{row.sourceType === 'PAYMENT' ? 'Thu' : 'Hoàn'} #{row.sourceId}</td>
            <td data-label="Kỳ">{String(row.periodDate).slice(0, 10)}</td>
            <td data-label="Mã sao kê">{row.externalReference}</td>
            <td data-label="Chứng từ">{formatVnd(row.expectedAmount)}</td>
            <td data-label="Sao kê">{formatVnd(row.gatewayAmount)}</td>
            <td data-label="Phí">{formatVnd(row.gatewayFee)}</td>
            <td data-label="Kết quả"><span className={`reconciliation-status ${row.status.toLowerCase()}`}>
              {row.status === 'MATCHED' ? 'Khớp' : 'Sai lệch'}</span></td>
          </tr>)}</tbody></table></div>}
      {data && data.total > 20 && <nav className="management-pagination" aria-label="Phân trang đối soát">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </main>;
}
