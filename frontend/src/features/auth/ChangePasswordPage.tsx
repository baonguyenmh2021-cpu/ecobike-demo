import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { changePassword, getSession, type AuthSession } from './auth.api';
import { ApiRequestError } from '../../services/http-client';

export default function ChangePasswordPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getSession().then((value) => { if (active) setSession(value); })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ApiRequestError && cause.status === 401) {
          navigate('/login', { replace: true });
        } else {
          setError(cause instanceof Error ? cause.message : 'Không thể tải phiên.');
        }
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigate]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(session.csrfToken, currentPassword, newPassword, confirmPassword);
      navigate('/login?changed=1', { replace: true });
    } catch (cause) {
      const requestId = cause instanceof ApiRequestError ? cause.requestId : undefined;
      setError(`${cause instanceof Error ? cause.message : 'Không thể đổi mật khẩu.'}${requestId ? ` Mã yêu cầu: ${requestId}` : ''}`);
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="eyebrow">Bảo mật tài khoản</p>
      <h1>Đổi mật khẩu.</h1>
      <p>Chọn mật khẩu mới để giữ an toàn cho tài khoản của bạn.</p>
    </section>
    <section className="auth-panel" aria-labelledby="change-title">
      <div className="auth-form-wrap">
        <p className="eyebrow">Tài khoản EcoBike</p>
        <h2 id="change-title">Cập nhật mật khẩu</h2>
        <p className="form-hint">Dùng 8–64 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</p>
        {loading && <p role="status">Đang kiểm tra phiên…</p>}
        {!loading && session && <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="current-password">Mật khẩu hiện tại</label>
          <input id="current-password" type="password" autoComplete="current-password"
            value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)}
            required maxLength={256} />
          <label htmlFor="new-password">Mật khẩu mới</label>
          <input id="new-password" type="password" autoComplete="new-password"
            value={newPassword} onChange={(event) => setNewPassword(event.target.value)}
            required minLength={8} maxLength={64} />
          <label htmlFor="confirm-password">Nhập lại mật khẩu mới</label>
          <input id="confirm-password" type="password" autoComplete="new-password"
            value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}
            required minLength={8} maxLength={64} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button className="primary-button" disabled={busy} type="submit">
            {busy ? 'Đang cập nhật…' : 'Đổi mật khẩu'}
          </button>
        </form>}
        {!session && error && <p role="alert" className="form-error">{error}</p>}
      </div>
    </section>
  </main>;
}
