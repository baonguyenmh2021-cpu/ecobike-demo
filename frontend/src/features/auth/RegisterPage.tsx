import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { registerAccount } from './auth.api';

export default function RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', email: '', fullName: '',
    password: '', confirmPassword: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    if (form.password !== form.confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.'); return;
    }
    setBusy(true);
    try {
      await registerAccount(form);
      navigate('/verify-account', { state: { email: form.email.trim().toLowerCase() } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tiếp nhận đăng ký.');
    } finally { setBusy(false); }
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="eyebrow">Tài khoản khách hàng</p>
      <h1>Bắt đầu cùng EcoBike.</h1>
      <p>Tạo tài khoản để quản lý hành trình mua sắm và dịch vụ sau bán.</p>
      <Link className="text-link" to="/products">Khám phá sản phẩm ↗</Link>
    </section>
    <section className="auth-panel" aria-labelledby="register-title">
      <div className="auth-form-wrap">
        <p className="eyebrow">Đăng ký</p>
        <h2 id="register-title">Tạo tài khoản</h2>
        <p className="form-hint">Chúng tôi sẽ gửi mã xác minh đến email của bạn.</p>
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="fullName">Họ và tên</label>
          <input id="fullName" autoComplete="name" maxLength={150} required
            value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          <label htmlFor="username">Tên đăng nhập</label>
          <input id="username" autoComplete="username" minLength={3} maxLength={40}
            pattern="[A-Za-z][A-Za-z0-9_]{2,39}" required value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <label htmlFor="registerEmail">Email</label>
          <input id="registerEmail" type="email" autoComplete="email" maxLength={254} required
            value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <label htmlFor="registerPassword">Mật khẩu</label>
          <input id="registerPassword" type="password" autoComplete="new-password" minLength={8}
            maxLength={64} required value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <p className="form-hint">8–64 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</p>
          <label htmlFor="confirmPassword">Xác nhận mật khẩu</label>
          <input id="confirmPassword" type="password" autoComplete="new-password" minLength={8}
            maxLength={64} required value={form.confirmPassword}
            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="submit" disabled={busy} className="primary-button">
            {busy ? 'Đang tiếp nhận…' : 'Tạo tài khoản'}
          </button>
        </form>
        <p className="form-footnote">Đã có tài khoản? <Link to="/login">Đăng nhập</Link></p>
      </div>
    </section>
  </main>;
}
