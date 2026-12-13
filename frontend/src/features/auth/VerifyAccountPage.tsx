import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { resendVerification, verifyAccount } from './auth.api';
import { accountActionError, useAccountAction } from './use-account-action';

export default function VerifyAccountPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email ?? '');
  const [code, setCode] = useState('');
  const { busy, run } = useAccountAction();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async (current) => {
      setError(''); setNotice('');
      try {
        await verifyAccount(email.trim().toLowerCase(), code);
        if (current()) navigate('/login', { replace: true, state: { verified: true } });
      } catch (cause) {
        if (current()) setError(accountActionError(cause, 'Không thể xác minh tài khoản.', 'verify'));
      }
    });
  }

  async function resend() {
    await run(async (current) => {
      setError(''); setNotice('');
      try {
        await resendVerification(email.trim().toLowerCase());
        if (current()) {
          setNotice('Nếu tài khoản đang chờ xác minh và đủ điều kiện, mã mới sẽ được gửi. Hãy dùng mã mới nhất nhận được; gửi lại quá sớm sẽ không tạo mã mới.');
        }
      } catch (cause) {
        if (current()) setError(accountActionError(cause, 'Không thể gửi lại mã.'));
      }
    });
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="eyebrow">Bảo vệ tài khoản</p>
      <h1>Xác minh email.</h1>
      <p>Nhập mã sáu chữ số được gửi đến hộp thư của bạn.</p>
      <Link className="text-link" to="/login">Về đăng nhập ↗</Link>
    </section>
    <section className="auth-panel" aria-labelledby="verify-title">
      <div className="auth-form-wrap">
        <p className="eyebrow">Xác minh</p>
        <h2 id="verify-title">Kích hoạt tài khoản</h2>
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="verifyEmail">Email đăng ký</label>
          <input disabled={busy} id="verifyEmail" type="email" autoComplete="email" maxLength={254} required
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="verifyCode">Mã xác minh</label>
          <input disabled={busy} id="verifyCode" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" minLength={6} maxLength={6} required value={code}
            onChange={(e) => setCode(e.target.value)} />
          {error && <p role="alert" className="form-error">{error}</p>}
          {notice && <p role="status" className="form-success">{notice}</p>}
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Đang xử lý…' : 'Xác minh'}</button>
        </form>
        <button type="button" className="text-link" disabled={busy || !email}
          onClick={() => void resend()}>Gửi lại mã</button>
      </div>
    </section>
  </main>;
}
