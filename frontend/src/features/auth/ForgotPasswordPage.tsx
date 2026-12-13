import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { requestPasswordReset } from './auth.api';
import { accountActionError, useAccountAction } from './use-account-action';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const { busy, run } = useAccountAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async (current) => {
      setError('');
      const target = email.trim().toLowerCase();
      try {
        await requestPasswordReset(target);
        if (current()) navigate('/reset-password', { state: { email: target } });
      } catch (cause) {
        if (current()) setError(accountActionError(cause, 'Không thể tiếp nhận yêu cầu.'));
      }
    });
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="eyebrow">Bảo mật tài khoản</p>
      <h1>Lấy lại quyền truy cập.</h1>
      <p>Nếu email đủ điều kiện, EcoBike sẽ gửi một mã đặt lại mật khẩu.</p>
      <Link className="text-link" to="/login">Về đăng nhập ↗</Link>
    </section>
    <section className="auth-panel" aria-labelledby="forgot-title">
      <div className="auth-form-wrap">
        <p className="eyebrow">Khôi phục</p>
        <h2 id="forgot-title">Quên mật khẩu</h2>
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="recoveryEmail">Email đã xác minh</label>
          <input disabled={busy} id="recoveryEmail" type="email" autoComplete="email" maxLength={254}
            required value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? 'Đang xử lý…' : 'Gửi mã khôi phục'}</button>
        </form>
      </div>
    </section>
  </main>;
}
