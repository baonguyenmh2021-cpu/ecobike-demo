import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getSession, type AuthSession } from '../auth/auth.api';
import { buildLoginPath } from '../auth/redirect-utils';
import { useOptionalSession } from '../auth/session-context';
import { ManagementCapabilitiesProvider } from './management-capabilities';
import {
  EMPTY_STAFF_CAPABILITIES,
  fetchStaffCapabilities,
  findManagementItemForPath,
  getServerCapabilityLabels,
  getVisibleManagementGroups,
  hasAnyStaffWorkspaceAccess,
  resolveManagementBreadcrumb,
  type StaffCapabilities,
} from './management-navigation';
import './management.css';

interface LoadedCapsState {
  userId: string;
  caps: StaffCapabilities;
  error: string;
}

function useIsMobileLayout(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-width: 900px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(max-width: 900px)');
    const sync = () => setIsMobile(mql.matches);
    sync();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', sync);
      return () => mql.removeEventListener('change', sync);
    }
    mql.addListener(sync);
    return () => mql.removeListener(sync);
  }, []);

  return isMobile;
}

export default function ManagementLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const sessionCtx = useOptionalSession();
  const isMobile = useIsMobileLayout();

  const [fallbackStatus, setFallbackStatus] = useState<
    'checking' | 'authenticated' | 'unauthenticated' | 'error'
  >(sessionCtx ? sessionCtx.status : 'checking');
  const [fallbackSession, setFallbackSession] = useState<AuthSession | null>(null);
  const [fallbackError, setFallbackError] = useState('');
  const [fallbackAttempt, setFallbackAttempt] = useState(0);

  const [capsState, setCapsState] = useState<LoadedCapsState | null>(null);
  const [capsAttempt, setCapsAttempt] = useState(0);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);

  const loginPath = buildLoginPath(location.pathname, location.search);

  useEffect(() => {
    if (sessionCtx) return;
    let active = true;
    setFallbackStatus('checking');
    setFallbackError('');
    getSession()
      .then((value) => {
        if (!active) return;
        setFallbackSession(value);
        setFallbackStatus('authenticated');
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ApiRequestError && cause.status === 401) {
          setFallbackStatus('unauthenticated');
          navigate(loginPath, { replace: true });
        } else {
          setFallbackStatus('error');
          setFallbackError(
            cause instanceof Error ? cause.message : 'Không thể tải phiên làm việc.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [sessionCtx, fallbackAttempt, navigate, loginPath]);

  const status = sessionCtx ? sessionCtx.status : fallbackStatus;
  const session = sessionCtx ? sessionCtx.session : fallbackSession;
  const sessionError = sessionCtx ? sessionCtx.error : fallbackError;

  useEffect(() => {
    if (!sessionCtx) return;
    if (sessionCtx.status === 'unauthenticated') {
      navigate(loginPath, { replace: true });
    }
  }, [sessionCtx, sessionCtx?.status, navigate, loginPath]);

  useEffect(() => {
    if (status === 'authenticated' && session?.sessionScope === 'PASSWORD_CHANGE_ONLY') {
      navigate('/change-password', { replace: true });
    }
  }, [status, session, navigate]);

  useEffect(() => {
    if (status !== 'authenticated' || !session || session.sessionScope !== 'FULL') {
      setCapsState(null);
      return;
    }
    const targetUserId = session.user.id;
    let active = true;
    fetchStaffCapabilities(session)
      .then((resolvedCaps) => {
        if (!active) return;
        setCapsState({ userId: targetUserId, caps: resolvedCaps, error: '' });
      })
      .catch((cause) => {
        if (!active) return;
        if (sessionCtx?.handleAuthError(cause)) {
          navigate(loginPath, { replace: true });
          return;
        }
        setCapsState({
          userId: targetUserId,
          caps: EMPTY_STAFF_CAPABILITIES,
          error:
            cause instanceof Error
              ? cause.message
              : 'Không thể xác minh thẩm quyền truy cập quản lý.',
        });
      });

    return () => {
      active = false;
    };
  }, [status, session, capsAttempt, sessionCtx, navigate, loginPath]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!isMobile || !mobileNavOpen) return;
    drawerCloseRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        const controls = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? []);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (first && last && (event.shiftKey
          ? document.activeElement === first
          : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileNavOpen(false);
        requestAnimationFrame(() => {
          menuTriggerRef.current?.focus();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobile, mobileNavOpen]);

  function openMobileMenu() {
    setMobileNavOpen(true);
  }

  function closeMobileMenu(restoreFocus: boolean) {
    setMobileNavOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        menuTriggerRef.current?.focus();
      });
    }
  }

  function retryAccessCheck() {
    if (sessionCtx && status !== 'authenticated') {
      void sessionCtx.refreshSession();
      return;
    }
    if (status !== 'authenticated') {
      setFallbackAttempt((v) => v + 1);
      return;
    }
    setCapsState(null);
    setCapsAttempt((v) => v + 1);
  }

  const isFullAuthenticated =
    status === 'authenticated' && Boolean(session) && session?.sessionScope === 'FULL';
  const activeCapsReady =
    isFullAuthenticated && session && capsState?.userId === session.user.id;
  const activeCaps = activeCapsReady ? capsState.caps : EMPTY_STAFF_CAPABILITIES;
  const capsError = activeCapsReady ? capsState.error : '';

  const isLoadingAccess =
    status === 'checking' ||
    (isFullAuthenticated && (!activeCapsReady || (!capsState && !capsError))) ||
    (status === 'authenticated' && session?.sessionScope === 'PASSWORD_CHANGE_ONLY');

  const combinedError = status === 'error' ? sessionError : capsError;
  const hasWorkspaceAccess =
    Boolean(isFullAuthenticated && activeCapsReady && !capsError && session) &&
    hasAnyStaffWorkspaceAccess(session, activeCaps);
  const currentItem = findManagementItemForPath(location.pathname);
  const deniedCurrentPage = Boolean(hasWorkspaceAccess && session && currentItem &&
    !currentItem.isAllowed(session, activeCaps));
  const isForbidden = deniedCurrentPage ||
    Boolean(isFullAuthenticated && activeCapsReady && !capsError && !hasWorkspaceAccess);

  const navGroups =
    hasWorkspaceAccess && session ? getVisibleManagementGroups(session, activeCaps) : [];
  const capabilityLabels =
    hasWorkspaceAccess && session ? getServerCapabilityLabels(session, activeCaps) : [];
  const breadcrumbs =
    hasWorkspaceAccess && session
      ? resolveManagementBreadcrumb(location.pathname, session, activeCaps)
      : [{ label: 'Khu vực làm việc', to: '/management' }];

  const sidebarContent = (
    <>
      <div className="management-sidebar-top">
        <Link className="brand" to="/" onClick={() => closeMobileMenu(false)}>
          ECOBIKE<span> / ÁI NGHĨA</span>
        </Link>
        {isMobile && mobileNavOpen && (
          <button
            ref={drawerCloseRef}
            type="button"
            className="management-drawer-close"
            onClick={() => closeMobileMenu(true)}
          >
            Đóng menu
          </button>
        )}
      </div>

      {hasWorkspaceAccess && (
        <nav aria-label="Quản lý" className="management-nav">
          <div className="management-nav-group">
            <NavLink
              end
              to="/management"
              onClick={() => closeMobileMenu(false)}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              Tổng quan khu vực
            </NavLink>
          </div>
          {navGroups.map((group) => (
            <div key={group.meta.id} className="management-nav-group">
              <p className="management-nav-label">{group.meta.title}</p>
              {group.items.map((item) => (
                <NavLink
                  key={item.id}
                  end={item.end}
                  to={item.to}
                  onClick={() => closeMobileMenu(false)}
                  className={({ isActive }) => (isActive ? 'active' : '')}
                >
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      )}

      <div className="management-sidebar-footer">
        <Link className="management-back" to="/account" onClick={() => closeMobileMenu(false)}>
          Tài khoản của tôi ↗
        </Link>
        <Link className="management-back-sub" to="/" onClick={() => closeMobileMenu(false)}>
          Về cửa hàng EcoBike
        </Link>
      </div>
    </>
  );

  return (
    <div className="management-layout">
      {!isMobile && (
        <aside id="management-sidebar-nav" className="management-sidebar">
          {sidebarContent}
        </aside>
      )}

      {isMobile && mobileNavOpen && (
        <>
          <div
            className="management-drawer-backdrop"
            aria-hidden="true"
            onClick={() => closeMobileMenu(true)}
          />
          <aside
            ref={drawerRef}
            id="management-sidebar-nav"
            className="management-sidebar is-drawer-open"
            role="dialog"
            aria-modal="true"
            aria-label="Menu khu vực làm việc"
          >
            {sidebarContent}
          </aside>
        </>
      )}

      <div className="management-workspace" inert={isMobile && mobileNavOpen}>
        <header className="management-header">
          <div className="management-header-left">
            {isMobile && hasWorkspaceAccess && (
              <button
                ref={menuTriggerRef}
                type="button"
                className="management-menu-toggle"
                aria-expanded={mobileNavOpen}
                aria-controls="management-sidebar-nav"
                onClick={openMobileMenu}
              >
                Menu quản lý
              </button>
            )}
            <span className="management-header-brand">Quản lý EcoBike</span>
          </div>

          <div className="management-header-right">
            {session ? (
              <span className="management-header-identity">
                <strong>@{session.user.username}</strong>
                {session.user.roleName
                  ? ` · ${session.user.roleName}`
                  : session.user.roleCode
                    ? ` · ${session.user.roleCode}`
                    : ' · Tài khoản nội bộ'}
                {capabilityLabels.length > 0 && !isMobile
                  ? ` (${capabilityLabels[0]}${capabilityLabels.length > 1 ? ` +${capabilityLabels.length - 1}` : ''})`
                  : ''}
              </span>
            ) : (
              <span className="management-header-identity">Nhân viên</span>
            )}
            <Link className="management-header-link" to="/account">
              Tài khoản của tôi
            </Link>
            <Link className="management-header-link" to="/">
              Cửa hàng ↗
            </Link>
          </div>
        </header>

        {hasWorkspaceAccess && (
          <nav className="management-breadcrumb" aria-label="Điều hướng phân cấp">
            {breadcrumbs.map((segment, index) => (
              <Fragment key={`${segment.label}-${index}`}>
                {index > 0 && <span aria-hidden="true"> / </span>}
                {segment.to && index < breadcrumbs.length - 1 ? (
                  <Link to={segment.to}>{segment.label}</Link>
                ) : (
                  <span aria-current={index === breadcrumbs.length - 1 ? 'page' : undefined}>
                    {segment.label}
                  </span>
                )}
              </Fragment>
            ))}
          </nav>
        )}

        {isLoadingAccess && (
          <main className="management-main">
            <div className="management-status-card" role="status" aria-live="polite">
              <p>Đang tải quyền truy cập…</p>
            </div>
          </main>
        )}

        {!isLoadingAccess && combinedError && (
          <main className="management-main">
            <div className="management-status-card" role="alert">
              <p className="form-error">{combinedError || 'Không thể tải phiên làm việc.'}</p>
              <p>Phiên đăng nhập chưa bị hủy do lỗi kết nối hoặc máy chủ.</p>
              <div className="management-status-actions">
                <button
                  type="button"
                  className="secondary-button-inline"
                  onClick={retryAccessCheck}
                >
                  Thử lại kiểm tra phiên
                </button>
                <Link className="management-inline-link" to="/account">
                  Về Tài khoản
                </Link>
                <Link className="management-inline-link" to="/">
                  Về cửa hàng ↗
                </Link>
              </div>
            </div>
          </main>
        )}

        {!isLoadingAccess && !combinedError && isForbidden && (
          <main className="management-main">
            <div className="management-status-card" role="alert">
              <h1>{deniedCurrentPage ? 'Không có quyền truy cập trang này' : 'Không có quyền truy cập khu vực quản lý'}</h1>
              <p className="form-error">
                {deniedCurrentPage ? 'Trang này không thuộc các tác vụ được cấp quyền cho tài khoản của bạn.' : 'Tài khoản không có quyền truy cập quản lý.'}
              </p>
              <div className="management-status-actions">
                {deniedCurrentPage && <Link className="management-inline-link" to="/management">Về khu vực làm việc</Link>}
                <Link className="management-inline-link" to="/account">
                  ← Quay lại Tài khoản của tôi
                </Link>
                <Link className="management-inline-link" to="/">
                  Về cửa hàng EcoBike ↗
                </Link>
              </div>
            </div>
          </main>
        )}

        {!isLoadingAccess && !combinedError && hasWorkspaceAccess && !isForbidden && session && (
          <ManagementCapabilitiesProvider value={activeCaps}>
            <Fragment key={session.user.id}>
              <Outlet context={session} />
            </Fragment>
          </ManagementCapabilitiesProvider>
        )}
      </div>
    </div>
  );
}
