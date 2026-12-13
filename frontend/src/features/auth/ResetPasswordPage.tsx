import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { requestPasswordReset, resetPassword } from './auth.api';
import { accountActionError, useAccountAction } from './use-account-action';

export default function ResetPasswordPage() {
  const location = useLocation(); const navigate = useNavigate();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email ?? '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const { busy, run } = useAccountAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async (current) => {
      setError(''); setNotice('');
      if (newPassword !== confirmPassword) {
        setError('Mật khẩu xác nhận không khớp.'); return;
      }
      try {
        await resetPassword({ email: email.trim().toLowerCase(), code, newPassword, confirmPassword });
        if (current()) navigate('/login', { replace: true, state: { reset: true } });
      } catch (cause) {
        if (current()) setError(accountActionError(cause, 'Không thể đặt lại mật khẩu.', 'reset'));
      }
    });
  }

  async function resend() {
    await run(async (current) => {
      setError(''); setNotice('');
      try {
        await requestPasswordReset(email.trim().toLowerCase());
        if (current()) {
          setNotice('Nếu email đủ điều kiện, mã mới sẽ được gửi. Hãy dùng mã mới nhất nhận được; gửi lại quá sớm sẽ không tạo mã mới.');
        }
      } catch (cause) {
        if (current()) setError(accountActionError(cause, 'Không thể gửi lại mã.'));
      }
    });
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="eyebrow">Bảo mật tài khoản</p>
      <h1>Đặt mật khẩu mới.</h1>
      <p>Mã khôi phục chỉ sử dụng một lần và có thời hạn ngắn.</p>
      <Link className="text-link" to="/login">Về đăng nhập ↗</Link>
    </section>
    <section className="auth-panel" aria-labelledby="reset-title">
      <div className="auth-form-wrap">
        <p className="eyebrow">Khôi phục</p>
        <h2 id="reset-title">Đặt lại mật khẩu</h2>
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="resetEmail">Email đã xác minh</label>
          <input disabled={busy} id="resetEmail" type="email" autoComplete="email" maxLength={254} required
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="resetCode">Mã khôi phục</label>
          <input disabled={busy} id="resetCode" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
            minLength={6} maxLength={6} required value={code}
            onChange={(e) => setCode(e.target.value)} />
          <label htmlFor="newResetPassword">Mật khẩu mới</label>
          <input disabled={busy} id="newResetPassword" type="password" autoComplete="new-password" minLength={8}
            maxLength={64} required value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)} />
          <p className="form-hint">8–64 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</p>
          <label htmlFor="confirmResetPassword">Xác nhận mật khẩu mới</label>
          <input disabled={busy} id="confirmResetPassword" type="password" autoComplete="new-password" minLength={8}
            maxLength={64} required value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)} />
          {error && <p role="alert" className="form-error">{error}</p>}
          {notice && <p role="status" className="form-success">{notice}</p>}
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? 'Đang xử lý…' : 'Đặt lại mật khẩu'}</button>
        </form>
        <button className="text-link" type="button" disabled={busy || !email}
          onClick={() => void resend()}>Gửi lại mã</button>
      </div>
    </section>
  </main>;
}
