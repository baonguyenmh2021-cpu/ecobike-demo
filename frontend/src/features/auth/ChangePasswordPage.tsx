import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { changePassword, getSession, type AuthSession } from './auth.api';
import { buildLoginPath } from './redirect-utils';
import { useOptionalSession } from './session-context';

export default function ChangePasswordPage() {
  const navigate = useNavigate();
  const sessionCtx = useOptionalSession();

  const [fallbackSession, setFallbackSession] = useState<AuthSession | null>(null);
  const [fallbackLoading, setFallbackLoading] = useState(!sessionCtx);
  const [fallbackError, setFallbackError] = useState('');

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const exitingRef = useRef(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (sessionCtx) return;
    let active = true;
    getSession()
      .then((value) => {
        if (active) setFallbackSession(value);
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ApiRequestError && cause.status === 401) {
          navigate(buildLoginPath('/change-password'), { replace: true });
        } else {
          setFallbackError(
            cause instanceof Error ? cause.message : 'Không thể tải phiên.',
          );
        }
      })
      .finally(() => {
        if (active) setFallbackLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionCtx, navigate]);

  useEffect(() => {
    if (!sessionCtx || exitingRef.current) return;
    if (sessionCtx.status === 'unauthenticated') {
      navigate(buildLoginPath('/change-password'), { replace: true });
    }
  }, [sessionCtx, navigate]);

  const status = sessionCtx ? sessionCtx.status : fallbackLoading ? 'checking' : fallbackSession ? 'authenticated' : 'error';
  const session = sessionCtx ? sessionCtx.session : fallbackSession;
  const sessionError = sessionCtx ? sessionCtx.error : fallbackError;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || busyRef.current) return;
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await changePassword(session.csrfToken, currentPassword, newPassword, confirmPassword);
      exitingRef.current = true;
      sessionCtx?.markUnauthenticated();
      navigate('/login?changed=1', { replace: true });
    } catch (cause) {
      if (sessionCtx?.handleAuthError(cause)) {
        navigate('/login', { replace: true });
        return;
      }
      const requestId = cause instanceof ApiRequestError ? cause.requestId : undefined;
      setError(
        `${cause instanceof Error ? cause.message : 'Không thể đổi mật khẩu.'}${requestId ? ` Mã yêu cầu: ${requestId}` : ''}`,
      );
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <Link className="brand" to="/">
          ECOBIKE<span> / ÁI NGHĨA</span>
        </Link>
        <p className="eyebrow">Bảo mật tài khoản</p>
        <h1>Đổi mật khẩu.</h1>
        <p>Chọn mật khẩu mới để giữ an toàn cho tài khoản của bạn.</p>
        {session?.sessionScope === 'FULL' && (
          <Link className="text-link" to="/account">
            ← Quay lại Tài khoản của tôi
          </Link>
        )}
      </section>
      <section className="auth-panel" aria-labelledby="change-title">
        <div className="auth-form-wrap">
          <p className="eyebrow">Tài khoản EcoBike</p>
          <h2 id="change-title">Cập nhật mật khẩu</h2>
          <p className="form-hint">
            Dùng 8–64 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.
          </p>

          {status === 'checking' && (
            <p role="status" aria-live="polite">
              Đang kiểm tra phiên đăng nhập…
            </p>
          )}

          {status === 'error' && (
            <div role="alert" className="form-error">
              <p>{sessionError || 'Không thể kiểm tra phiên đăng nhập.'}</p>
              {sessionCtx && (
                <button
                  type="button"
                  className="secondary-button-inline"
                  onClick={() => void sessionCtx.refreshSession()}
                >
                  Thử lại
                </button>
              )}
            </div>
          )}

          {status === 'authenticated' && session && (
            <>
              {session.sessionScope === 'PASSWORD_CHANGE_ONLY' && (
                <p role="status" className="form-hint">
                  Bạn đang sử dụng mật khẩu tạm thời. Sau khi đổi mật khẩu thành công, bạn sẽ đăng nhập lại để mở khóa đầy đủ chức năng.
                </p>
              )}
              <form onSubmit={(event) => void submit(event)}>
                <label htmlFor="current-password">Mật khẩu hiện tại</label>
                <input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                  maxLength={256}
                />
                <label htmlFor="new-password">Mật khẩu mới</label>
                <input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                  minLength={8}
                  maxLength={64}
                />
                <label htmlFor="confirm-password">Nhập lại mật khẩu mới</label>
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                  minLength={8}
                  maxLength={64}
                />
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                <button className="primary-button" disabled={busy} type="submit">
                  {busy ? 'Đang cập nhật…' : 'Đổi mật khẩu'}
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
