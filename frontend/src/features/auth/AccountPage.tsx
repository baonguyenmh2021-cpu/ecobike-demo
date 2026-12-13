import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestJson } from '../../services/http-client';
import CustomerAccountLayout from '../customers/CustomerAccountLayout';
import { getCustomerProfile, type CustomerProfile } from '../customers/customers.api';
import {
  EMPTY_STAFF_CAPABILITIES,
  fetchStaffCapabilities,
  getServerCapabilityLabels,
  getVisibleManagementGroups,
  hasAnyStaffWorkspaceAccess,
  hasCandidateStaffPermissions,
  hasCustomerPortalPermissions,
  type StaffCapabilities,
} from '../management/management-navigation';
import { money } from '../products/products.api';
import type { AuthSession } from './auth.api';
import { useOptionalSession } from './session-context';

interface RecentOrderSummary {
  code: string;
  status: string;
  paymentStatus: string;
  total: string;
  placedAt: string;
  itemCount: number;
  invoiceCode: string | null;
}

interface RecentOrdersResponse {
  page: number;
  pageSize: number;
  total: number;
  orders: RecentOrderSummary[];
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  PLACED: 'Đã đặt',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền để hủy',
};

function OrdersTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </svg>
  );
}

function ProfileTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.8-3.6 4.7-5 8-5s6.2 1.4 8 5" />
    </svg>
  );
}

function WarrantyTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 4 7v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V7l-8-4z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function SecurityTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function WorkspaceTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M8 21h8M12 18v3" />
    </svg>
  );
}

function resolveWorkspaceEntry(session: AuthSession, caps: StaffCapabilities): string {
  const groups = getVisibleManagementGroups(session, caps);
  const allItems = groups.flatMap((group) => group.items);
  if (allItems.length === 1) {
    return allItems[0].to;
  }
  return '/management';
}

