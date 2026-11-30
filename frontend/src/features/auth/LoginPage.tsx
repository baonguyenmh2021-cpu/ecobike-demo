import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { login } from './auth.api';
import { ApiRequestError } from '../../services/http-client';

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await login(identifier, password);
      navigate(result.sessionScope === 'PASSWORD_CHANGE_ONLY' ? '/change-password' : '/account',
        { replace: true });
    } catch (cause) {
      const requestId = cause instanceof ApiRequestError ? cause.requestId : undefined;
      setError(`${cause instanceof Error ? cause.message : 'Không thể đăng nhập.'}${requestId ? ` Mã yêu cầu: ${requestId}` : ''}`);
    } finally {
      setLoading(false);
    }
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="eyebrow">Hành trình bắt đầu tại đây</p>
      <h1>Chào mừng trở lại.</h1>
      <p>Đăng nhập để tiếp tục quản lý tài khoản và trải nghiệm EcoBike.</p>
      <Link className="text-link" to="/">Về trang kiểm tra hệ thống ↗</Link>
    </section>
    <section className="auth-panel" aria-labelledby="login-title">
      <div className="auth-form-wrap">
        <p className="eyebrow">Tài khoản EcoBike</p>
        <h2 id="login-title">Đăng nhập</h2>
        <p className="form-hint">Dùng tên tài khoản hoặc email đã đăng ký.</p>
        {searchParams.get('changed') === '1' &&
          <p role="status" className="form-success">Mật khẩu đã đổi. Vui lòng đăng nhập lại.</p>}
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="identifier">Tên tài khoản hoặc email</label>
          <input id="identifier" autoComplete="username" value={identifier}
            onChange={(event) => setIdentifier(event.target.value)} required maxLength={254} />
          <label htmlFor="password">Mật khẩu</label>
          <input id="password" type="password" autoComplete="current-password"
            value={password} onChange={(event) => setPassword(event.target.value)}
            required maxLength={256} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="submit" disabled={loading} className="primary-button">
            {loading ? 'Đang xác thực…' : 'Đăng nhập'}
          </button>
        </form>
        <p className="form-footnote">Phiên đăng nhập được bảo vệ bằng cookie bảo mật.</p>
      </div>
    </section>
  </main>;
}
