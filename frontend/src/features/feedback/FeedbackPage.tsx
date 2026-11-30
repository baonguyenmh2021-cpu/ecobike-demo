import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestJson } from '../../services/http-client';
import StoreHeader from '../products/StoreHeader';
import { getTracking, type TrackingDetail } from '../orders/tracking.api';
import '../orders/tracking.css';

export default function FeedbackPage() {
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const [detail, setDetail] = useState<TrackingDetail | null>(null);
  const [type, setType] = useState<'FEEDBACK' | 'COMPLAINT'>('FEEDBACK');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ code: string; dueAt: string } | null>(null);
  useEffect(() => {
    if (!code) { setLoading(false); return; }
    let active = true;
    getTracking(code).then((value) => { if (active) setDetail(value); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Không thể xác minh đơn.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [code]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError('');
    try {
      const response = await requestJson<{ code: string; dueAt: string }>(
        '/feedback', { method: 'POST', headers: { 'X-CSRF-Token': detail.feedbackToken },
          body: JSON.stringify({ orderCode: code, type, content: content.trim() }) });
      setResult(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể gửi phản hồi.');
    } finally { setBusy(false); }
  }
  return <div className="store-page"><StoreHeader /><main className="store-main tracking-main">
    <Link className="back-link" to={`/track-order?code=${encodeURIComponent(code)}`}>
      ← Quay lại đơn hàng</Link>
    <p className="eyebrow">Hỗ trợ / Đơn hàng</p><h1>Gửi phản hồi</h1>
    <p>Phản hồi được gắn với đơn đã xác minh. EcoBike lưu lịch sử và thời hạn xử lý.</p>
    {loading && <p role="status">Đang kiểm tra quyền truy cập đơn…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {!loading && !detail && <p>Hãy <Link to={`/track-order?code=${encodeURIComponent(code)}`}>
      tra cứu và xác minh đơn</Link> trước khi gửi phản hồi.</p>}
    {result && <div role="status" className="form-success">
      Đã tiếp nhận phản hồi {result.code}. Hạn xử lý dự kiến: {new Date(result.dueAt).toLocaleString('vi-VN')}.
      {' '}<Link to={`/feedback/${result.code.slice(2)}`}>Xem lịch sử xử lý</Link>.
    </div>}
    {detail && !result && <form className="tracking-form" onSubmit={(event) => void submit(event)}>
      <p>Đơn <strong>{detail.code}</strong></p>
      <label htmlFor="feedbackType">Loại phản hồi</label>
      <select id="feedbackType" value={type}
        onChange={(event) => setType(event.target.value as 'FEEDBACK' | 'COMPLAINT')}>
        <option value="FEEDBACK">Phản hồi</option><option value="COMPLAINT">Khiếu nại</option>
      </select>
      <label htmlFor="feedbackContent">Nội dung</label>
      <textarea id="feedbackContent" required minLength={10} maxLength={4000}
        value={content} onChange={(event) => setContent(event.target.value)} />
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? 'Đang gửi…' : 'Gửi phản hồi'}</button>
    </form>}
  </main></div>;
}