function AccountOverviewContent({
  session,
  profile,
  caps,
  capsLoading,
  capsError,
  onProfileLoaded,
  onCapsLoaded,
  onCapsStateChange,
}: {
  session: AuthSession;
  profile: CustomerProfile | null;
  caps: StaffCapabilities;
  capsLoading: boolean;
  capsError: string;
  onProfileLoaded: (value: CustomerProfile | null) => void;
  onCapsLoaded: (value: StaffCapabilities) => void;
  onCapsStateChange: (loading: boolean, error: string) => void;
}) {
  const sessionCtx = useOptionalSession();
  const handleAuthError = sessionCtx?.handleAuthError;
  const isFull = session.sessionScope === 'FULL';
  const canReadProfile = isFull && session.permissions.includes('UC09');
  const canReadOrders = isFull && session.permissions.includes('UC16');
  const hasCustomerDomain = isFull && hasCustomerPortalPermissions(session);
  const shouldProbeStaffCaps =
    isFull && (!hasCustomerDomain || hasCandidateStaffPermissions(session));

  const [orders, setOrders] = useState<RecentOrderSummary[]>([]);
  const [totalOrders, setTotalOrders] = useState<number | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(canReadOrders);
  const [ordersError, setOrdersError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const loadData = useCallback(
    async (isCurrent: () => boolean) => {
      if (!isFull) {
        setOrdersLoading(false);
        onCapsStateChange(false, '');
        return;
      }

      if (canReadOrders) {
        setOrdersLoading(true);
        setOrdersError('');
      }
      if (canReadProfile) {
        setProfileError('');
      }
      if (shouldProbeStaffCaps) {
        onCapsStateChange(true, '');
      } else {
        onCapsStateChange(false, '');
      }

      const tasks: Promise<void>[] = [];

      if (canReadProfile) {
        tasks.push(
          getCustomerProfile()
            .then((result) => {
              if (!isCurrent()) return;
              onProfileLoaded(result);
            })
            .catch((cause) => {
              if (!isCurrent()) return;
              if (handleAuthError?.(cause)) return;
              setProfileError(
                cause instanceof Error ? cause.message : 'Không thể tải thông tin hồ sơ.',
              );
            }),
        );
      }

      if (canReadOrders) {
        tasks.push(
          requestJson<RecentOrdersResponse>('/customers/me/orders?page=1')
            .then((result) => {
              if (!isCurrent()) return;
              setOrders(result.orders.slice(0, 3));
              setTotalOrders(result.total);
            })
            .catch((cause) => {
              if (!isCurrent()) return;
              if (handleAuthError?.(cause)) return;
              setOrders([]);
              setTotalOrders(null);
              setOrdersError(
                cause instanceof Error ? cause.message : 'Không thể tải đơn hàng gần đây.',
              );
            })
            .finally(() => {
              if (!isCurrent()) return;
              setOrdersLoading(false);
            }),
        );
      }

      if (shouldProbeStaffCaps) {
        tasks.push(
          fetchStaffCapabilities(session)
            .then((resolvedCaps) => {
              if (!isCurrent()) return;
              onCapsLoaded(resolvedCaps);
              onCapsStateChange(false, '');
            })
            .catch((cause) => {
              if (!isCurrent()) return;
              if (handleAuthError?.(cause)) return;
              onCapsLoaded(EMPTY_STAFF_CAPABILITIES);
              onCapsStateChange(
                false,
                cause instanceof Error
                  ? cause.message
                  : 'Không thể xác minh thẩm quyền làm việc từ máy chủ.',
              );
            }),
        );
      }

      await Promise.all(tasks);
    },
    [
      isFull,
      canReadOrders,
      canReadProfile,
      shouldProbeStaffCaps,
      session,
      onProfileLoaded,
      onCapsLoaded,
      onCapsStateChange,
      handleAuthError,
    ],
  );

  useEffect(() => {
    // A superseded account/retry must not publish data or revoke the live session.
    let active = true;
    void loadData(() => active);
    return () => {
      active = false;
    };
  }, [loadData, retryCount]);

  if (!isFull) {
    return (
      <section className="customer-panel" aria-label="Yêu cầu đổi mật khẩu tạm">
        <div role="status" className="form-error">
          <p>
            Tài khoản <strong>{session.user.username}</strong> đang dùng mật khẩu tạm thời (phạm vi chỉ đổi mật khẩu). Hãy cập nhật mật khẩu mới trước khi sử dụng các chức năng mua hàng và quản lý.
          </p>
        </div>
        <Link
          to="/change-password"
          className="primary-button"
          style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
        >
          Đổi mật khẩu ngay
        </Link>
      </section>
    );
  }

  const hasStaffAccess = hasAnyStaffWorkspaceAccess(session, caps);
  const visibleGroups = hasStaffAccess ? getVisibleManagementGroups(session, caps) : [];
  const capabilityLabels = getServerCapabilityLabels(session, caps);
  const workspaceEntry = resolveWorkspaceEntry(session, caps);
  const isStaffOnly = hasStaffAccess && !hasCustomerDomain;

  const missingContact =
    canReadProfile &&
    profile &&
    (!profile.email || !profile.emailVerified || !profile.phone);

  const serverRoleEvidence = session.user.roleName
    ? `${session.user.roleName}${session.user.roleCode ? ` (${session.user.roleCode})` : ''}`
    : session.user.roleCode ?? 'Tài khoản nội bộ';

  return (
    <>
      {shouldProbeStaffCaps && capsLoading && (
        <section className="customer-panel" aria-label="Đang kiểm tra quyền làm việc">
          <p role="status" className="customer-field-note" style={{ margin: 0 }}>
            Đang tải khu vực làm việc…
          </p>
        </section>
      )}

      {shouldProbeStaffCaps && !capsLoading && capsError && (
        <section className="customer-panel" aria-label="Lỗi tải quyền làm việc">
          <div role="alert" className="form-error">
            <p>{capsError}</p>
            <button
              type="button"
              className="secondary-button-inline"
              onClick={() => setRetryCount((value) => value + 1)}
            >
              Thử lại tải quyền truy cập
            </button>
          </div>
        </section>
      )}

      {hasStaffAccess && (
        <section className="customer-workspace-banner" aria-labelledby="staff-workspace-cta-title">
          <div className="customer-workspace-banner-copy">
            <p className="eyebrow" style={{ margin: 0 }}>
              {hasCustomerDomain ? 'Lựa chọn khu vực được phép' : 'Nghiệp vụ nội bộ'}
            </p>
            <h2 id="staff-workspace-cta-title">
              {hasCustomerDomain
                ? 'Tài khoản của bạn có cả khu vực làm việc và mua hàng'
                : 'Khu vực làm việc nhân viên'}
            </h2>
            <p>
              Chọn công việc bạn cần thực hiện trong phạm vi được cấp quyền.
            </p>
            {capabilityLabels.length > 0 && (
              <ul className="customer-chip-list" aria-label="Chức năng được cấp quyền">
                {capabilityLabels.map((label) => (
                  <li key={label} className="customer-chip">
                    {label}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link
            to={workspaceEntry}
            className="primary-button"
            style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
          >
            Vào khu vực làm việc
          </Link>
        </section>
      )}

      {!hasStaffAccess && !hasCustomerDomain && !capsLoading && !capsError && (
        <section className="customer-panel" aria-label="Chưa có tác vụ được cấp">
          <p role="status" className="form-error">
            Tài khoản <strong>{session.user.username}</strong> hiện chưa được cấp chức năng mua hàng hoặc nghiệp vụ quản lý nào. Bạn vẫn có thể đổi mật khẩu hoặc đăng xuất bên dưới.
          </p>
        </section>
      )}

      {hasStaffAccess && (
        <section className="customer-panel" aria-labelledby="staff-identity-title">
          <div className="customer-panel-head">
            <h2 id="staff-identity-title">Thông tin tài khoản</h2>
            <Link className="customer-text-link" to="/change-password">
              Đổi mật khẩu →
            </Link>
          </div>
          <p className="customer-field-note" style={{ marginTop: 0 }}>
            Kiểm tra thông tin đăng nhập và các chức năng bạn được phép sử dụng.
          </p>
          <dl className="customer-kv-list">
            <div>
              <dt>Tên tài khoản</dt>
              <dd>{session.user.fullName ? `${session.user.fullName} (@${session.user.username})` : `@${session.user.username}`}</dd>
            </div>
            <div>
              <dt>Vai trò</dt>
              <dd>{serverRoleEvidence}</dd>
            </div>
            <div>
              <dt>Hiệu lực phiên</dt>
              <dd>{new Date(session.expiresAt).toLocaleString('vi-VN')}</dd>
            </div>
            <div>
              <dt>Hồ sơ nhân viên</dt>
              <dd>
                {session.permissions.includes('UC46') ? (
                  <Link className="customer-text-link" to="/management/employees">
                    Mở danh sách nhân viên →
                  </Link>
                ) : (
                  'Liên hệ người quản lý nhân sự để kiểm tra hoặc cập nhật hồ sơ của bạn.'
                )}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {visibleGroups.length > 0 && (
        <section className="customer-panel" aria-labelledby="staff-links-title">
          <div className="customer-panel-head">
            <h2 id="staff-links-title">Khu vực vận hành cửa hàng</h2>
            <Link className="customer-text-link" to="/management">
              Mở tổng quan công việc →
            </Link>
          </div>
          <div className="customer-staff-groups">
            {visibleGroups.map((group) => (
              <div key={group.meta.id} className="customer-staff-group">
                <h3>{group.meta.title}</h3>
                <div className="customer-staff-links">
                  {group.items.map((item) => (
                    <div key={item.id} className="customer-staff-link">
                      <span>{item.label}</span>
                      <Link className="customer-text-link" to={item.to}>
                        {item.accountLinkLabel ?? item.label}
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {isStaffOnly && (
        <section className="customer-panel" aria-labelledby="staff-security-title">
          <div className="customer-task-top">
            <div className="customer-task-icon">
              <WorkspaceTaskIcon />
            </div>
            <div>
              <h2 id="staff-security-title" style={{ margin: '0 0 6px', color: '#173d32', fontSize: '1.05rem' }}>
                Phiên làm việc &amp; bảo mật
              </h2>
              <p style={{ margin: 0, color: '#4f6356', fontSize: '.9rem', lineHeight: 1.5 }}>
                Thao tác đăng xuất ở cột bên sẽ thu hồi toàn bộ phiên đang hoạt động trên mọi trình duyệt và thiết bị vì máy chủ hiện chỉ hỗ trợ thu hồi toàn bộ phiên.
              </p>
            </div>
          </div>
        </section>
      )}

      {missingContact && (
        <div className="customer-notice-warn" role="status">
          <p>
            Thông tin liên hệ của bạn chưa đầy đủ ({!profile.email || !profile.emailVerified ? 'chưa có email đã xác minh' : 'chưa có số điện thoại'}). Bạn vẫn mua hàng bình thường, nhưng nên bổ sung để nhận thông báo đơn hàng và bảo hành thuận tiện hơn.
          </p>
          <Link className="customer-text-link" to="/account/profile">
            Cập nhật liên hệ
          </Link>
        </div>
      )}

      {profileError && (
        <div role="alert" className="form-error">
          <p>{profileError}</p>
        </div>
      )}

      {(hasCustomerDomain || (!hasStaffAccess && !capsLoading && !capsError)) && (
        <div className="customer-task-grid">
          {canReadOrders && (
            <section className="customer-task-panel" aria-labelledby="overview-orders-title">
              <div className="customer-task-top">
                <div className="customer-task-icon">
                  <OrdersTaskIcon />
                </div>
                <div>
                  <h2 id="overview-orders-title">Đơn mua của tôi</h2>
                  <p>
                    {totalOrders === null
                      ? 'Theo dõi trạng thái xử lý, giao hàng, hóa đơn và yêu cầu hủy hoặc đổi trả.'
                      : `Hiện có ${totalOrders} đơn hàng gắn với tài khoản của bạn.`}
                  </p>
                </div>
              </div>
              <div className="customer-task-meta">
                <Link className="customer-text-link" to="/account/orders">
                  Xem lịch sử mua hàng →
                </Link>
                <Link className="customer-text-link" to="/track-order">
                  Tra cứu theo mã
                </Link>
              </div>
            </section>
          )}

          {canReadProfile && (
            <section className="customer-task-panel" aria-labelledby="overview-profile-title">
              <div className="customer-task-top">
                <div className="customer-task-icon">
                  <ProfileTaskIcon />
                </div>
                <div>
                  <h2 id="overview-profile-title">Hồ sơ &amp; liên hệ</h2>
                  <p>
                    {profile
                      ? `${profile.email ?? 'Chưa có email'} · ${profile.phone ?? 'Chưa có SĐT'}`
                      : 'Cập nhật họ tên và xác minh email đăng nhập.'}
                  </p>
                  <p>Địa chỉ giao hàng được nhập và lưu theo từng đơn đặt hàng.</p>
                </div>
              </div>
              <div className="customer-task-meta">
                <Link className="customer-text-link" to="/account/profile">
                  Xem và cập nhật hồ sơ
                </Link>
              </div>
            </section>
          )}

          {hasCustomerDomain && (
            <section className="customer-task-panel" aria-labelledby="overview-warranty-title">
              <div className="customer-task-top">
                <div className="customer-task-icon">
                  <WarrantyTaskIcon />
                </div>
                <div>
                  <h2 id="overview-warranty-title">Bảo hành &amp; hậu mãi</h2>
                  <p>Kiểm tra thời hạn bảo hành theo số khung xe, gửi yêu cầu bảo hành hoặc đổi trả.</p>
                </div>
              </div>
              <div className="customer-task-meta">
                <Link className="customer-text-link" to="/warranty/lookup">
                  Tra cứu bảo hành →
                </Link>
                <Link className="customer-text-link" to="/returns/new">
                  Yêu cầu đổi trả
                </Link>
              </div>
            </section>
          )}

          <section className="customer-task-panel" aria-labelledby="overview-security-title">
            <div className="customer-task-top">
              <div className="customer-task-icon">
                <SecurityTaskIcon />
              </div>
              <div>
                <h2 id="overview-security-title">Bảo mật tài khoản</h2>
                <p>
                  Phiên đăng nhập có hiệu lực đến{' '}
                  {new Date(session.expiresAt).toLocaleString('vi-VN')}.
                </p>
              </div>
            </div>
            <div className="customer-task-meta">
              <Link className="customer-text-link" to="/change-password">
                Đổi mật khẩu →
              </Link>
            </div>
          </section>
        </div>
      )}

      {canReadOrders && (
        <section className="customer-panel" aria-labelledby="recent-orders-title">
          <div className="customer-panel-head">
            <h2 id="recent-orders-title">Đơn hàng gần đây</h2>
            <Link className="customer-text-link" to="/account/orders">
              Xem tất cả đơn mua →
            </Link>
          </div>

          {ordersLoading && (
            <div role="status" aria-label="Đang tải đơn hàng gần đây">
              <div className="customer-skeleton-line" style={{ width: '55%', marginBottom: 10 }} />
              <div className="customer-skeleton-line" style={{ width: '80%' }} />
            </div>
          )}

          {!ordersLoading && ordersError && (
            <div role="alert" className="form-error">
              <p>{ordersError}</p>
              <button
                type="button"
                className="secondary-button-inline"
                onClick={() => setRetryCount((value) => value + 1)}
              >
                Thử lại tải đơn hàng
              </button>
            </div>
          )}

          {!ordersLoading && !ordersError && orders.length === 0 && (
            <div className="customer-empty">
              <p>Bạn chưa có đơn hàng nào trên tài khoản này.</p>
              <Link
                className="primary-button"
                to="/products"
                style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
              >
                Khám phá sản phẩm
              </Link>
            </div>
          )}

          {!ordersLoading && !ordersError && orders.length > 0 && (
            <div className="customer-recent-list">
              {orders.map((order) => (
                <article key={order.code} className="customer-recent-row">
                  <div>
                    <strong>{order.code}</strong>
                    <small>{new Date(order.placedAt).toLocaleString('vi-VN')}</small>
                  </div>
                  <div>
                    <span className="customer-status-badge">
                      {ORDER_STATUS_LABELS[order.status] ?? order.status}
                    </span>
                    <small>{order.itemCount} sản phẩm</small>
                  </div>
                  <div>
                    <strong>{money(Number(order.total))}</strong>
                    <small>
                      {order.invoiceCode ? `Hóa đơn ${order.invoiceCode}` : 'Chưa phát hành hóa đơn'}
                    </small>
                  </div>
                  <Link
                    className="customer-text-link"
                    to={`/account/orders/${encodeURIComponent(order.code)}`}
                  >
                    Xem chi tiết
                  </Link>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

export default function AccountPage() {
  const sessionCtx = useOptionalSession();
  const activeUserId = sessionCtx?.session?.user.id ?? null;
  const activeSession = sessionCtx?.session ?? null;
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [caps, setCaps] = useState<StaffCapabilities>(EMPTY_STAFF_CAPABILITIES);
  const [capsLoading, setCapsLoading] = useState(false);
  const [capsError, setCapsError] = useState('');

  useEffect(() => {
    setProfile(null);
    setCaps(EMPTY_STAFF_CAPABILITIES);
    setCapsLoading(false);
    setCapsError('');
  }, [activeUserId]);

  const handleCapsStateChange = useCallback((loading: boolean, error: string) => {
    setCapsLoading(loading);
    setCapsError(error);
  }, []);

  const hasCustomer = hasCustomerPortalPermissions(activeSession);
  const hasStaff = hasAnyStaffWorkspaceAccess(activeSession, caps);
  const isStaffOnly = Boolean(activeSession?.sessionScope === 'FULL' && hasStaff && !hasCustomer);

  const pageEyebrow = isStaffOnly ? 'Tài khoản nhân viên' : 'Trung tâm tài khoản';
  const pageTitle = isStaffOnly
    ? 'Tài khoản nhân viên'
    : hasStaff && hasCustomer
      ? 'Tài khoản & khu vực làm việc'
      : 'Tài khoản của tôi';
  const pageSubtitle = isStaffOnly && activeSession
    ? `Tài khoản @${activeSession.user.username}. Quản lý bảo mật, quyền được cấp và truy cập khu vực làm việc.`
    : profile
      ? `Xin chào, ${profile.fullName}. Theo dõi đơn mua, thông tin liên hệ và bảo mật tài khoản tại đây.`
      : hasStaff && hasCustomer
        ? 'Chọn khu vực làm việc nội bộ hoặc quản lý đơn mua cá nhân theo quyền của bạn.'
        : 'Theo dõi đơn mua, thông tin liên hệ và bảo mật tài khoản tại đây.';

  return (
    <CustomerAccountLayout
      eyebrow={pageEyebrow}
      title={pageTitle}
      subtitle={pageSubtitle}
      displayName={profile?.fullName ?? activeSession?.user.fullName}
      hasManagementAccess={hasStaff}
      isStaffOnly={isStaffOnly}
    >
      {(session) => (
        <AccountOverviewContent
          session={session}
          profile={profile}
          caps={caps}
          capsLoading={capsLoading}
          capsError={capsError}
          onProfileLoaded={setProfile}
          onCapsLoaded={setCaps}
          onCapsStateChange={handleCapsStateChange}
        />
      )}
    </CustomerAccountLayout>
  );
}
