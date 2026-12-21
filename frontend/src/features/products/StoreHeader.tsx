import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getSession, type AuthSession } from '../auth/auth.api';
import { buildLoginPath } from '../auth/redirect-utils';
import { useOptionalSession, type SessionState } from '../auth/session-context';
import { hasCandidateStaffPermissions } from '../management/management-navigation';

function AccountIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.8-3.6 4.7-5 8-5s6.2 1.4 8 5" />
    </svg>
  );
}

function useHeaderSession(): SessionState & { retry: () => void } {
  const ctx = useOptionalSession();
  const [fallback, setFallback] = useState<SessionState>({
    status: ctx ? ctx.status : 'checking',
    session: null,
    error: '',
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (ctx) return;
    let active = true;
    Promise.resolve()
      .then(() => getSession() as Promise<AuthSession> | undefined)
      .then((value) => {
        if (!active) return;
        if (value && value.user) {
          setFallback({ status: 'authenticated', session: value, error: '' });
        } else {
          setFallback({ status: 'unauthenticated', session: null, error: '' });
        }
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ApiRequestError && cause.status !== 401 && cause.status >= 500) {
          setFallback({
            status: 'error',
            session: null,
            error: cause.message,
          });
          return;
        }
        setFallback({ status: 'unauthenticated', session: null, error: '' });
      });
    return () => {
      active = false;
    };
  }, [ctx, attempt]);

  if (ctx) {
    return {
      status: ctx.status,
      session: ctx.session,
      error: ctx.error,
      retry: () => {
        void ctx.refreshSession();
      },
    };
  }

  return {
    ...fallback,
    retry: () => {
      setFallback({ status: 'checking', session: null, error: '' });
      setAttempt((value) => value + 1);
    },
  };
}

export default function StoreHeader() {
  const location = useLocation();
  const { status, session, retry } = useHeaderSession();
  const canViewOrders =
    status === 'authenticated' &&
    session?.sessionScope === 'FULL' &&
    session.permissions.includes('UC16');
  const canOpenWorkspace =
    status === 'authenticated' && hasCandidateStaffPermissions(session);
  const ordersHref = canViewOrders ? '/account/orders' : '/track-order';
  const loginHref = buildLoginPath(location.pathname, location.search);

  return (
    <header className="store-header">
      <Link className="brand" to="/">
        ECOBIKE <span>STORE</span>
      </Link>
      <nav aria-label="Điều hướng cửa hàng">
        <NavLink
          to="/products"
          className={({ isActive }) => (isActive ? 'store-nav-link is-active' : 'store-nav-link')}
        >
          Sản phẩm
        </NavLink>
        <NavLink
          to="/cart"
          className={({ isActive }) => (isActive ? 'store-nav-link is-active' : 'store-nav-link')}
        >
          Giỏ hàng
        </NavLink>
        <NavLink
          to={ordersHref}
          className={({ isActive }) => (isActive ? 'store-nav-link is-active' : 'store-nav-link')}
        >
          Đơn hàng
        </NavLink>
        <NavLink
          to="/warranty/lookup"
          className={({ isActive }) => (isActive ? 'store-nav-link is-active' : 'store-nav-link')}
        >
          Bảo hành
        </NavLink>

        <NavLink to="/contact" className={({isActive})=>isActive?'store-nav-link is-active':'store-nav-link'}>Liên hệ</NavLink>

        {canOpenWorkspace && (
          <NavLink
            to="/management"
            className={({ isActive }) => (isActive ? 'store-nav-link is-active' : 'store-nav-link')}
          >
            Khu vực làm việc
          </NavLink>
        )}

        {status === 'checking' && (
          <span
            className="store-account-chip is-checking"
            role="status"
            aria-live="polite"
          >
            <AccountIcon />
            <span>Đang kiểm tra…</span>
          </span>
        )}

        {status === 'authenticated' && session && (
          <Link className="store-account-chip is-authenticated" to="/account">
            <AccountIcon />
            <span>Tài khoản · {session.user.username}</span>
          </Link>
        )}

        {status === 'error' && (
          <button
            type="button"
            className="store-account-chip is-error"
            onClick={retry}
          >
            <AccountIcon />
            <span>Tài khoản · Thử lại</span>
          </button>
        )}

        {status === 'unauthenticated' && (
          <Link className="store-account-chip is-guest" to={loginHref}>
            <AccountIcon />
            <span>Tài khoản · Đăng nhập</span>
          </Link>
        )}
      </nav>
    </header>
  );
}
