import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AuthSession } from '../auth/auth.api';
import { useOptionalSession } from '../auth/session-context';
import CustomerAccountLayout from './CustomerAccountLayout';
import {
  getCustomerProfile,
  requestCustomerEmailChange,
  updateCustomerName,
  verifyCustomerEmailChange,
  type CustomerProfile,
} from './customers.api';
import './profile.css';

function ProfileContent({
  session,
  profile,
  onProfileChange,
}: {
  session: AuthSession;
  profile: CustomerProfile | null;
  onProfileChange: (next: CustomerProfile) => void;
}) {
  const sessionCtx = useOptionalSession();
  const handleAuthError = sessionCtx?.handleAuthError;

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [awaitingCode, setAwaitingCode] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busyAction, setBusyAction] = useState<'name' | 'send' | 'verify' | null>(null);
  const [notice, setNotice] = useState('');
  const [formError, setFormError] = useState('');
  const busyRef = useRef(false);
  const [retryTick, setRetryTick] = useState(0);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const current = await getCustomerProfile();
      onProfileChange(current);
      setName(current.fullName);
    } catch (cause) {
      if (handleAuthError?.(cause)) return;
      setLoadError(cause instanceof Error ? cause.message : 'Không thể tải hồ sơ.');
    } finally {
      setLoading(false);
    }
  }, [onProfileChange, handleAuthError]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, retryTick]);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    setNameError('');
    setFormError('');
    setNotice('');
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Họ và tên không được để trống.');
      return;
    }
    busyRef.current = true;
    setBusyAction('name');
    try {
      const result = await updateCustomerName(trimmed, session.csrfToken);
      onProfileChange(result);
      setName(result.fullName);
      setNotice('Họ tên đã được cập nhật.');
    } catch (cause) {
      if (sessionCtx?.handleAuthError(cause)) return;
      setFormError(cause instanceof Error ? cause.message : 'Không thể cập nhật hồ sơ.');
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    setEmailError('');
    setFormError('');
    setNotice('');
    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    if (profile?.email && profile.email.toLowerCase() === trimmedEmail) {
      setEmailError('Email mới phải khác email hiện tại.');
      return;
    }
    busyRef.current = true;
    setBusyAction('send');
    try {
      const result = await requestCustomerEmailChange(trimmedEmail, session.csrfToken);
      setNewEmail(result.newEmail);
      setAwaitingCode(true);
      setNotice('Mã xác minh đã được xếp hàng gửi tới email mới.');
    } catch (cause) {
      if (sessionCtx?.handleAuthError(cause)) return;
      setFormError(cause instanceof Error ? cause.message : 'Không thể yêu cầu đổi email.');
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    setCodeError('');
    setFormError('');
    setNotice('');
    const trimmedCode = code.trim();
    if (!/^[0-9]{6}$/.test(trimmedCode)) {
      setCodeError('Mã xác minh gồm đúng 6 chữ số.');
      return;
    }
    busyRef.current = true;
    setBusyAction('verify');
    try {
      const result = await verifyCustomerEmailChange(trimmedCode, session.csrfToken);
      onProfileChange(result);
      setNewEmail('');
      setCode('');
      setAwaitingCode(false);
      setNotice('Email đã xác minh và cập nhật cho tài khoản.');
    } catch (cause) {
      if (sessionCtx?.handleAuthError(cause)) return;
      setFormError(cause instanceof Error ? cause.message : 'Không thể xác minh email.');
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <section className="customer-panel" role="status" aria-label="Đang tải hồ sơ">
        <div className="customer-skeleton-line" style={{ width: '40%', marginBottom: 12 }} />
        <div className="customer-skeleton-line" style={{ width: '75%', marginBottom: 10 }} />
        <div className="customer-skeleton-line" style={{ width: '60%' }} />
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="customer-panel">
        <div role="alert" className="form-error">
          <p>{loadError}</p>
          <button
            type="button"
            className="secondary-button-inline"
            onClick={() => setRetryTick((value) => value + 1)}
          >
            Thử lại tải hồ sơ
          </button>
        </div>
      </section>
    );
  }

  if (!profile) {
    return null;
  }

  return (
    <>
      {formError && (
        <p role="alert" className="form-error">
          {formError}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}

      <section className="customer-panel" aria-labelledby="profile-summary-title">
        <div className="customer-panel-head">
          <h2 id="profile-summary-title">Thông tin liên hệ hiện tại</h2>
        </div>
        <div className="profile-summary">
          <p>
            <span>Tài khoản</span>
            <strong>{profile.username}</strong>
          </p>
          <p>
            <span>Email hiện tại</span>
            <span className="profile-value-stack">
              <strong>{profile.email ?? 'Chưa có'}</strong>
              {profile.email && (
                <small className="profile-verified-note">
                  {profile.emailVerified ? 'Đã xác minh' : 'Chưa xác minh'}
                </small>
              )}
            </span>
          </p>
          <p>
            <span>Số điện thoại</span>
            <strong>{profile.phone ?? 'Chưa có'}</strong>
          </p>
          <p>
            <span>Địa chỉ nhận hàng</span>
            <strong>Theo từng đơn đặt hàng</strong>
          </p>
        </div>
        <p className="customer-field-note">
          Số điện thoại tài khoản hiện chỉ hiển thị theo hồ sơ; khi đặt hàng online bạn có thể nhập số điện thoại và địa chỉ giao hàng cho từng đơn.
        </p>
      </section>

      <section className="customer-panel profile-section" aria-labelledby="profile-name-title">
        <h2 id="profile-name-title">Thông tin cá nhân</h2>
        <form onSubmit={(event) => void saveName(event)} noValidate>
          <label htmlFor="profileName">Họ và tên</label>
          <input
            id="profileName"
            autoComplete="name"
            maxLength={150}
            required
            aria-invalid={Boolean(nameError)}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (nameError) setNameError('');
            }}
          />
          {nameError && (
            <p role="alert" className="profile-field-error">
              {nameError}
            </p>
          )}
          <button className="primary-button" type="submit" disabled={busyAction !== null}>
            {busyAction === 'name' ? 'Đang lưu…' : 'Lưu họ tên'}
          </button>
        </form>
      </section>

      <section className="customer-panel profile-section" aria-labelledby="profile-email-title">
        <h2 id="profile-email-title">Đổi email</h2>
        <p>Email đăng nhập chỉ thay đổi sau khi bạn xác minh địa chỉ mới bằng mã 6 chữ số.</p>
        <form onSubmit={(event) => void sendCode(event)} noValidate>
          <label htmlFor="profileNewEmail">Email mới</label>
          <input
            id="profileNewEmail"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            aria-invalid={Boolean(emailError)}
            value={newEmail}
            onChange={(event) => {
              setNewEmail(event.target.value);
              if (emailError) setEmailError('');
            }}
          />
          {emailError && (
            <p role="alert" className="profile-field-error">
              {emailError}
            </p>
          )}
          <button className="primary-button" type="submit" disabled={busyAction !== null}>
            {busyAction === 'send' ? 'Đang gửi mã…' : 'Gửi mã xác minh'}
          </button>
        </form>

        {awaitingCode && (
          <form onSubmit={(event) => void confirmEmail(event)} noValidate>
            <label htmlFor="profileCode">Mã xác minh email</label>
            <input
              id="profileCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              minLength={6}
              maxLength={6}
              required
              aria-invalid={Boolean(codeError)}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                if (codeError) setCodeError('');
              }}
            />
            {codeError && (
              <p role="alert" className="profile-field-error">
                {codeError}
              </p>
            )}
            <button className="primary-button" type="submit" disabled={busyAction !== null}>
              {busyAction === 'verify' ? 'Đang xác nhận…' : 'Xác nhận email mới'}
            </button>
          </form>
        )}
      </section>
    </>
  );
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);

  return (
    <CustomerAccountLayout
      eyebrow="Khách hàng EcoBike"
      title="Hồ sơ của bạn"
      subtitle="Cập nhật tên hiển thị và xác minh địa chỉ email dùng để đăng nhập hoặc nhận thông báo đơn hàng."
      displayName={profile?.fullName}
      requireFull
      requiredPermission="UC09"
    >
      {(session) => (
        <ProfileContent
          session={session}
          profile={profile}
          onProfileChange={setProfile}
        />
      )}
    </CustomerAccountLayout>
  );
}
