import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import {
  EMPTY_STAFF_CAPABILITIES,
  fetchStaffCapabilities,
  hasCandidateStaffPermissions,
  hasCustomerPortalPermissions,
  resolvePostLoginDestination,
} from '../management/management-navigation';
import { getSession, login, type AuthSession } from './auth.api';
import { resolvePostLoginPath, sanitizeInternalRedirect } from './redirect-utils';
import { useOptionalSession } from './session-context';

function needsCapabilitiesLookup(session: AuthSession, redirectTarget: string | null): boolean {
  if (session.sessionScope !== 'FULL') return false;
  if (redirectTarget?.startsWith('/management')) return true;
  if (hasCandidateStaffPermissions(session)) return true;
  // Probe minimal role accounts (e.g. Owner/Accountant without UC20..64 grants) so their /access workflows resolve.
  return !hasCustomerPortalPermissions(session);
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const sessionCtx = useOptionalSession();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);
  const redirectedRef = useRef(false);

  const rawRedirect =
    searchParams.get('redirect') ??
    (location.state as { from?: string } | null)?.from ??
    null;
  const redirectTarget = sanitizeInternalRedirect(rawRedirect);

  const sessionStatus = sessionCtx?.status ?? 'unauthenticated';
  const activeSession = sessionCtx?.session ?? null;
  const sessionError = sessionCtx?.error ?? '';

  useEffect(() => {
    if (
      submittingRef.current ||
      redirectedRef.current ||
      sessionStatus !== 'authenticated' ||
      !activeSession
    ) {
      return;
    }
    let active = true;

    async function redirectAuthenticated(session: AuthSession) {
      if (session.sessionScope === 'PASSWORD_CHANGE_ONLY') {
        redirectedRef.current = true;
        navigate('/change-password', { replace: true });
        return;
      }
      if (!needsCapabilitiesLookup(session, redirectTarget)) {
        redirectedRef.current = true;
        navigate(resolvePostLoginDestination(session, EMPTY_STAFF_CAPABILITIES, redirectTarget), {
          replace: true,
        });
        return;
      }
      try {
        const caps = await fetchStaffCapabilities(session);
        if (!active) return;
        redirectedRef.current = true;
        navigate(resolvePostLoginDestination(session, caps, redirectTarget), { replace: true });
      } catch (cause) {
        if (!active) return;
        if (sessionCtx?.handleAuthError(cause)) return;
        redirectedRef.current = true;
        navigate(resolvePostLoginDestination(session, EMPTY_STAFF_CAPABILITIES, redirectTarget), {
          replace: true,
        });
      }
    }

    void redirectAuthenticated(activeSession);
    return () => {
      active = false;
    };
  }, [sessionStatus, activeSession, redirectTarget, navigate, sessionCtx]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError('');
    setLoading(true);
    try {
      const result = await login(identifier, password);
      const resolvedSession = sessionCtx
        ? await sessionCtx.refreshSession({ force: true })
        : null;
      const liveSession =
        resolvedSession?.status === 'authenticated' && resolvedSession.session
          ? resolvedSession.session
          : result.sessionScope === 'FULL'
            ? await getSession().catch(() => null)
            : null;

      if (liveSession) {
        if (liveSession.sessionScope === 'PASSWORD_CHANGE_ONLY') {
          redirectedRef.current = true;
          navigate('/change-password', { replace: true });
          return;
        }
        const caps = needsCapabilitiesLookup(liveSession, redirectTarget)
          ? await fetchStaffCapabilities(liveSession).catch(() => EMPTY_STAFF_CAPABILITIES)
          : EMPTY_STAFF_CAPABILITIES;
        redirectedRef.current = true;
        navigate(resolvePostLoginDestination(liveSession, caps, redirectTarget), {
          replace: true,
        });
        return;
      }
      redirectedRef.current = true;
      navigate(resolvePostLoginPath(result.sessionScope, redirectTarget), {
        replace: true,
      });
    } catch (cause) {
      const requestId = cause instanceof ApiRequestError ? cause.requestId : undefined;
      const base =
        cause instanceof Error ? cause.message : 'Không thể đăng nhập.';
      setError(`${base}${requestId ? ` Mã yêu cầu: ${requestId}` : ''}`);
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <Link className="brand" to="/">
          ECOBIKE<span> / ÁI NGHĨA</span>
        </Link>
        <p className="eyebrow">Hành trình bắt đầu tại đây</p>
        <h1>Chào mừng trở lại.</h1>
        <p>Đăng nhập để tiếp tục quản lý tài khoản và trải nghiệm EcoBike.</p>
        <Link className="text-link" to="/">
          Về cửa hàng EcoBike ↗
        </Link>
      </section>

      <section className="auth-panel" aria-labelledby="login-title">
        <div className="auth-form-wrap">
          <p className="eyebrow">Tài khoản EcoBike</p>
          <h2 id="login-title">Đăng nhập</h2>

          {sessionStatus === 'checking' && (
            <div className="auth-checking-box" role="status" aria-live="polite">
              <p className="form-hint">Đang kiểm tra phiên đăng nhập hiện tại…</p>
            </div>
          )}

          {sessionStatus === 'authenticated' && (
            <div className="auth-checking-box" role="status" aria-live="polite">
              <p className="form-hint">Bạn đã đăng nhập. Đang chuyển hướng tới khu vực phù hợp…</p>
            </div>
          )}

          {(sessionStatus === 'unauthenticated' || sessionStatus === 'error') && (
            <>
              <p className="form-hint">Dùng tên tài khoản hoặc email đã đăng ký.</p>
              {sessionStatus === 'error' && (
                <div role="alert" className="form-error">
                  <p>
                    Không xác minh được phiên hiện tại ({sessionError}). Kiểm tra kết nối rồi thử lại hoặc đăng nhập mới.
                  </p>
                  <button
                    type="button"
                    className="secondary-button-inline"
                    onClick={() => void sessionCtx?.refreshSession()}
                  >
                    Kiểm tra lại phiên
                  </button>
                </div>
              )}
              {searchParams.get('changed') === '1' && (
                <p role="status" className="form-success">
                  Mật khẩu đã đổi. Vui lòng đăng nhập lại.
                </p>
              )}
              {(location.state as { verified?: boolean } | null)?.verified && (
                <p role="status" className="form-success">
                  Email đã xác minh. Bạn có thể đăng nhập.
                </p>
              )}
              {(location.state as { reset?: boolean } | null)?.reset && (
                <p role="status" className="form-success">
                  Mật khẩu đã đặt lại. Vui lòng đăng nhập.
                </p>
              )}
              <form onSubmit={(event) => void submit(event)}>
                <label htmlFor="identifier">Tên tài khoản hoặc email</label>
                <input
                  id="identifier"
                  autoComplete="username"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  required
                  maxLength={254}
                />
                <label htmlFor="password">Mật khẩu</label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  maxLength={256}
                />
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                <button type="submit" disabled={loading} className="primary-button">
                  {loading ? 'Đang xác thực…' : 'Đăng nhập'}
                </button>
              </form>
              <p className="form-footnote">
                Đăng nhập để theo dõi đơn hàng và quản lý tài khoản.
              </p>
              <p className="form-footnote">
                Chưa có tài khoản? <Link to="/register">Đăng ký</Link> ·{' '}
                <Link to="/verify-account">Xác minh email</Link>
              </p>
              <p className="form-footnote">
                <Link to="/forgot-password">Quên mật khẩu?</Link>
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
