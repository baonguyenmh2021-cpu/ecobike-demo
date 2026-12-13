import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { getSession, logout, type AuthSession } from '../auth/auth.api';
import { buildLoginPath } from '../auth/redirect-utils';
import { useOptionalSession } from '../auth/session-context';
import { hasCandidateStaffPermissions } from '../management/management-navigation';
import StoreHeader from '../products/StoreHeader';
import { ApiRequestError } from '../../services/http-client';
import '../products/products.css';
import './customer-portal.css';

function signOutFailureMessage(cause:unknown){
  if(cause instanceof TypeError||cause instanceof Error&&['AbortError','TimeoutError'].includes(cause.name))
    return 'Chưa nhận được kết quả đăng xuất. Phiên có thể đã được thu hồi. Bạn có thể thử lại để dọn trạng thái đăng nhập; nháp đã lưu vẫn được giữ.';
  if(cause instanceof ApiRequestError&&cause.status>=500)
    return `${cause.message} Chưa xác nhận được kết quả đăng xuất. Thử lại hoặc tải lại trang để kiểm tra phiên.`;
  if(cause instanceof ApiRequestError&&cause.status===403)
    return `${cause.message} Tải lại trang để cập nhật phiên trước khi thử đăng xuất lại.`;
  return cause instanceof Error?cause.message:'Không thể đăng xuất.';
}

function HomeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
    </svg>
  );
}

function ProfileIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.8-3.6 4.7-5 8-5s6.2 1.4 8 5" />
    </svg>
  );
}

function OrdersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </svg>
  );
}

function WarrantyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 4 7v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V7l-8-4z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function SecurityIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function WorkspaceIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M8 21h8M12 18v3" />
    </svg>
  );
}

function initialsFrom(displayName: string | undefined, username: string): string {
  const source = (displayName ?? username).trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || 'EB';
}

interface CustomerAccountLayoutProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  displayName?: string;
  requireFull?: boolean;
  requiredPermission?: string;
  hasManagementAccess?: boolean;
  isStaffOnly?: boolean;
  children: (session: AuthSession) => ReactNode;
}

