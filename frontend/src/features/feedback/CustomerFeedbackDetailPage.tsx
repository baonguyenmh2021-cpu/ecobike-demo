import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { requestJson } from '../../services/http-client';
import StoreHeader from '../products/StoreHeader';
import '../orders/tracking.css';

interface FeedbackHistory {
  code: string; orderCode: string; type: string; status: string;
  createdAt: string; dueAt: string; resolvedAt: string | null;
  messages: Array<{ text: string; at: string }>;
}
const labels: Record<string, string> = {
  OPEN: 'Mới tiếp nhận', IN_PROGRESS: 'Đang xử lý', RESOLVED: 'Đã giải quyết',
};

export default function CustomerFeedbackDetailPage() {
  const { id = '' } = useParams();
  const [detail, setDetail] = useState<FeedbackHistory | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    requestJson<FeedbackHistory>(`/feedback/${encodeURIComponent(id)}`)
      .then((result) => { if (active) setDetail(result); })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải phản hồi.');
      });
    return () => { active = false; };
  }, [id]);
  return <div className="store-page"><StoreHeader /><main className="store-main tracking-main">
    <p className="eyebrow">Hỗ trợ / Phản hồi</p><h1>{detail?.code ?? 'Lịch sử phản hồi'}</h1>
    {error && <p role="alert" className="form-error">{error} <Link to="/track-order">Tra cứu đơn</Link></p>}
    {!detail && !error && <p role="status">Đang tải phản hồi…</p>}
    {detail && <section className="tracking-detail">
      <p>Đơn <Link to={`/track-order?code=${encodeURIComponent(detail.orderCode)}`}>
        {detail.orderCode}</Link></p>
      <p>Trạng thái: <strong>{labels[detail.status] ?? detail.status}</strong></p>
      <p>Hạn xử lý: {new Date(detail.dueAt).toLocaleString('vi-VN')}</p>
      <h2>Lịch sử trao đổi</h2>{detail.messages.map((item, index) =>
        <div className="tracking-line" key={`${item.at}-${index}`}>
          <span>{item.text}</span><small>{new Date(item.at).toLocaleString('vi-VN')}</small>
        </div>)}
    </section>}
  </main></div>;
}
