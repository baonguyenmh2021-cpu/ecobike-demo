import { useEffect, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { assignFeedback, getFeedback, listAssignees, replyFeedback, resolveFeedback,
  type FeedbackDetail } from './staff-feedback.api';

export default function StaffFeedbackDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const [detail, setDetail] = useState<FeedbackDetail | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [employees, setEmployees] = useState<Array<{ id: string; code: string;
    username: string; department: string | null }>>([]);
  const [message, setMessage] = useState('');
  const [outcome, setOutcome] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    getFeedback(id).then((value) => { if (active) {
      setDetail(value); setEmployeeId(value.handledBy ?? '');
    } }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải phiếu.');
    });
    return () => { active = false; };
  }, [id]);
  useEffect(() => {
    let active = true;
    listAssignees().then((value) => { if (active) setEmployees(value.employees); })
      .catch(() => { if (active) setEmployees([]); });
    return () => { active = false; };
  }, []);
  async function act(event: FormEvent<HTMLFormElement>, action: 'assign' | 'reply' | 'resolve') {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      if (action === 'assign') await assignFeedback(id, employeeId, session.csrfToken);
      else if (action === 'reply') await replyFeedback(id, message.trim(), session.csrfToken);
      else await resolveFeedback(id, outcome.trim(), session.csrfToken);
      setDetail(await getFeedback(id));
      setMessage(''); setOutcome(''); setNotice('Đã lưu thao tác và cập nhật lịch sử.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật phiếu.');
    } finally { setBusy(false); }
  }
  return <main className="management-main">
    <Link className="management-back-link" to="/management/feedback">← Danh sách phản hồi</Link>
    <div className="management-title-row"><div><p className="eyebrow">Hỗ trợ / Phiếu</p>
      <h1>{detail?.code ?? 'Phản hồi'}</h1></div></div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {detail && <>
      <section className="management-section"><h2>Thông tin phiếu</h2>
        <p>Đơn {detail.orderCode ?? '—'} · {detail.status} · Hạn {new Date(detail.dueAt).toLocaleString('vi-VN')}</p>
        <p>{detail.content}</p></section>
      <section className="management-section"><h2>Lịch sử trao đổi</h2>
        {detail.messages.map((item) => <div className="feedback-message" key={item.id}>
          <p>{item.text}</p><small>{new Date(item.at).toLocaleString('vi-VN')}</small></div>)}</section>
      {detail.status !== 'RESOLVED' && <section className="management-section"><h2>Xử lý phiếu</h2>
        <form className="management-form" onSubmit={(event) => void act(event, 'assign')}>
          <label htmlFor="feedbackEmployee">Nhân viên xử lý</label>
          <select id="feedbackEmployee" required value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}>
            <option value="">Chọn nhân viên</option>{employees.map((employee) =>
              <option key={employee.id} value={employee.id}>
                {employee.code} · {employee.username} · {employee.department ?? 'Nhân viên'}
              </option>)}
          </select>
          <button className="primary-button" disabled={busy}>Phân công</button></form>
        <form className="management-form" onSubmit={(event) => void act(event, 'reply')}>
          <label htmlFor="feedbackReply">Phản hồi khách</label>
          <textarea id="feedbackReply" minLength={10} maxLength={4000} required
            value={message} onChange={(event) => setMessage(event.target.value)} />
          <button className="primary-button" disabled={busy || !detail.handledBy}>Gửi phản hồi</button></form>
        <form className="management-form" onSubmit={(event) => void act(event, 'resolve')}>
          <label htmlFor="feedbackOutcome">Kết quả xử lý</label>
          <textarea id="feedbackOutcome" minLength={10} maxLength={4000} required
            value={outcome} onChange={(event) => setOutcome(event.target.value)} />
          <button className="primary-button" disabled={busy || detail.messages.length < 2}>
            Đóng phiếu với kết quả</button></form>
      </section>}
    </>}
  </main>;
}