export default function CustomerAccountLayout({
  title,
  subtitle,
  eyebrow = 'Tài khoản EcoBike',
  displayName,
  requireFull = false,
  requiredPermission,
  hasManagementAccess,
  isStaffOnly = false,
  children,
}: CustomerAccountLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const sessionCtx = useOptionalSession();

  const [fallbackStatus, setFallbackStatus] = useState<'checking' | 'authenticated' | 'unauthenticated' | 'error'>(
    sessionCtx ? sessionCtx.status : 'checking',
  );
  const [fallbackSession, setFallbackSession] = useState<AuthSession | null>(null);
  const [fallbackError, setFallbackError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const signOutRef = useRef(false);
  const exitingRef = useRef(false);
  const mountedRef=useRef(true),currentBindingRef=useRef<string|null>(null);
  useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false;};},[]);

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
          navigate(buildLoginPath(location.pathname, location.search), { replace: true });
        } else {
          setFallbackStatus('error');
          setFallbackError(cause instanceof Error ? cause.message : 'Không thể tải phiên.');
        }
      });
    return () => {
      active = false;
    };
  }, [sessionCtx, attempt, navigate, location.pathname, location.search]);

  const status = sessionCtx ? sessionCtx.status : fallbackStatus;
  const session = sessionCtx ? sessionCtx.session : fallbackSession;
  const sessionError = sessionCtx ? sessionCtx.error : fallbackError;
  const binding=session?`${session.user.id}:${session.csrfToken}`:null;
  currentBindingRef.current=binding;
  useEffect(()=>{
    if(!binding)return;
    signOutRef.current=false;exitingRef.current=false;setSignOutBusy(false);setSignOutError('');setConfirmSignOut(false);
  },[binding]);

  useEffect(() => {
    if (!sessionCtx || exitingRef.current) return;
    if (sessionCtx.status === 'unauthenticated') {
      navigate(buildLoginPath(location.pathname, location.search), { replace: true });
    }
  }, [sessionCtx, navigate, location.pathname, location.search]);

  async function executeSignOut() {
    if (!session || signOutRef.current) return;
    signOutRef.current = true;
    setSignOutBusy(true);
    setSignOutError('');
    const startedBinding=currentBindingRef.current;
    try {
      await logout(session.csrfToken);
      if(!mountedRef.current||currentBindingRef.current!==startedBinding)return;
      exitingRef.current = true;
      sessionCtx?.markUnauthenticated();
      const staffExit=session.sessionScope!=='FULL'||isStaffOnly||hasManagementAccess===true||hasCandidateStaffPermissions(session);
      navigate(staffExit?'/login':'/', { replace: true });
    } catch (cause) {
      if(!mountedRef.current||currentBindingRef.current!==startedBinding)return;
      if (sessionCtx?.handleAuthError(cause)) {
        navigate('/login', { replace: true });
        return;
      }
      setSignOutError(signOutFailureMessage(cause));
      signOutRef.current = false;
      setSignOutBusy(false);
    }
  }

  function retryCheck() {
    if (sessionCtx) {
      void sessionCtx.refreshSession();
    } else {
      setAttempt((value) => value + 1);
    }
  }

  const isFull = session?.sessionScope === 'FULL';
  const hasPermission = !requiredPermission || Boolean(session?.permissions.includes(requiredPermission));
  const showWorkspaceLink =
    isFull &&
    Boolean(session) &&
    (hasManagementAccess ?? hasCandidateStaffPermissions(session));

  return (
    <div className="store-page">
      <StoreHeader />
      <div className="customer-portal-wrap">
        {status === 'checking' && (
          <div className="customer-shell" role="status" aria-label="Đang khôi phục phiên tài khoản">
            <aside className="customer-sidebar">
              <div className="customer-skeleton-block" style={{ height: 52 }} />
              <div className="customer-skeleton-line" style={{ width: '80%' }} />
              <div className="customer-skeleton-line" style={{ width: '65%' }} />
              <div className="customer-skeleton-line" style={{ width: '75%' }} />
            </aside>
            <main className="customer-main">
              <div className="customer-page-head">
                <p className="eyebrow">{eyebrow}</p>
                <h1>{title}</h1>
              </div>
              <div className="customer-panel">
                <div className="customer-skeleton-line" style={{ width: '48%', marginBottom: 14 }} />
                <div className="customer-skeleton-block" style={{ height: 110 }} />
              </div>
            </main>
          </div>
        )}

        {status === 'error' && (
          <main className="customer-main">
            <div className="customer-page-head">
              <p className="eyebrow">{eyebrow}</p>
              <h1>{title}</h1>
            </div>
            <div className="customer-panel">
              <div role="alert" className="form-error">
                <p>
                  {sessionError || 'Không thể kết nối máy chủ để xác minh phiên đăng nhập.'}
                </p>
                <p>Phiên đăng nhập hiện tại chưa bị xóa do lỗi mạng hoặc máy chủ.</p>
                <button
                  type="button"
                  className="secondary-button-inline"
                  onClick={retryCheck}
                >
                  Thử lại kiểm tra phiên
                </button>
              </div>
              <Link className="customer-text-link" to="/">
                ← Về trang chủ cửa hàng
              </Link>
            </div>
          </main>
        )}

        {status === 'authenticated' && session && (
          <div className="customer-shell">
            <aside className="customer-sidebar" aria-label="Điều hướng tài khoản">
              <div className="customer-identity">
                <div className="customer-avatar" aria-hidden="true">
                  {initialsFrom(displayName, session.user.username)}
                </div>
                <div className="customer-identity-meta">
                  <strong>{displayName || session.user.username}</strong>
                  <small>@{session.user.username}</small>
                  <small>
                    {!isFull
                      ? 'Cần đổi mật khẩu tạm'
                      : isStaffOnly
                        ? 'Tài khoản nhân viên'
                        : 'Tài khoản đang hoạt động'}
                  </small>
                </div>
              </div>

              <nav className="customer-nav" aria-label="Menu tài khoản">
                <NavLink
                  end
                  to="/account"
                  className={({ isActive }) =>
                    isActive ? 'customer-nav-link active' : 'customer-nav-link'
                  }
                >
                  <HomeIcon />
                  <span>Tổng quan</span>
                </NavLink>

                {showWorkspaceLink && (
                  <NavLink
                    to="/management"
                    className={({ isActive }) =>
                      isActive ? 'customer-nav-link active' : 'customer-nav-link'
                    }
                  >
                    <WorkspaceIcon />
                    <span>Khu vực làm việc</span>
                  </NavLink>
                )}

                {isFull && session.permissions.includes('UC09') && (
                  <NavLink
                    to="/account/profile"
                    className={({ isActive }) =>
                      isActive ? 'customer-nav-link active' : 'customer-nav-link'
                    }
                  >
                    <ProfileIcon />
                    <span>Hồ sơ &amp; liên hệ</span>
                  </NavLink>
                )}

                {isFull && session.permissions.includes('UC16') && (
                  <NavLink
                    to="/account/orders"
                    className={({ isActive }) =>
                      isActive ? 'customer-nav-link active' : 'customer-nav-link'
                    }
                  >
                    <OrdersIcon />
                    <span>Đơn mua của tôi</span>
                  </NavLink>
                )}

                {isFull && session.permissions.includes('UC18') && (
                  <NavLink
                    to="/warranty/lookup"
                    className={({ isActive }) =>
                      isActive ? 'customer-nav-link active' : 'customer-nav-link'
                    }
                  >
                    <WarrantyIcon />
                    <span>Bảo hành của tôi</span>
                  </NavLink>
                )}

                {session.permissions.includes('UC03') && (
                  <NavLink
                    to="/change-password"
                    className={({ isActive }) =>
                      isActive ? 'customer-nav-link active' : 'customer-nav-link'
                    }
                  >
                    <SecurityIcon />
                    <span>Đổi mật khẩu</span>
                  </NavLink>
                )}
              </nav>

              <div className="customer-signout-box">
                <div className="customer-signout-bar">
                  <p className="customer-signout-note">
                    Bạn sẽ đăng xuất khỏi trình duyệt này và tất cả thiết bị khác.
                  </p>
                  {!confirmSignOut && (
                    <button
                      type="button"
                      className="customer-signout-btn"
                      disabled={signOutBusy}
                      onClick={() => {
                        setSignOutError('');
                        setConfirmSignOut(true);
                      }}
                    >
                      Đăng xuất trên tất cả thiết bị
                    </button>
                  )}
                </div>
                {signOutError && (
                  <p role="alert" className="form-error">
                    {signOutError}
                  </p>
                )}
                {confirmSignOut && (
                  <div
                    className="customer-signout-confirm"
                    role="region"
                    aria-label="Xác nhận đăng xuất toàn bộ thiết bị"
                  >
                    <p>Xác nhận thu hồi phiên đăng nhập trên tất cả thiết bị?</p>
                    <div className="customer-signout-confirm-actions">
                      <button
                        type="button"
                        className="customer-danger-btn"
                        disabled={signOutBusy}
                        onClick={() => void executeSignOut()}
                      >
                        {signOutBusy
                          ? 'Đang đăng xuất…'
                          : 'Xác nhận đăng xuất toàn bộ thiết bị'}
                      </button>
                      <button
                        type="button"
                        className="customer-secondary-btn"
                        disabled={signOutBusy}
                        onClick={() => setConfirmSignOut(false)}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </aside>

            <main className="customer-main">
              <div className="customer-page-head">
                <p className="eyebrow">{eyebrow}</p>
                <h1>{title}</h1>
                {subtitle && <p className="customer-page-subtitle">{subtitle}</p>}
              </div>

              {requireFull && !isFull ? (
                <section className="customer-panel" aria-label="Yêu cầu đổi mật khẩu">
                  <p role="status" className="form-error">
                    Tài khoản đang sử dụng mật khẩu tạm thời (phạm vi chỉ đổi mật khẩu). Vui lòng đổi mật khẩu trước khi truy cập hồ sơ hoặc đơn mua.
                  </p>
                  <Link className="primary-button" to="/change-password" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
                    Đổi mật khẩu ngay
                  </Link>
                </section>
              ) : !hasPermission ? (
                <section className="customer-panel" aria-label="Không có quyền truy cập">
                  <p role="alert" className="form-error">
                    Tài khoản hiện tại không có quyền truy cập mục này.
                  </p>
                  <Link className="customer-text-link" to="/account">
                    ← Quay lại Tài khoản của tôi
                  </Link>
                </section>
              ) : (
                <Fragment key={session.user.id}>{children(session)}</Fragment>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  );
}
