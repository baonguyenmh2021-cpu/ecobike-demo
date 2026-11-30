import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getSession } from '../auth/auth.api';
import { ApiRequestError } from '../../services/http-client';
import { getCustomerProfile, requestCustomerEmailChange, updateCustomerName,
  verifyCustomerEmailChange, type CustomerProfile } from './customers.api';
import './profile.css';

export default function ProfilePage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [csrf, setCsrf] = useState('');
  const [name, setName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [code, setCode] = useState('');
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([getSession(), getCustomerProfile()]).then(([session, current]) => {
      if (!active) return;
      setCsrf(session.csrfToken); setProfile(current); setName(current.fullName);
    }).catch((cause) => {
      if (!active) return;
      if (cause instanceof ApiRequestError && cause.status === 401) {
        navigate('/login', { replace: true });
      } else {
        setError(cause instanceof Error ? cause.message : 'Không thể tải hồ sơ.');
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigate]);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      const result = await updateCustomerName(name, csrf);
      setProfile(result); setName(result.fullName); setNotice('Họ tên đã được cập nhật.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật hồ sơ.');
    } finally { setBusy(false); }
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      const result = await requestCustomerEmailChange(newEmail, csrf);
      setNewEmail(result.newEmail); setAwaitingCode(true);
      setNotice('Mã xác minh đã được xếp hàng gửi tới email mới.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể yêu cầu đổi email.');
    } finally { setBusy(false); }
  }

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      const result = await verifyCustomerEmailChange(code, csrf);
      setProfile(result); setNewEmail(''); setCode(''); setAwaitingCode(false);
      setNotice('Email đã xác minh và cập nhật cho tài khoản.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xác minh email.');
    } finally { setBusy(false); }
  }

  return <main className="account-page profile-page">
    <nav><Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link></nav>
    <div className="account-content">
      <Link className="text-link" to="/account">← Tài khoản</Link>
      <p className="eyebrow">Khách hàng EcoBike</p>
      <h1>Hồ sơ của bạn</h1>
      {loading && <p role="status">Đang tải hồ sơ…</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {notice && <p role="status" className="form-success">{notice}</p>}
      {profile && <>
        <div className="profile-summary">
          <p><span>Tài khoản</span><strong>{profile.username}</strong></p>
          <p><span>Email hiện tại</span><strong>{profile.email ?? 'Chưa có'}</strong></p>
          <p><span>Số điện thoại</span><strong>{profile.phone ?? 'Chưa có'}</strong></p>
        </div>
        <section className="profile-section" aria-labelledby="profile-name-title">
          <h2 id="profile-name-title">Thông tin cá nhân</h2>
          <form onSubmit={(event) => void saveName(event)}>
            <label htmlFor="profileName">Họ và tên</label>
            <input id="profileName" autoComplete="name" maxLength={150} required
              value={name} onChange={(event) => setName(event.target.value)} />
            <button className="primary-button" type="submit" disabled={busy}>Lưu họ tên</button>
          </form>
        </section>
        <section className="profile-section" aria-labelledby="profile-email-title">
          <h2 id="profile-email-title">Đổi email</h2>
          <p>Email đăng nhập chỉ thay đổi sau khi bạn xác minh địa chỉ mới.</p>
          <form onSubmit={(event) => void sendCode(event)}>
            <label htmlFor="profileNewEmail">Email mới</label>
            <input id="profileNewEmail" type="email" autoComplete="email" maxLength={254}
              required value={newEmail} onChange={(event) => setNewEmail(event.target.value)} />
            <button className="primary-button" type="submit" disabled={busy}>Gửi mã xác minh</button>
          </form>
          {awaitingCode && <form onSubmit={(event) => void confirmEmail(event)}>
            <label htmlFor="profileCode">Mã xác minh email</label>
            <input id="profileCode" inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{6}" minLength={6} maxLength={6} required value={code}
              onChange={(event) => setCode(event.target.value)} />
            <button className="primary-button" type="submit" disabled={busy}>Xác nhận email mới</button>
          </form>}
        </section>
      </>}
    </div>
  </main>;
}
